/**
 * フェーズ10A・10B：自動巡回基盤のCI実行スクリプト。
 *
 * src/lib/archiveCrawler.ts（TypeScript）と同じ判定ロジックをここでミラー実装している。
 * このプロジェクトのscripts/配下は他のファイルも同様に、ビルド前のTypeScriptを直接importできない
 * ため（scripts/lib/public-routes.mjsの既存コメントを参照）、プレーンJSとして複製している。
 * ロジックを変更する場合は src/lib/archiveCrawler.ts 側もあわせて更新すること。
 *
 * 対象の扱い方（重複実装を避けるための整理）：
 * - existingImplementationが設定された対象（一般質問・議員名簿・議案・条例・請願・陳情）は
 *   再取得せず、既存スクリプトが生成したレポート（reports/配下）を読み込んで統合する。
 * - urlが未確認（null）の対象、または許可ドメイン外のURLの対象はスキップする（推測でアクセスしない）。
 * - それ以外（財政・人口・基金）は、既存のscripts/lib/city-site-fetch.mjs
 *   （許可ドメイン制限・429/403/5xx処理・SHA-256ハッシュ）を使って実際にHTTP取得する。
 *
 * --force で120時間ゲートを無視して実行する。
 *
 * Phase295（2026-12-02）で追加：
 * - 既存実装のレポートが古い場合（REPORT_STALE_HOURS超）は、古い結果を今回の結果として統合せず
 *   skipped（理由つき）にする。CIの civic-archive-sync.yml には sync-council-data の最新レポートが
 *   渡らず、コミット済みの古いレポート（例：2026-10-20のローカル実行分）を毎回読んでいたため。
 *   errorにしないのは、errorだと lastSuccessfulRunAt が進まず120時間ゲートが毎日開いてしまうため。
 * - 前回結果の基準（ハッシュ・連続404回数）を、actions/cache で実行間に保持されているゲート状態ファイル
 *   （scripts/_archive-crawler-sync-state.json の targetBaseline）にも保存し、コミット済みの
 *   src/data/archiveCrawlerState.json より新しければそちらを基準にする。CIでは archiveCrawlerState.json が
 *   PR方式（既定オフ）でしかコミットされないため、毎回 2026-08-10 時点の状態と比べてしまい、
 *   一度変わった対象が毎回「変更」、404の対象が毎回「連続3回目」と表示されていた。
 * - 新規・変更・削除候補になった対象を、URLつきでログとジョブ要約に列挙する（従来は件数のみで、
 *   どの公式ページが変わったかが分からなかった）。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalState, saveLocalState, shouldRun, appendHistory } from "./lib/sync-state.mjs";
import { fetchCitySiteBuffer, sha256OfBufferForDiff, isAllowedUrl, stats as fetchStats } from "./lib/city-site-fetch.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const TARGETS_PATH = join(root, "src", "data", "archiveCrawlerTargets.json");
const STATE_PATH = join(root, "src", "data", "archiveCrawlerState.json");
// sync-council-data.mjsとゲート状態を共有しないよう、専用のローカル状態ファイルを使う。
const GATE_STATE_PATH = join(root, "scripts", "_archive-crawler-sync-state.json");

const SYNC_COUNCIL_REPORT_PATH = join(root, "reports", "sync-council-data-report.json");
const COUNCIL_DOCUMENT_REPORT_PATH = join(root, "reports", "council-document-update-report.json");

const isForce = process.argv.includes("--force");

/** 既存実装レポートがこの時間より古ければ「古い（stale）」として統合しない。5日ゲート＋実行遅延の余裕をみて7日。 */
export const REPORT_STALE_HOURS = 168;

/** レポートの実行日時（ISO）から checkedAt までの経過時間（時間）。日時が無い・不正なら null。 */
export function reportAgeHours(reportTime, checkedAt) {
  if (!reportTime) return null;
  const then = Date.parse(reportTime);
  const now = Date.parse(checkedAt);
  if (Number.isNaN(then) || Number.isNaN(now)) return null;
  return (now - then) / 3600000;
}

