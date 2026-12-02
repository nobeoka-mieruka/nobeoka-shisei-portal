#!/usr/bin/env node
/**
 * Phase300：自動巡回（.github/workflows/sync-council-data.yml）の自動Pull Request本文を作る。
 *
 * 【役割】
 * 巡回結果（reports/sync-council-data-report.json）と、main の councilWatchedDocuments.json・
 * 巡回後の councilWatchedDocuments.json を比較し、次を Markdown にまとめる：
 *   - 更新差分の要約（新規・内容変更・確認日時のみの更新の件数と、資料ごとの一覧）
 *   - 公式出典URL（一覧ページ・各資料。許可ドメインのURLだけを載せる）
 *   - データ検証結果（validate:data・typecheck・lint・build の結果）
 *   - 取得失敗・構造変化の疑い（要人手確認）
 * あわせて、PRを作る／更新するかの判定材料（substantive＝実質的な変更の有無）を pr-meta.json に出す。
 *
 * 【このスクリプトが行わないこと】
 * - git操作・GitHub API呼び出し（PR作成はワークフロー側の open-pr ジョブが行う）
 * - データの書き換え（読み取りのみ）
 * - 自動承認・自動マージの指示（本文にも「人が確認してからマージ」と明記する）
 *
 * 使い方：
 *   node scripts/auto-update/bot-pr/build-sync-pr-body.mjs \
 *     --report=reports/sync-council-data-report.json \
 *     --base=/tmp/main-councilWatchedDocuments.json \
 *     --current=src/data/councilWatchedDocuments.json \
 *     --checks=validate:data=success,typecheck=success,lint=success,build=success \
 *     --run-url=https://github.com/... --crawl-base=main --pr-open=false --out-dir=.bot-pr
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ALLOWED_HOSTS } from "../../lib/city-site-fetch.mjs";

/** 確認日時だけが変わった場合は「実質的な変更なし」とみなす（巡回のたびに必ず変わるため）。 */
export const CHECK_ONLY_FIELDS = new Set(["lastCheckedAt"]);
/** GitHubのPR本文上限（65536文字）より十分小さく抑える。 */
export const MAX_BODY_CHARS = 60000;
export const MAX_TABLE_ROWS = 60;

/**
 * 外部（公式サイト）由来の文字列をPR本文へ安全に載せる。
 * 表の区切り（|）・改行・HTMLタグを無効化し、@メンションで第三者へ通知が飛ばないよう全角に置き換える。
 */
