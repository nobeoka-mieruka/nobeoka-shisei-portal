#!/usr/bin/env node
/**
 * 自動更新ワークフロー（update-council-documents.yml・civic-archive-sync.yml）の
 * 「main へ直接pushせず、固定botブランチ＋1本のPRへ集約する」ための判定・PR本文生成。
 *
 * sync-council-data.yml の自動PR（build-sync-pr-body.mjs・record-history.mjs）と同じ考え方を、
 * 「許可したファイル群（allow-list）の差分」という汎用の形で使えるようにしたもの。
 * GitHubへの書き込み（push・PR作成）はしない。判定とPR用データ（payload）の作成だけを行う。
 *
 * 【実質的な変更の判定】
 * 毎日の巡回では、確認日時（lastCheckedAt 等）・試行回数（attemptCount）・生成日時だけが
 * 書き換わることが多い（2026年11月は日次コミットのほとんどがこれだった）。
 * これらだけの変化では PR を作らず、既存PRへの追加コミットもしない。
 *  - JSON：VOLATILE_JSON_KEYS のキーを（入れ子も含めて）取り除いてから比較する。
 *  - Markdown：ISO形式の日付・日時を置き換えてから比較する（JSONから派生したレポートのため）。
 *  - sitemap.xml：<lastmod> を取り除いてから比較する。
 *  - それ以外（PDF・robots.txt 等）：バイト列が変われば実質的な変更とみなす。
 *
 * 【PRを作る／更新する判定（decideDataPrAction）】 build-sync-pr-body.mjs（PR #3 の decidePrAction）と同じ方針：
 *  - BOT_PULL_REQUESTS_ENABLED が true でなければ作らない。pr_mode=preview なら作らない（本文だけ）。
 *  - pr_mode=always（手動の検証用）なら、許可ファイルに差分がある限り作成・更新する。
 *  - 未マージの自動PRが無い：main と比べて実質的な変更がある時だけ作る。
 *  - 未マージの自動PRがある：そのPRブランチの内容と比べて実質的な変更がある時だけ追加コミットする。
 *    ただし、PRが main と衝突している（mergeable=CONFLICTING）場合は、今回の結果で取り込み直す。
 *
 * 使い方（巡回ジョブ。npm ci を実行する読み取り専用ジョブで動かす）：
 *   node scripts/auto-update/bot-pr/data-pr.mjs \
 *     --paths="src/data/a.json public/council-documents" --base-ref=HEAD [--pending-ref=origin/bot/x] \
 *     --pr-open=false [--pr-conflicting=false] --bot-enabled=true --pr-mode=auto \
 *     --title="chore: ..." --label="延岡市議会 資料の日次更新" --checks="validate:data=success,..." \
 *     --run-url=https://github.com/... --out-dir=$RUNNER_TEMP/bot-pr [--notes-file=notes.md] [--extra-volatile-keys=a,b]
 *
 * 出力：<out-dir>/pr-body.md・pr-meta.json、<out-dir>/payload/（files/・deleted-files.txt・pr-body.md・pr-meta.json）。
 * GITHUB_OUTPUT があれば open_pr・substantive・decision_reason を書き出す。
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { findRecordRemovals } from "./shrink-guard.mjs";

/** 確認日時・試行回数など、「確認した」という事実だけで毎回変わるキー。 */
export const VOLATILE_JSON_KEYS = Object.freeze([
  "lastCheckedAt",
  "checkedAt",
  "generatedAt",
  "lastUpdated",
  "attemptCount",
  "nextCheckAt",
  "meetingDaysStatusCheckedAt",
  "lastRunAt",
  "lastSuccessfulRunAt",
  "lastSuccessfulAt",
]);

const ISO_DATE_TIME = /\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?/g;

/** 改行コードの違い（Windows の autocrlf）で差分と判定しないよう、比較前に \r\n を \n へ揃える。 */
const normalizeNewlines = (text) => text.replace(/\r\n/g, "\n");

function stripKeys(value, keys) {
  if (Array.isArray(value)) return value.map((v) => stripKeys(v, keys));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (keys.has(k)) continue;
      out[k] = stripKeys(v, keys);
    }
    return out;
  }
  return value;
}

/**
 * 比較用に内容を正規化する。null（ファイルが無い）はそのまま null を返す。
 * @param {string} path
 * @param {Buffer|string|null} content
 * @param {Iterable<string>} [volatileKeys]
 */