/** 古い（または実行日時不明の）レポートなら、統合を見送る理由の文字列を返す。新しければ null。 */
export function staleReportReason(target, reportTime, checkedAt, maxHours = REPORT_STALE_HOURS) {
  const age = reportAgeHours(reportTime, checkedAt);
  if (age === null) {
    return `既存実装（${target.existingImplementation}）のレポートに実行日時が無いため、結果を統合しませんでした。`;
  }
  if (age > maxHours) {
    return `既存実装（${target.existingImplementation}）のレポートが古いため（実行日時: ${reportTime}、約${Math.floor(age / 24)}日前）、前回の結果を今回の結果として統合しませんでした。最新の検出結果は既存実装のワークフローのジョブ要約・Artifactで確認してください。`;
  }
  return null;
}

/**
 * 比較の基準にする前回状態を決める。ゲート状態ファイル（actions/cacheで保持）の targetBaseline が
 * コミット済みの archiveCrawlerState.json より新しい場合、その対象ごとの記録で上書きする。
 */
export function choosePreviousState(committedState, cachedBaseline) {
  if (!cachedBaseline || !Array.isArray(cachedBaseline.targets) || !cachedBaseline.runAt) return committedState;
  const cachedAt = Date.parse(cachedBaseline.runAt);
  const committedAt = Date.parse(committedState?.lastRunAt ?? "");
  if (Number.isNaN(cachedAt)) return committedState;
  if (!Number.isNaN(committedAt) && committedAt >= cachedAt) return committedState;
  const byId = new Map((committedState?.targets ?? []).map((t) => [t.targetId, t]));
  for (const t of cachedBaseline.targets) {
    if (t && typeof t.targetId === "string") byId.set(t.targetId, t);
  }
  return { ...committedState, targets: [...byId.values()] };
}

