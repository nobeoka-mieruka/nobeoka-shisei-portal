#!/usr/bin/env node
/**
 * dry-run監査（.github/workflows/auto-update-dryrun.yml）の結果に「実質的な変化」があるかを判定する。
 *
 * 【背景（2026-12-07）】
 * dry-run監査は実行のたびに日時つきの新しいブランチでPRを作っていたため、内容が同じ
 * （GREEN50/YELLOW2）の記録PRが毎日1本ずつ増えていた（PR #20・#22・#23）。
 * run-*.json はファイル名と startedAt・finishedAt・lastCheckedAt が毎回変わるため、
 * 「ファイルに差分があるか」だけで判定すると、毎回「変更あり」になる。
 *
 * 【判定方法】
 * 今回の各 target の run-*.json と、比較元（未マージの固定botブランチ、なければ main）にある
 * 同じ target の最新の run-*.json を比べる。日時の項目（startedAt・finishedAt・lastCheckedAt）を
 * 除いた内容（総合判定・件数・各資料の outcome・level・HTTPステータス・ハッシュ・理由など）が
 * 1つでも違えば「実質的な変化あり」とする。比較元に同じ target の記録が無い場合も「あり」。
 * status.json（連続成功回数・最終実行日時）は判定に使わない（日々の実行で必ず変わるため）。
 *
 * 使い方：
 *   node scripts/auto-update/bot-pr/dryrun-substance.mjs --list=<今回のrun-*.jsonの一覧ファイル> --base-ref=<git ref>
 * 出力：標準出力に判定の内訳、$GITHUB_OUTPUT に substantive=true|false。
 * GitHubへの書き込みは一切しない。
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

const VOLATILE_KEYS = new Set(["startedAt", "finishedAt", "lastCheckedAt"]);

/** 日時の項目を除き、キー順をそろえた比較用の値を返す。 */
export function stripVolatile(value) {
  if (Array.isArray(value)) return value.map(stripVolatile);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (VOLATILE_KEYS.has(key)) continue;
      out[key] = stripVolatile(value[key]);
    }
    return out;
  }
  return value;
}

/** レポートの比較用の指紋（文字列）。entries の並び順の違いは変化として扱わない。 */
export function fingerprint(report) {
  const stripped = stripVolatile(report);
  if (Array.isArray(stripped.entries)) {
    stripped.entries = stripped.entries.map((e) => JSON.stringify(e)).sort();
  }
  return JSON.stringify(stripped);
}

/** run-<target>-<ISO日時>.json のファイル名から target を取り出す。 */
export function targetOf(path) {
  const m = basename(path).match(/^run-([a-z]+)-\d{4}-\d{2}-\d{2}T[\d-]+Z\.json$/);
  return m ? m[1] : null;
}

/**
 * @param {Array<{target: string, report: object}>} current 今回のレポート
 * @param {Map<string, object>} previousByTarget 比較元の target ごとの最新レポート
 */
export function compareReports(current, previousByTarget) {
  const details = [];
  for (const { target, report } of current) {
    const prev = previousByTarget.get(target);
    if (!prev) details.push({ target, changed: true, reason: "比較元に同じtargetの記録がない" });
    else if (fingerprint(prev) !== fingerprint(report)) details.push({ target, changed: true, reason: "判定・件数・資料の内容が異なる" });
    else details.push({ target, changed: false, reason: "日時の項目だけが異なる" });
  }
  return { substantive: details.some((d) => d.changed), details };
}

function latestReportsAtRef(ref) {
  const out = new Map();
  let names = [];
  try {
    names = execFileSync("git", ["ls-tree", "--name-only", ref, "reports/auto-update/"], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean);
  } catch {
    return out;
  }
  // ファイル名の日時は ISO 形式なので、文字列の並びがそのまま時刻順になる。
  const latest = new Map();
  for (const name of names.sort()) {
    const t = targetOf(name);
    if (t) latest.set(t, name);
  }
  for (const [t, name] of latest) {
    try {
      out.set(t, JSON.parse(execFileSync("git", ["show", `${ref}:${name}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })));
    } catch {
      // 読めない記録は比較元なしとして扱う（＝変化ありの安全側）。
    }
  }
  return out;
}

function main() {
  const args = Object.fromEntries(
    process.argv.slice(2).map((a) => {
      const m = a.match(/^--([^=]+)=(.*)$/);
      return m ? [m[1], m[2]] : [a, ""];
    }),
  );
  const listPath = args.list;
  const baseRef = args["base-ref"] || "HEAD";
  const files = listPath && existsSync(listPath)
    ? readFileSync(listPath, "utf8").split("\n").map((s) => s.trim()).filter(Boolean)
    : [];
  const current = [];
  let parseError = false;
  for (const f of files) {
    const target = targetOf(f);
    if (!target) continue;
    try {
      current.push({ target, report: JSON.parse(readFileSync(f, "utf8")) });
    } catch {
      parseError = true;
    }
  }
  const { substantive, details } = compareReports(current, latestReportsAtRef(baseRef));
  // 読めないレポートがある場合は、人が確認できるよう安全側で「変化あり」にする。
  const result = substantive || parseError;
  console.log(`[dryrun-substance] 比較元=${baseRef} 今回のレポート=${current.length}件 実質的な変化=${result}`);
  for (const d of details) console.log(`  - ${d.target}: ${d.changed ? "変化あり" : "変化なし"}（${d.reason}）`);
  if (parseError) console.log("  - 読めないレポートがあるため、変化ありとして扱います。");
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `substantive=${result}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