export function normalizeForComparison(path, content, volatileKeys = VOLATILE_JSON_KEYS) {
  if (content === null || content === undefined) return null;
  const lower = path.toLowerCase();
  const isText = /\.(json|md|xml|txt|csv)$/.test(lower);
  if (!isText) return Buffer.isBuffer(content) ? content.toString("base64") : Buffer.from(content).toString("base64");
  const text = normalizeNewlines(Buffer.isBuffer(content) ? content.toString("utf8") : String(content));
  if (lower.endsWith(".json")) {
    try {
      return JSON.stringify(stripKeys(JSON.parse(text), new Set(volatileKeys)));
    } catch {
      return text; // JSONとして読めない場合は全文比較（壊れたJSONは必ず実質的な変更として扱う）
    }
  }
  if (lower.endsWith(".md")) return text.replace(ISO_DATE_TIME, "<DATE>");
  if (lower.endsWith(".xml")) return text.replace(/<lastmod>[^<]*<\/lastmod>/g, "<lastmod/>");
  return text;
}

/** 2つの内容が「確認日時等を除いて」同じか。 */
export function isSameExceptVolatile(path, a, b, volatileKeys) {
  return normalizeForComparison(path, a, volatileKeys) === normalizeForComparison(path, b, volatileKeys);
}

/** 生の内容が同じか（改行コードの違いは無視）。 */
function isSameRaw(path, a, b) {
  if (a === null || b === null) return a === b;
  const lower = path.toLowerCase();
  if (/\.(json|md|xml|txt|csv)$/.test(lower)) return normalizeNewlines(a.toString("utf8")) === normalizeNewlines(b.toString("utf8"));
  return Buffer.compare(a, b) === 0;
}

/**
 * 変更ファイルを分類する（GitHub・gitには触れない純粋関数）。
 * @param {{changes: {path: string, base: Buffer|null, current: Buffer|null, pending?: Buffer|null|undefined}[], volatileKeys?: string[]}} p
 *   pending: 未マージの自動PRブランチ上の内容（PRが無ければ undefined）
 */
export function classifyChanges({ changes, volatileKeys = VOLATILE_JSON_KEYS }) {
  const result = { added: [], changed: [], removed: [], checkOnly: [], sincePending: [] };
  for (const c of changes) {
    if (isSameRaw(c.path, c.base, c.current)) continue;
    let kind;
    if (c.base === null) kind = "added";
    else if (c.current === null) kind = "removed";
    else if (isSameExceptVolatile(c.path, c.base, c.current, volatileKeys)) kind = "checkOnly";
    else kind = "changed";
    result[kind].push(c.path);
    if (kind !== "checkOnly" && c.pending !== undefined) {
      if (!isSameExceptVolatile(c.path, c.pending ?? null, c.current, volatileKeys)) result.sincePending.push(c.path);
    }
  }
  return result;
}

export function isSubstantive(classified) {
  return classified.added.length + classified.changed.length + classified.removed.length > 0;
}

/**
 * PRを作成・更新するかを決める（判定だけ。GitHub操作はしない）。
 * @param {{botEnabled: boolean, prMode: string, prOpen: boolean, prConflicting?: boolean, anyChange: boolean, substantiveVsMain: boolean, substantiveVsPending: boolean|null}} p
 */
export function decideDataPrAction({ botEnabled, prMode, prOpen, prConflicting = false, anyChange, substantiveVsMain, substantiveVsPending }) {
  if (!botEnabled) return { openPr: false, reason: "bot-pr-disabled" };
  const mode = ["auto", "preview", "always"].includes(prMode) ? prMode : "auto";
  if (mode === "preview") return { openPr: false, reason: "preview" };
  if (!anyChange) return { openPr: false, reason: "no-change" };
  if (mode === "always") return { openPr: true, reason: "always-manual" };
  if (prOpen) {
    if (prConflicting && substantiveVsMain) return { openPr: true, reason: "refresh-conflicting-pr" };
    const changedSincePr = typeof substantiveVsPending === "boolean" ? substantiveVsPending : substantiveVsMain;
    return changedSincePr
      ? { openPr: true, reason: "substantive-since-pending-pr" }
      : { openPr: false, reason: "no-substantive-change-since-pending-pr" };
  }
  return substantiveVsMain ? { openPr: true, reason: "substantive-vs-main" } : { openPr: false, reason: "check-only-or-no-change" };
}