/** 新規・変更・削除候補になった対象を、人が公式ページを開いて確認できるよう URL つきで列挙する。 */
export function describeNoteworthyResults(results, targets) {
  const byId = new Map(targets.map((t) => [t.id, t]));
  const labels = { new: "新規（比較基準なし）", changed: "変更", possiblyRemoved: "削除候補" };
  return results
    .filter((r) => Object.hasOwn(labels, r.status))
    .map((r) => {
      const t = byId.get(r.targetId);
      return `${labels[r.status]}: ${r.targetId}（${t?.categoryLabel ?? "不明"}）${t?.url ? ` ${t.url}` : ""}`;
    });
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function readJsonSafe(path) {
  try {
    return readJson(path);
  } catch (e) {
    if (e?.code === "ENOENT") return null;
    throw e;
  }
}

export function determineFetchStatus(previousHash, newHash) {
  if (previousHash == null) return "new";
  return previousHash === newHash ? "unchanged" : "changed";
}

function shouldFlagAsPossiblyRemoved(consecutiveNotFoundCount, hasAlternateUrlCandidate) {
  return consecutiveNotFoundCount >= 2 && !hasAlternateUrlCandidate;
}

export function summarizeResults(results) {
  return {
    total: results.length,
    new: results.filter((r) => r.status === "new").length,
    changed: results.filter((r) => r.status === "changed").length,
    unchanged: results.filter((r) => r.status === "unchanged").length,
    possiblyRemoved: results.filter((r) => r.status === "possiblyRemoved").length,
    errors: results.filter((r) => r.status === "error").length,
    skipped: results.filter((r) => r.status === "skipped").length,
  };
}

export function mergeCrawlerState(previous, log) {
  const byId = new Map(previous.targets.map((t) => [t.targetId, t]));
  for (const result of log.results) {
    const prev = byId.get(result.targetId);
    const isFailure = result.status === "error" || result.status === "possiblyRemoved";
    const consecutiveNotFoundCount = isFailure ? (prev?.consecutiveNotFoundCount ?? 0) + 1 : 0;
    byId.set(result.targetId, {
      targetId: result.targetId,
      lastCheckedAt: result.checkedAt,
      lastSuccessfulAt: isFailure ? (prev?.lastSuccessfulAt ?? null) : result.checkedAt,
      lastUpdatedAt: result.status === "new" || result.status === "changed" ? result.checkedAt : (prev?.lastUpdatedAt ?? null),
      lastStatus: result.status,
      // 2026-12-08：取得エラー・スキップ時も前回のハッシュを保持する（null で消すと、次回の成功時に「新規」と誤判定する）。
    lastContentHash: result.contentHash ?? prev?.lastContentHash ?? null,
      consecutiveNotFoundCount,
    });
  }
  const summary = summarizeResults(log.results);
  return {
    lastRunAt: log.runAt,
    lastSuccessfulRunAt: summary.errors > 0 ? previous.lastSuccessfulRunAt : log.runAt,
    targets: [...byId.values()],
    totalCount: summary.total,
    changedCount: summary.new + summary.changed,
    removedCount: summary.possiblyRemoved,
    errorCount: summary.errors,
  };
}

/** ネットワークエラー（タイムアウト等）のみ1回だけ再試行する。429/403/5xxの再試行はfetchCitySite側が担う。 */
async function fetchWithRetry(url, maxNetworkRetries = 1) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetchCitySiteBuffer(url);
    } catch (e) {
      if (!e.message.startsWith("ネットワークエラー") || attempt >= maxNetworkRetries) throw e;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

/** 一般質問（question-notice）・議員名簿（member-roster-watch）：sync-council-data.mjsのレポートを統合する。 */
export function resultFromSyncCouncilReport(target, checkedAt, report = readJsonSafe(SYNC_COUNCIL_REPORT_PATH)) {
  if (!report) {
    return { targetId: target.id, status: "error", checkedAt, contentHash: null, errorMessage: `既存実装（${target.existingImplementation}）のレポートが見つかりませんでした（未実行の可能性）。` };
  }
  const stale = staleReportReason(target, report.runAt, checkedAt);
  if (stale) return { targetId: target.id, status: "skipped", checkedAt, contentHash: null, errorMessage: stale };
  if (report.ran === false) {
    return {
      targetId: target.id,
      status: "skipped",
      checkedAt,
      contentHash: null,
      errorMessage: `既存実装（${target.existingImplementation}）の直近の実行は120時間ゲートで巡回しなかったため、統合する結果がありません（実行日時: ${report.runAt}）。`,
    };
  }
  const categoryKey = target.id === "general-question" ? "question-notice" : "member-roster-watch";
  const entry = report.categories?.find((c) => c.category === categoryKey);
  if (!entry || entry.status !== "ok") {
    return { targetId: target.id, status: "error", checkedAt, contentHash: null, errorMessage: `既存実装のレポートに有効な結果が見つかりませんでした（category=${categoryKey}）。` };
  }
  if (target.id === "member-roster") {
    return {
      targetId: target.id,
      status: entry.changed ? "changed" : "unchanged",
      checkedAt,
      contentHash: null,
      errorMessage: `既存実装（${target.existingImplementation}）の結果を統合（changed=${Boolean(entry.changed)}）。実行日時: ${report.runAt}`,
    };
  }
  const status = (entry.new ?? 0) > 0 ? "new" : (entry.updated ?? 0) > 0 ? "changed" : "unchanged";
  return {
    targetId: target.id,
    status,
    checkedAt,
    contentHash: null,
    errorMessage: `既存実装（${target.existingImplementation}）の結果を統合（検出${entry.detected}／新規${entry.new}／更新${entry.updated}／変更なし${entry.unchanged}）。実行日時: ${report.runAt}`,
  };
}

/** 議案・条例・請願・陳情：fetch-nobeoka-council-documents.mjsのレポートを統合する（4対象とも同一ページを共有）。 */
export function resultFromCouncilDocumentReport(target, checkedAt, report = readJsonSafe(COUNCIL_DOCUMENT_REPORT_PATH)) {
  if (!report) {
    return { targetId: target.id, status: "error", checkedAt, contentHash: null, errorMessage: `既存実装（${target.existingImplementation}）のレポートが見つかりませんでした（未実行の可能性）。` };
  }
  const stale = staleReportReason(target, report.checkedAt, checkedAt);
  if (stale) return { targetId: target.id, status: "skipped", checkedAt, contentHash: null, errorMessage: stale };
  const status = (report.new ?? 0) > 0 ? "new" : (report.updated ?? 0) > 0 || (report.reconciled ?? 0) > 0 ? "changed" : "unchanged";
  return {
    targetId: target.id,
    status,
    checkedAt,
    contentHash: null,
    errorMessage: `既存実装（${target.existingImplementation}）の結果を統合（検出${report.detected}／新規${report.new}／更新${report.updated}／変更なし${report.unchanged}／削除${report.removed}）。議案・条例・請願・陳情は同一ページの合算値です。実行日時: ${report.checkedAt}`,
  };
}

async function fetchRealTarget(target, prevTargetState, checkedAt) {
  if (!isAllowedUrl(target.url)) {
    return { targetId: target.id, status: "skipped", checkedAt, contentHash: null, errorMessage: `許可ドメイン外のURLのため取得しません: ${target.url}` };
  }
  try {
    const buffer = await fetchWithRetry(target.url);
    const hash = sha256OfBufferForDiff(buffer);
    const status = determineFetchStatus(prevTargetState?.lastContentHash ?? null, hash);
    return { targetId: target.id, status, checkedAt, contentHash: hash };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (message.startsWith("HTTP 404")) {
      const consecutive = (prevTargetState?.consecutiveNotFoundCount ?? 0) + 1;
      const status = shouldFlagAsPossiblyRemoved(consecutive, false) ? "possiblyRemoved" : "error";
      return { targetId: target.id, status, checkedAt, contentHash: null, errorMessage: `HTTP 404（連続${consecutive}回）` };
    }
    return { targetId: target.id, status: "error", checkedAt, contentHash: null, errorMessage: message };
  }
}

async function runCrawl(targets, previousState, now) {
  const checkedAt = now.toISOString();
  const stateByTarget = new Map(previousState.targets.map((t) => [t.targetId, t]));
  const results = [];

  for (const target of targets) {
    if (target.existingImplementation) {
      results.push(
        target.category === "bill" || target.category === "ordinance" || target.category === "petition" || target.category === "request"
          ? resultFromCouncilDocumentReport(target, checkedAt)
          : resultFromSyncCouncilReport(target, checkedAt),
      );
      continue;
    }
    if (!target.url) {
      results.push({ targetId: target.id, status: "skipped", checkedAt, contentHash: null, errorMessage: "監視対象の公式URLが未確認のためスキップしました。" });
      continue;
    }
    results.push(await fetchRealTarget(target, stateByTarget.get(target.id), checkedAt));
  }

  return { runAt: checkedAt, results, summary: summarizeResults(results) };
}

async function main() {
  const gateState = loadLocalState(GATE_STATE_PATH);
  const gate = shouldRun({ force: isForce, lastSuccessfulRunAt: gateState.lastSuccessfulRunAt });

  console.log(
    `[archive-crawler] 前回正常実行: ${gateState.lastSuccessfulRunAt ?? "記録なし"}／経過時間: ${
      gate.hoursSinceLast != null ? `${gate.hoursSinceLast.toFixed(1)}時間` : "不明"
    }／判定: ${gate.run ? "実行する" : "スキップ"}（理由: ${gate.reason}）`,
  );

  if (!gate.run) {
    console.log("SYNC_RAN=false");
    return;
  }

  const targets = readJson(TARGETS_PATH);
  // loadLocalState は既知の項目しか返さないため、targetBaseline はゲート状態ファイルから直接読む。
  const cachedBaseline = readJsonSafe(GATE_STATE_PATH)?.targetBaseline ?? null;
  const committedState = readJson(STATE_PATH);
  const previousState = choosePreviousState(committedState, cachedBaseline);
  const baselineLabel =
    previousState === committedState
      ? `archiveCrawlerState.json（コミット済み、${committedState.lastRunAt ?? "日時不明"}）`
      : `前回の巡回（${cachedBaseline.runAt}、ゲート状態ファイルのキャッシュ）`;
  console.log(`[archive-crawler] 比較の基準: ${baselineLabel}`);
  const now = new Date();
  const log = await runCrawl(targets, previousState, now);
  const nextState = mergeCrawlerState(previousState, log);

  writeFileSync(STATE_PATH, `${JSON.stringify(nextState, null, 2)}\n`, "utf8");

  console.log(
    `[archive-crawler] 巡回完了：対象${log.summary.total}件（新規${log.summary.new}／変更${log.summary.changed}／変更なし${log.summary.unchanged}／削除候補${log.summary.possiblyRemoved}／スキップ${log.summary.skipped}／エラー${log.summary.errors}）`,
  );
  console.log(`[archive-crawler] 実HTTP取得統計：checked=${fetchStats.checked} 429=${fetchStats.count429} 403=${fetchStats.count403} 5xx=${fetchStats.count5xx} errors=${fetchStats.errors}`);
  for (const result of log.results) {
    if (result.errorMessage) console.log(`  - ${result.targetId}: ${result.status}（${result.errorMessage}）`);
  }
  const noteworthy = describeNoteworthyResults(log.results, targets);
  if (noteworthy.length > 0) {
    console.log("[archive-crawler] 変化があった公式ページ（内容の確認・反映は人が行う）：");
    for (const line of noteworthy) console.log(`  * ${line}`);
  }

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    const lines = [
      "## 自動巡回基盤（フェーズ10B）",
      "",
      `- 実行日時: ${log.runAt}`,
      `- 対象件数: ${log.summary.total}`,
      `- 新規: ${log.summary.new} / 変更: ${log.summary.changed} / 変更なし: ${log.summary.unchanged} / 削除候補: ${log.summary.possiblyRemoved} / スキップ: ${log.summary.skipped} / エラー: ${log.summary.errors}`,
      `- 実HTTP取得: checked=${fetchStats.checked} 429=${fetchStats.count429} 403=${fetchStats.count403} 5xx=${fetchStats.count5xx}`,
      `- 比較の基準: ${baselineLabel}`,
      "",
      ...(noteworthy.length > 0 ? ["### 変化があった公式ページ（要確認）", "", ...noteworthy.map((l) => `- ${l}`), ""] : []),
    ];
    writeFileSync(summaryPath, `${lines.join("\n")}\n`, { flag: "a" });
  }

  const nowIso = log.runAt;
  const updatedGateState = appendHistory(
    {
      ...gateState,
      lastAttemptAt: nowIso,
      lastSuccessfulRunAt: log.summary.errors > 0 ? gateState.lastSuccessfulRunAt : nowIso,
      // 次回の比較基準。CIでは archiveCrawlerState.json がコミットされないため、actions/cache で
      // 保持されるこのファイルで実行間に引き継ぐ（choosePreviousState 参照）。
      targetBaseline: { runAt: nowIso, targets: nextState.targets },
    },
    { runAt: nowIso, total: log.summary.total, changed: log.summary.new + log.summary.changed, errors: log.summary.errors },
  );
  saveLocalState(updatedGateState, GATE_STATE_PATH);

  console.log("SYNC_RAN=true");
}

// テストから関数だけを読み込めるよう、直接実行されたときだけ main() を呼ぶ。
const samePath = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  main();
}
