/**
 * BLOCKEDタスクの安全な自動再開判定。
 *
 * src/data/blockedTaskWatch.json（BLOCKEDタスクごとの監視レジストリ）と
 * src/data/archiveCrawlerState.json（scripts/run-archive-crawler.mjsが更新する巡回結果）を
 * 突き合わせ、監視対象URLの内容が「前回人が確認・承認した状態（lastAcknowledgedHash）」から
 * 変化していないかを機械的に確認する。
 *
 * 重要な安全設計：
 * - このスクリプトは絶対に status を "ready" へは変更しない。変更できるのは
 *   "blocked" → "review_required" のみ（新しい一次資料が公開された可能性を検知したら、
 *   人による内容確認が必要というフラグを立てるだけ）。
 * - lastAcknowledgedHash はこのスクリプトからは更新しない（人が実際に内容を確認し、
 *   関連するタスク・データを処理した上で、次回の再登録時にのみ更新する）。
 * - 一度 review_required になったエントリは、同じ内容（同じハッシュ）のままなら再通知しない（冪等）。
 * - Phase295（2026-12-02）：review_required のまま人の確認を待っている間に、監視対象のページが
 *   「さらに」変わった場合は、もう一度通知する（status は review_required のまま、lastTransitionAt と
 *   lastNotifiedHash を更新し、BLOCKED_RESUME_CHANGED=true を出す）。従来は review_required の
 *   エントリを素通りしていたため、TASK-016B（10/23 に解散団体分の公表で review_required）の後、
 *   11/30 の令和7年分の定期公表という本命の変化が通知されなかった。
 *   lastNotifiedHash は「最後に通知したときのハッシュ」で、このスクリプトだけが書く（人の承認を表す
 *   lastAcknowledgedHash とは別物）。lastNotifiedHash が無い既存エントリは、前回のレポート
 *   （reports/blocked-resume-check-report.json）に記録された通知時のハッシュを基準にする。
 *   どちらも無い場合は基準が分からないため再通知しない（従来どおり already_flagged）。
 * - 2026-12-04（PR #11 の事例）：review_required の間に、ページが「人が確認済みの内容（lastAcknowledgedHash）」へ
 *   戻ったり、以前に見たことのある内容へ戻ったりした場合も「さらに変化した」として再通知していた。
 *   ハッシュの変化を次の区分で扱う（hashObservations に監査記録として残す。最大 OBSERVATION_LIMIT 件）：
 *     first_change            承認済みから初めて変わった（blocked → review_required、通知する）
 *     unacknowledged_change   review_required の間に、まだ見たことのない内容へ変わった（再通知する）
 *     returned_to_acknowledged 人が確認済みの内容へ戻った（通知しない。記録のみ。status は人が確認するまで review_required のまま）
 *     returned_to_seen        以前に見た（通知済みの）内容へ戻った＝一時的な表示の揺れの可能性（通知しない。記録のみ）
 *   lastAcknowledgedHash（最後に人が確認したハッシュ）と lastObservedHash（直近の取得で見たハッシュ）は別に持つ。
 *   「実際の資料の追加・差し替え」かどうかはハッシュだけでは判断できないため、通知した変化の中身は人が公式ページで確認する。
 *   通知しない記録（returned_*）は BLOCKED_RESUME_CHANGED を立てない（警告を繰り返さない）が、監視ファイルには書き込む。
 * - crawlerTargetIdが設定されていない、またはdetectionModeが"hash"以外のエントリは
 *   処理対象外（監視できない・別の仕組みで既にカバーされている、のいずれか）。
 * - 実際のデータ（人物経歴・金額・日付等）を取得・登録することは一切行わない
 *   （REVIEW_REQUIREDへの状態変更のみ。内容の解釈・登録は人またはClaude Codeの別セッションが行う）。
 *
 * 使い方：
 *   node scripts/check-blocked-resume.mjs
 *
 * 終了時、標準出力へ BLOCKED_RESUME_CHANGED=true|false を出力する
 * （呼び出し側のワークフローが、後続のcommit/pushステップを実行するかどうかの判定に使う）。
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

const WATCH_PATH = join(root, "src/data/blockedTaskWatch.json");
const CRAWLER_STATE_PATH = join(root, "src/data/archiveCrawlerState.json");
const REPORT_PATH = join(root, "reports/blocked-resume-check-report.json");

/** hashObservations（監査記録）に残す最大件数。古いものから捨てる。 */
export const OBSERVATION_LIMIT = 20;