export const DECISION_REASON_TEXT = {
  "bot-pr-disabled": "BOT_PULL_REQUESTS_ENABLED が未設定のためPRは作成しない設定です",
  preview: "プレビュー実行のためPRは作成しません",
  "no-change": "対象ファイルに変更が無いため、PRを作成しません",
  "always-manual": "手動実行（pr_mode=always、検証用）のためPRを作成・更新します",
  "refresh-conflicting-pr": "未マージの自動PRが main と衝突しているため、今回の結果で取り込み直します",
  "substantive-since-pending-pr": "未マージの自動PRの内容から実質的な変更があるため、同じPRへ追加します",
  "no-substantive-change-since-pending-pr": "未マージの自動PRの内容から実質的な変更が無い（確認日時のみ）ため、PRへ追加コミットしません",
  "substantive-vs-main": "実質的な変更があるため、PRを作成します",
  "check-only-or-no-change": "確認日時だけの更新（または変更なし）のため、PRを作成しません",
  "red-record-removal": "【RED】既存のデータ（レコード・項目）が消えているため、PRを作成しません（取得失敗や解析の不具合の可能性。人が確認してください）",
};

const list = (items) => (items.length ? items.map((p) => `- \`${p}\``).join("\n") : "- なし");

export function buildDataPrBody({ label, classified, checks, runUrl, prOpen, decision, notes, generatedAt }) {
  const checkLines = Object.entries(checks ?? {}).map(([k, v]) => `- ${k}: ${v}`);
  return [
    `## ${label}`,
    "",
    `- 生成日時: ${generatedAt}`,
    `- 判定: ${DECISION_REASON_TEXT[decision.reason] ?? decision.reason}`,
    prOpen ? "- 未マージの自動PRがあるため、新しいPRは作らずこのPRへ集約しています。" : "",
    runUrl ? `- 実行ログ: ${runUrl}` : "",
    "",
    "### 実質的な変更（main との比較）",
    "",
    "新規ファイル:",
    list(classified.added),
    "",
    "内容の変更:",
    list(classified.changed),
    "",
    "削除:",
    list(classified.removed),
    "",
    "<details><summary>確認日時・試行回数だけが変わったファイル</summary>",
    "",
    list(classified.checkOnly),
    "",
    "</details>",
    "",
    notes ? `### 補足\n\n${notes.trim()}\n` : "",
    "### 検証",
    "",
    ...(checkLines.length ? checkLines : ["- 記録なし"]),
    "- PR checks（validate:data・typecheck・lint・test・build）を bot ブランチに対して起動します（`pr-checks.yml`）。",
    "- GITHUB_TOKEN で作成したPRの pull_request チェックは、Actions 画面で「Approve workflows to run」の承認が必要な場合があります。",
    "",
    "### マージについて",
    "",
    "- 自動承認・自動マージはしません。人が差分と PR checks（npm test を含む）を確認してからマージしてください。",
    "- 本番（Cloudflare Pages）への反映は、このPRを main へマージした後の自動デプロイで行われます。",
    "",
  ]
    .filter((l, i, arr) => !(l === "" && arr[i - 1] === ""))
    .join("\n");
}

/* ------------------------------------------------------------------ CLI ------------------------------------------------------------------ */

function parseArgs(argv) {
  const args = {};
  for (const a of argv) {
    const m = a.match(/^--([^=]+)=(.*)$/s);
    if (m) args[m[1]] = m[2];
  }
  return args;
}