export function sanitizeText(value, maxLength = 120) {
  const text = String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[<>]/g, (c) => (c === "<" ? "＜" : "＞"))
    .replace(/\|/g, "｜")
    .replace(/@/g, "＠")
    .replace(/`/g, "'")
    .replace(/\s{2,}/g, " ")
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

/** 許可ドメイン（scripts/lib/city-site-fetch.mjs の ALLOWED_HOSTS）の https/http URL だけを返す。 */
export function safeOfficialUrl(url) {
  try {
    const u = new URL(String(url));
    if (!["https:", "http:"].includes(u.protocol)) return null;
    if (!ALLOWED_HOSTS.has(u.hostname)) return null;
    return u.toString().replace(/[()<>\s|]/g, encodeURIComponent);
  } catch {
    return null;
  }
}

function indexById(records) {
  const map = new Map();
  for (const r of Array.isArray(records) ? records : []) {
    if (r && typeof r.id === "string") map.set(r.id, r);
  }
  return map;
}

/**
 * main の版（base）と巡回後（current）の councilWatchedDocuments.json を id 単位で比較する。
 * @returns {{added: object[], removed: object[], changed: {record: object, fields: string[]}[], checkOnly: object[]}}
 */
export function diffWatchedRecords(baseRecords, currentRecords) {
  const base = indexById(baseRecords);
  const current = indexById(currentRecords);
  const added = [];
  const removed = [];
  const changed = [];
  const checkOnly = [];
  for (const [id, cur] of current) {
    const prev = base.get(id);
    if (!prev) {
      added.push(cur);
      continue;
    }
    const keys = new Set([...Object.keys(prev), ...Object.keys(cur)]);
    const fields = [...keys].filter((k) => JSON.stringify(prev[k]) !== JSON.stringify(cur[k])).sort();
    if (fields.length === 0) continue;
    if (fields.every((f) => CHECK_ONLY_FIELDS.has(f))) checkOnly.push(cur);
    else changed.push({ record: cur, fields });
  }
  for (const [id, prev] of base) {
    if (!current.has(id)) removed.push(prev);
  }
  return { added, removed, changed, checkOnly };
}

/** 実質的な変更（新規・内容変更・削除）があるか。確認日時のみの更新は含めない。 */
export function isSubstantive(diff) {
  return diff.added.length + diff.changed.length + diff.removed.length > 0;
}

/** "validate:data=success,typecheck=failure" → [["validate:data","success"],...] */
export function parseChecks(value) {
  return String(value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((pair) => {
      const i = pair.lastIndexOf("=");
      return i === -1 ? [pair, "unknown"] : [pair.slice(0, i), pair.slice(i + 1)];
    });
}

const CHECK_LABELS = { success: "成功", failure: "失敗", cancelled: "中止", skipped: "未実行", unknown: "不明" };

function recordRow(kind, record, fields = []) {
  const url = safeOfficialUrl(record.sourceUrl);
  const source = url ? `[公式資料](${url})` : "（許可ドメイン外のため非表示）";
  const fieldText = fields.length ? sanitizeText(fields.join(", "), 80) : "-";
  return `| ${kind} | ${sanitizeText(record.category, 40)} | ${sanitizeText(record.title, 80)} | ${sanitizeText(record.status ?? "-", 30)} | ${fieldText} | ${source} |`;
}

/**
 * @param {{report: object, diff: ReturnType<typeof diffWatchedRecords>, checks: [string,string][],
 *   runUrl?: string, crawlBase?: string, prOpen?: boolean, generatedAt?: string}} input
 */
export function buildPrBody({ report, diff, checks, runUrl, crawlBase, prOpen, generatedAt }) {
  const categories = Array.isArray(report?.categories) ? report.categories : [];
  const okCategories = categories.filter((c) => c.status === "ok");
  const problemCategories = categories.filter((c) => c.status !== "ok" || (c.errors ?? 0) > 0 || c.anomaly);
  const sum = (key) => okCategories.reduce((s, c) => s + (Number(c[key]) || 0), 0);
  const failedChecks = checks.filter(([, v]) => v !== "success");
  const lines = [];

  lines.push("## 延岡市議会 自動巡回結果（自動作成PR）");
  lines.push("");
  lines.push("> **このPRは自動承認・自動マージされません。** 人が差分と公式出典を確認してからマージしてください。");
  lines.push("> 公式資料で確認できない内容は補完していません。誤りが疑われる場合はマージせずにクローズしてください。");
  lines.push("");
  lines.push("### 実行情報");
  lines.push("");
  lines.push(`- 本文作成日時: ${sanitizeText(generatedAt ?? new Date().toISOString(), 40)}`);
  lines.push(`- 巡回実行日時: ${sanitizeText(report?.runAt ?? "記録なし", 40)}`);
  lines.push(`- 前回正常実行日時: ${sanitizeText(report?.lastSuccessfulRunAt ?? "記録なし", 40)}`);
  lines.push(
    `- 巡回の基準データ: ${crawlBase === "pending-pr" ? "未マージの自動PRブランチの内容（差分を同じPRへ集約）" : "main の内容"}`,
  );
  lines.push(`- PRの扱い: ${prOpen ? "既存の自動PRを更新" : "新しい自動PRとして作成"}`);
  if (runUrl) lines.push(`- ワークフロー実行ログ: ${sanitizeText(runUrl, 200)}`);
  lines.push("");

  lines.push("### 更新差分の要約（main との比較）");
  lines.push("");
  lines.push(`- 新規の資料: ${diff.added.length}件`);
  lines.push(`- 内容が変わった資料（ハッシュ・状態・題名など）: ${diff.changed.length}件`);
  lines.push(`- 記録から消えた資料: ${diff.removed.length}件`);
  lines.push(`- 確認日時のみ更新: ${diff.checkOnly.length}件（内容の変化なし）`);
  lines.push(`- 実質的な変更: ${isSubstantive(diff) ? "あり" : "なし（確認日時の更新のみ）"}`);
  lines.push("");

  const rows = [
    ...diff.added.map((r) => recordRow("新規", r)),
    ...diff.changed.map(({ record, fields }) => recordRow("変更", record, fields)),
    ...diff.removed.map((r) => recordRow("記録から削除", r)),
  ];
  if (rows.length > 0) {
    lines.push("### 新規・変更された資料");
    lines.push("");
    lines.push("| 区分 | 種別 | 資料名 | 状態 | 変更項目 | 公式出典 |");
    lines.push("|---|---|---|---|---|---|");
    lines.push(...rows.slice(0, MAX_TABLE_ROWS));
    if (rows.length > MAX_TABLE_ROWS) {
      lines.push("");
      lines.push(`ほか ${rows.length - MAX_TABLE_ROWS}件（全件は Files changed タブで確認してください）。`);
    }
    lines.push("");
  }

  lines.push("### カテゴリ別の巡回結果（今回の実行）");
  lines.push("");
  lines.push("| カテゴリ | 検出 | 新規 | 更新 | 変更なし | 削除疑い | 要確認 | エラー |");
  lines.push("|---|---|---|---|---|---|---|---|");
  for (const c of okCategories) {
    lines.push(
      `| ${sanitizeText(c.categoryLabel, 40)} | ${c.detected ?? "-"} | ${c.new ?? "-"} | ${c.updated ?? "-"} | ${c.unchanged ?? "-"} | ${(Number(c.removedSuspected) || 0) + (Number(c.urlChangeSuspected) || 0)} | ${c.needsReview ?? 0} | ${c.errors ?? 0} |`,
    );
  }
  lines.push("");
  lines.push(
    `- 合計: 新規 ${sum("new")} / 更新 ${sum("updated")} / 削除疑い ${sum("removedSuspected") + sum("urlChangeSuspected")} / 要確認 ${sum("needsReview")} / エラー ${sum("errors")}`,
  );
  const fs = report?.fetchStats ?? {};
  lines.push(`- HTTP 429/403/5xx: ${fs.count429 ?? 0}/${fs.count403 ?? 0}/${fs.count5xx ?? 0}`);
  lines.push("");

  if (problemCategories.length > 0) {
    lines.push("### ⚠ 取得失敗・構造変化の疑い（要人手確認）");
    lines.push("");
    for (const c of problemCategories) {
      const detail = c.anomaly ?? c.error ?? (c.errors ? `資料の取得失敗 ${c.errors}件` : "");
      lines.push(`- **${sanitizeText(c.categoryLabel ?? c.category, 40)}**（${sanitizeText(c.status, 30)}）: ${sanitizeText(detail, 200)}`);
    }
    lines.push("");
  }

  lines.push("### 公式出典URL（巡回した一覧ページ）");
  lines.push("");
  for (const c of categories) {
    const url = safeOfficialUrl(c.pageUrl);
    lines.push(`- ${sanitizeText(c.categoryLabel ?? c.category, 40)}: ${url ?? "（許可ドメイン外のため非表示）"}`);
    const detail = c.detailUrl ? safeOfficialUrl(c.detailUrl) : null;
    if (detail) lines.push(`  - 詳細ページ: ${detail}`);
  }
  lines.push("");

  lines.push("### データ検証結果（巡回ジョブ内で実行）");
  lines.push("");
  for (const [name, value] of checks) {
    lines.push(`- ${sanitizeText(name, 40)}: ${CHECK_LABELS[value] ?? sanitizeText(value, 20)}`);
  }
  if (failedChecks.length > 0) {
    lines.push("");
    lines.push("**検証に失敗した項目があります。マージしないでください。**");
  }
  lines.push("- PR上の検証（validate:data・typecheck・lint・test・build）は、PR作成・更新後に「PR checks」ワークフローが実行します（Checks タブ）。");
  lines.push("");

  if (Array.isArray(report?.unavailableCategories) && report.unavailableCategories.length > 0) {
    lines.push("### 対象外・未確認のカテゴリ");
    lines.push("");
    for (const c of report.unavailableCategories) {
      lines.push(`- ${sanitizeText(c.categoryLabel, 40)}（${sanitizeText(c.status, 20)}）`);
    }
    lines.push("");
  }

  lines.push("### 変更対象ファイル");
  lines.push("");
  lines.push("- src/data/councilWatchedDocuments.json");
  lines.push("- reports/sync-council-data-report.json");
  lines.push("");
  lines.push("### マージ前の確認事項");
  lines.push("");
  lines.push("- [ ] 新規・変更された資料の公式出典を開き、題名・日付が一致している");
  lines.push("- [ ] 「取得失敗・構造変化の疑い」がある場合、その原因を確認した");
  lines.push("- [ ] PR checks（validate:data・typecheck・lint・test・build）が成功している");
  lines.push("");
  lines.push("本番ブランチへの自動push・自動デプロイは行っていません（mainへマージされた時点でCloudflare Pagesが反映します）。");

  let body = lines.join("\n");
  if (body.length > MAX_BODY_CHARS) {
    body = `${body.slice(0, MAX_BODY_CHARS)}\n\n（本文が長いため以降を省略しました。ワークフロー実行ログを参照してください。）`;
  }
  return body;
}

export function buildPrTitle({ diff, date }) {
  const suffix = isSubstantive(diff) ? `新規${diff.added.length}・変更${diff.changed.length + diff.removed.length}` : "確認日時の更新のみ";
  return `chore: 延岡市議会の資料自動巡回（${date}、${suffix}）`;
}

function parseArgs(argv) {
  const out = {};
  for (const a of argv) {
    const m = a.match(/^--([^=]+)=(.*)$/s);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

function readJsonOr(path, fallback) {
  if (!path || !existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8"));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const report = readJsonOr(args.report ?? "reports/sync-council-data-report.json", {});
  const base = readJsonOr(args.base, []);
  const current = readJsonOr(args.current ?? "src/data/councilWatchedDocuments.json", []);
  const diff = diffWatchedRecords(base, current);
  const checks = parseChecks(args.checks);
  const generatedAt = new Date().toISOString();
  const body = buildPrBody({
    report,
    diff,
    checks,
    runUrl: args["run-url"],
    crawlBase: args["crawl-base"],
    prOpen: args["pr-open"] === "true",
    generatedAt,
  });
  const title = buildPrTitle({ diff, date: generatedAt.slice(0, 10) });
  const outDir = args["out-dir"] ?? ".bot-pr";
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "pr-body.md"), `${body}\n`, "utf8");
  const meta = {
    generatedAt,
    title,
    substantive: isSubstantive(diff),
    counts: {
      added: diff.added.length,
      changed: diff.changed.length,
      removed: diff.removed.length,
      checkOnly: diff.checkOnly.length,
    },
    checks: Object.fromEntries(checks),
    checksPassed: checks.length > 0 && checks.every(([, v]) => v === "success"),
    problemCategories: (report.categories ?? []).filter((c) => c.status !== "ok" || (c.errors ?? 0) > 0 || c.anomaly).map((c) => c.category),
  };
  writeFileSync(join(outDir, "pr-meta.json"), `${JSON.stringify(meta, null, 2)}\n`, "utf8");
  console.log(`[build-sync-pr-body] substantive=${meta.substantive} added=${meta.counts.added} changed=${meta.counts.changed} removed=${meta.counts.removed} checkOnly=${meta.counts.checkOnly}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `substantive=${meta.substantive}\nchecks_passed=${meta.checksPassed}\n`);
  }
}

const samePath = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  main();
}