function recordObservation(entry, { at, hash, kind, notified }) {
  entry.lastObservedHash = hash;
  const list = Array.isArray(entry.hashObservations) ? entry.hashObservations : [];
  list.push({ at, hash, kind, notified });
  entry.hashObservations = list.slice(-OBSERVATION_LIMIT);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** 前回レポートから、タスクごとに「最後に通知したハッシュ」を拾う（lastNotifiedHash が無い既存エントリ用）。 */
export function notifiedHashesFromReport(report) {
  const map = new Map();
  const carried = report?.notifiedHashes;
  if (carried && typeof carried === "object") {
    for (const [taskId, hash] of Object.entries(carried)) if (typeof hash === "string") map.set(taskId, hash);
  }
  for (const r of report?.results ?? []) {
    if ((r.action === "transitioned_to_review_required" || r.action === "renotified_review_required") && typeof r.newHash === "string") {
      map.set(r.taskId, r.newHash);
    }
  }
  return map;
}

/**
 * 監視エントリを判定する。watchList のエントリは必要に応じてその場で更新する（status・lastTransitionAt・
 * lastCheckedAt・lastNotifiedHash のみ）。
 * anyTransition は「人へ通知すべき変化」があったとき、anyRecord は監視ファイルへ記録だけ残すべきとき true。
 * @returns {{ results: object[], anyTransition: boolean, anyRecord: boolean }}
 */
export function evaluateBlockedWatch({ watchList, crawlerState, checkedAt, previousReport = null }) {
  const results = [];
  let anyTransition = false;
  let anyRecord = false;
  const reportNotified = notifiedHashesFromReport(previousReport);

  for (const entry of watchList) {
    if (entry.detectionMode !== "hash" || !entry.crawlerTargetId) {
      results.push({ taskId: entry.taskId, action: "skipped", reason: `detectionMode=${entry.detectionMode}（監視対象URLなし、または既存の別の仕組みでカバー済み）` });
      continue;
    }

    const targetState = crawlerState.targets?.find((t) => t.targetId === entry.crawlerTargetId);
    if (!targetState) {
      results.push({ taskId: entry.taskId, action: "skipped", reason: `archiveCrawlerState.jsonに${entry.crawlerTargetId}の記録がありません（未実行の可能性）` });
      continue;
    }

    if (targetState.lastStatus === "error" || targetState.lastStatus === "skipped") {
      results.push({ taskId: entry.taskId, action: "skipped", reason: `巡回対象の直近ステータスが${targetState.lastStatus}のため判定を見送りました` });
      continue;
    }

    const currentHash = targetState.lastContentHash ?? null;

    if (entry.status === "review_required") {
      const notifiedHash = entry.lastNotifiedHash ?? reportNotified.get(entry.taskId) ?? null;
      // 直近に見たハッシュ（記録が無い既存エントリは通知時のハッシュ）。同じなら何もしない。
      const lastSeenHash = entry.lastObservedHash ?? notifiedHash;
      if (!currentHash || !lastSeenHash || currentHash === lastSeenHash) {
        // 同じ内容のまま（または基準が分からない）。人が対応するまで再送しない（冪等性の担保）。
        results.push({
          taskId: entry.taskId,
          action: "already_flagged",
          reason: notifiedHash
            ? "既にreview_required状態です（前回通知時から変化なし。人による対応待ち）"
            : "既にreview_required状態です（前回通知時のハッシュが不明のため再通知の判定はしません。人による対応待ち）",
        });
        continue;
      }
      // 人が確認済みの内容へ戻った：未確認の新しい変化ではないので通知しない（記録だけ残す）。
      if (currentHash === entry.lastAcknowledgedHash) {
        entry.lastCheckedAt = checkedAt;
        recordObservation(entry, { at: checkedAt, hash: currentHash, kind: "returned_to_acknowledged", notified: false });
        anyRecord = true;
        results.push({
          taskId: entry.taskId,
          action: "returned_to_acknowledged",
          reason: `監視対象（${entry.crawlerTargetId}）の内容が、人が確認済みの内容（lastAcknowledgedHash）へ戻りました（直前: ${lastSeenHash} → 現在: ${currentHash}）。未確認の新しい変化ではないため通知しません。直前の変化が一時的なものだったかを含め、人が確認するまで review_required のままにします。`,
          previousHash: lastSeenHash,
          newHash: currentHash,
        });
        continue;
      }
      // 以前に見た（通知した）内容へ戻った：表示の揺れの可能性。同じ警告を繰り返さない（記録だけ残す）。
      const seenBefore =
        currentHash === notifiedHash || (entry.hashObservations ?? []).some((o) => o.hash === currentHash);
      if (seenBefore) {
        entry.lastCheckedAt = checkedAt;
        recordObservation(entry, { at: checkedAt, hash: currentHash, kind: "returned_to_seen", notified: false });
        anyRecord = true;
        results.push({
          taskId: entry.taskId,
          action: "returned_to_seen",
          reason: `監視対象（${entry.crawlerTargetId}）の内容が、以前に検知・通知済みの内容へ戻りました（直前: ${lastSeenHash} → 現在: ${currentHash}）。一時的な表示の揺れの可能性があるため再通知しません（記録のみ）。`,
          previousHash: lastSeenHash,
          newHash: currentHash,
        });
        continue;
      }
      // 通知後、人の確認前に監視対象がまだ見たことのない内容へ変わった。もう一度知らせる（status は review_required のまま）。
      entry.lastTransitionAt = checkedAt;
      entry.lastCheckedAt = checkedAt;
      entry.lastNotifiedHash = currentHash;
      recordObservation(entry, { at: checkedAt, hash: currentHash, kind: "unacknowledged_change", notified: true });
      anyTransition = true;
      results.push({
        taskId: entry.taskId,
        action: "renotified_review_required",
        reason: `review_required（人の確認待ち）の間に、監視対象（${entry.crawlerTargetId}）の内容がさらに変化しました（前回通知時: ${notifiedHash} → 新: ${currentHash}）。最新の公式ページを確認し、対応後に lastAcknowledgedHash を更新してください。`,
        previousHash: notifiedHash,
        newHash: currentHash,
      });
      continue;
    }

    if (!currentHash) {
      results.push({ taskId: entry.taskId, action: "skipped", reason: "巡回対象にcontentHashがありません（フェッチ失敗の可能性）" });
      continue;
    }

    if (currentHash === entry.lastAcknowledgedHash) {
      results.push({ taskId: entry.taskId, action: "no_change", reason: "前回承認済みハッシュと一致（変化なし）" });
      continue;
    }

    // ここに到達するのは「blocked状態」かつ「承認済みハッシュと異なる新しいコンテンツを検知した」場合のみ。
    entry.status = "review_required";
    entry.lastTransitionAt = checkedAt;
    entry.lastCheckedAt = checkedAt;
    entry.lastNotifiedHash = currentHash;
    recordObservation(entry, { at: checkedAt, hash: currentHash, kind: "first_change", notified: true });
    anyTransition = true;
    results.push({
      taskId: entry.taskId,
      action: "transitioned_to_review_required",
      reason: `監視対象（${entry.crawlerTargetId}）のコンテンツハッシュが変化しました（旧: ${entry.lastAcknowledgedHash ?? "なし"} → 新: ${currentHash}）。内容の確認・承認（lastAcknowledgedHashの更新）は人が行ってください。`,
      previousHash: entry.lastAcknowledgedHash,
      newHash: currentHash,
    });
  }

  return { results, anyTransition, anyRecord };
}

function main() {
  const watchList = readJson(WATCH_PATH);
  const crawlerState = readJson(CRAWLER_STATE_PATH);
  const previousReport = existsSync(REPORT_PATH) ? (() => { try { return readJson(REPORT_PATH); } catch { return null; } })() : null;

  const checkedAt = new Date().toISOString();
  const { results, anyTransition, anyRecord } = evaluateBlockedWatch({ watchList, crawlerState, checkedAt, previousReport });

  // lastCheckedAtは「実際にステータスが変化した（または再通知した）」エントリのみ更新する（req #9：状態変更が
  // 発生した場合のみ後続処理を起動する、という設計に合わせ、変化のないエントリの見かけ上の差分でcommitが発生しないようにする）。
  // 通知しない記録（確認済み内容への復帰など）も、監査のため監視ファイルへ残す。
  if (anyTransition || anyRecord) {
    writeFileSync(WATCH_PATH, `${JSON.stringify(watchList, null, 2)}\n`, "utf8");
  }

  mkdirSync(dirname(REPORT_PATH), { recursive: true });
  // 再通知の基準（notifiedHashesFromReport）を失わないよう、変化が無い回も前回の通知ハッシュを引き継いで残す。
  const carriedNotified = Object.fromEntries(notifiedHashesFromReport(previousReport));
  for (const r of results) {
    if (r.action === "transitioned_to_review_required" || r.action === "renotified_review_required") carriedNotified[r.taskId] = r.newHash;
  }
  writeFileSync(REPORT_PATH, `${JSON.stringify({ checkedAt, anyTransition, anyRecord, results, notifiedHashes: carriedNotified }, null, 2)}\n`, "utf8");

  const transitions = results.filter((r) => r.action === "transitioned_to_review_required" || r.action === "renotified_review_required").length;
  console.log(`[check-blocked-resume] 判定完了：対象${watchList.length}件中、状態変化・再通知${transitions}件`);
  for (const r of results) {
    console.log(`  - ${r.taskId}: ${r.action}（${r.reason}）`);
  }
  console.log(`BLOCKED_RESUME_CHANGED=${anyTransition}`);
}

// テストから関数だけを読み込めるよう、直接実行されたときだけ main() を呼ぶ。
const samePath = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  main();
}