function parseChecks(text) {
  const out = {};
  for (const part of (text ?? "").split(",")) {
    const i = part.lastIndexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function gitShow(ref, path) {
  try {
    return execFileSync("git", ["show", `${ref}:${path}`], { maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}

/** 許可パス配下で、作業ツリーが base-ref と異なるファイル（未追跡を含む）を列挙する。 */
function listChangedPaths(baseRef, paths) {
  const out = execFileSync("git", ["diff", "--name-only", "-z", "--no-renames", baseRef, "--", ...paths], { maxBuffer: 64 * 1024 * 1024 }).toString("utf8");
  const untracked = execFileSync("git", ["ls-files", "--others", "--exclude-standard", "-z", "--", ...paths], { maxBuffer: 64 * 1024 * 1024 }).toString("utf8");
  return [...new Set([...out.split("\0"), ...untracked.split("\0")].filter(Boolean))].sort();
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const paths = (args.paths ?? "").split(/\s+/).filter(Boolean);
  if (paths.length === 0) throw new Error("--paths が空です");
  const baseRef = args["base-ref"] || "HEAD";
  const pendingRef = args["pending-ref"] || "";
  const outDir = args["out-dir"] || ".bot-pr";
  const volatileKeys = [...VOLATILE_JSON_KEYS, ...(args["extra-volatile-keys"] ?? "").split(",").map((s) => s.trim()).filter(Boolean)];

  const changes = listChangedPaths(baseRef, paths).map((path) => ({
    path,
    base: gitShow(baseRef, path),
    current: existsSync(path) ? readFileSync(path) : null,
    pending: pendingRef ? gitShow(pendingRef, path) : undefined,
  }));
  const classified = classifyChanges({ changes, volatileKeys });
  const prOpen = args["pr-open"] === "true";
  // 2026-12-08：src/data の既存レコード・項目が消えていれば RED（pr_mode=always でもPRを作らない）。
  const recordRemovals = findRecordRemovals(changes);
  const decision = recordRemovals.length > 0 ? { openPr: false, reason: "red-record-removal" } : decideDataPrAction({
    botEnabled: args["bot-enabled"] === "true",
    prMode: args["pr-mode"] ?? "auto",
    prOpen,
    prConflicting: args["pr-conflicting"] === "true",
    anyChange: changes.length > 0,
    substantiveVsMain: isSubstantive(classified),
    substantiveVsPending: pendingRef ? classified.sincePending.length > 0 : null,
  });
  const checks = parseChecks(args.checks);
  const generatedAt = new Date().toISOString();
  const notesFromFile = args["notes-file"] && existsSync(args["notes-file"]) ? readFileSync(args["notes-file"], "utf8") : "";
  const removalNotes = recordRemovals.length
    ? ["### 【RED】既存データの消失を検出", "", ...recordRemovals.map((r) => `- \`${r.path}\`：${r.detail}（${r.kind}）`), ""].join("\n")
    : "";
  const notes = [removalNotes, notesFromFile].filter(Boolean).join("\n");
  const body = buildDataPrBody({ label: args.label || "自動更新", classified, checks, runUrl: args["run-url"], prOpen, decision, notes, generatedAt });
  const meta = {
    generatedAt,
    title: `${args.title || "chore: 自動更新"}（${generatedAt.slice(0, 10)}）`,
    substantive: isSubstantive(classified),
    substantiveSincePendingPr: pendingRef ? classified.sincePending.length > 0 : null,
    openPr: decision.openPr,
    decisionReason: decision.reason,
    decisionText: DECISION_REASON_TEXT[decision.reason] ?? decision.reason,
    counts: {
      added: classified.added.length,
      changed: classified.changed.length,
      removed: classified.removed.length,
      checkOnly: classified.checkOnly.length,
    },
    files: classified,
    checks,
    checksPassed: Object.values(checks).every((v) => v === "success"),
    problemCategories: recordRemovals.length ? ["record-removal"] : [],
    level: recordRemovals.length ? "RED" : "GREEN",
    recordRemovals,
  };

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "pr-body.md"), `${body}\n`, "utf8");
  writeFileSync(join(outDir, "pr-meta.json"), `${JSON.stringify(meta, null, 2)}\n`, "utf8");

  // open-pr ジョブへ渡すのは、許可パス配下の変更ファイル（確認日時のみの変更も含め、作業ツリーの内容そのもの）と本文・メタ情報だけ。
  const payload = join(outDir, "payload");
  mkdirSync(join(payload, "files"), { recursive: true });
  for (const c of changes) {
    if (c.current === null) continue;
    const dest = join(payload, "files", c.path);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(c.path, dest);
  }
  writeFileSync(join(payload, "deleted-files.txt"), classified.removed.map((p) => `${p}\n`).join(""), "utf8");
  copyFileSync(join(outDir, "pr-body.md"), join(payload, "pr-body.md"));
  copyFileSync(join(outDir, "pr-meta.json"), join(payload, "pr-meta.json"));

  console.log(
    `[data-pr] open_pr=${decision.openPr} reason=${decision.reason} substantive=${meta.substantive} sincePendingPr=${meta.substantiveSincePendingPr} ` +
      `added=${meta.counts.added} changed=${meta.counts.changed} removed=${meta.counts.removed} checkOnly=${meta.counts.checkOnly}`,
  );
  if (recordRemovals.length) {
    console.error(`[data-pr] RED：既存データの消失を ${recordRemovals.length} 件検出しました。PRを作成しません。`);
    for (const r of recordRemovals) console.error(`  - ${r.path}：${r.detail}`);
    process.exitCode = 1;
  }
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `open_pr=${decision.openPr}\nsubstantive=${meta.substantive}\ndecision_reason=${decision.reason}\n`,
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
