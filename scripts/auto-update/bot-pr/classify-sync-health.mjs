#!/usr/bin/env node
/**
 * 自動巡回（scripts/sync-council-data.mjs）の結果から、取得エラー・ページ構造の変化の重要度を判定する。
 *
 * 【判定（level）】
 * - ok：問題なし。
 * - warning：一時的な通信エラー（ネットワーク・タイムアウト・5xx・429）が今回だけ起きた、
 *   または一部の資料だけ取得できなかった。ジョブ要約と注釈（::warning）で知らせる。失敗扱いにはしない。
 * - critical：人の確認が必要。ワークフローを失敗扱いにし、GitHub Actions の失敗通知を使う。
 *   - 一覧ページの構造変化の疑い（anomaly：削除検知を停止）・構造不一致（structure-mismatch）
 *   - 一覧ページが 403（アクセス拒否）・404/410（移動・削除）
 *   - 一時的な通信エラーが、前回の巡回に続いて同じカテゴリで連続した
 *   - 1カテゴリ内で資料の取得失敗が多い（3件以上かつ検出数の半分以上）
 *
 * 【再試行（retryNextRun）】
 * 一時的な通信エラーがあった場合は true。ワークフローは「正常実行」の記録（120時間ゲート）を更新せず、
 * 翌日の定期実行で再び巡回する。構造変化・403・404 は再試行しても直らないため false
 * （同じ失敗通知を毎日繰り返さない）。
 *
 * このスクリプトはデータを書き換えず、GitHub API も呼ばない（読み取りと判定だけ）。
 *
 * 使い方：
 *   node scripts/auto-update/bot-pr/classify-sync-health.mjs \
 *     --report=reports/sync-council-data-report.json --state=scripts/_sync-state.json
 *   → GITHUB_OUTPUT に level=ok|warning|critical、retry_next_run=true|false を書き、
 *     注釈（::warning / ::error）とジョブ要約を出す。
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SEVERITY_ORDER = { ok: 0, warning: 1, critical: 2 };

/**
 * 取得エラーの文言（scripts/lib/city-site-fetch.mjs が投げるもの）を種類に分ける。
 * @returns {"transient"|"blocked"|"not-found"|"other"}
 */
export function classifyFetchError(message) {
  const m = String(message ?? "");
  if (/HTTP 403/.test(m)) return "blocked";
  if (/HTTP 40[4]|HTTP 410/.test(m)) return "not-found";
  if (/ネットワークエラー|HTTP 429|HTTP 5\d\d|timeout|aborted|ETIMEDOUT|ECONNRESET|EAI_AGAIN|ENOTFOUND|fetch failed/i.test(m)) {
    return "transient";
  }
  return "other";
}

function categoryLabel(c) {
  return String(c.categoryLabel ?? c.category ?? "不明なカテゴリ");
}

/**
 * @param {object} report reports/sync-council-data-report.json の内容
 * @param {{previousRun?: {categories?: {category: string, status: string}[]}|null}} [options]
 *   previousRun：前回巡回の履歴（scripts/_sync-state.json の history[1]）。連続した通信エラーの判定に使う。
 * @returns {{level: "ok"|"warning"|"critical", retryNextRun: boolean, issues: {category: string, label: string, kind: string, severity: "warning"|"critical", retry: boolean, message: string}[]}}
 */
export function classifySyncHealth(report, { previousRun = null } = {}) {
  const issues = [];
  const prevFailed = new Set(
    (previousRun?.categories ?? []).filter((c) => c && c.status === "fetch-error").map((c) => c.category)
  );
  for (const c of report?.categories ?? []) {
    const label = categoryLabel(c);
    if (c.status === "fetch-error") {
      const kind = classifyFetchError(c.error);
      if (kind === "transient") {
        const repeated = prevFailed.has(c.category);
        issues.push({
          category: c.category,
          label,
          kind: repeated ? "transient-repeated" : "transient",
          severity: repeated ? "critical" : "warning",
          retry: true,
          message: repeated
            ? `${label}：一覧ページを前回に続いて取得できませんでした（再試行後も通信エラー）`
            : `${label}：一覧ページを一時的に取得できませんでした（再試行後も通信エラー。翌日の定期実行で再確認します）`,
        });
      } else {
        issues.push({
          category: c.category,
          label,
          kind,
          severity: "critical",
          retry: false,
          message:
            kind === "blocked"
              ? `${label}：一覧ページへのアクセスが拒否されました（HTTP 403）`
              : kind === "not-found"
                ? `${label}：一覧ページが見つかりません（移動・削除の可能性）`
                : `${label}：一覧ページを取得できませんでした`,
        });
      }
      continue;
    }
    if (c.status === "structure-mismatch") {
      issues.push({ category: c.category, label, kind: "structure", severity: "critical", retry: false, message: `${label}：ページ構造が想定と異なります` });
      continue;
    }
    if (c.status !== "ok") continue; // baseline・対象資料なし 等は問題として扱わない
    if (c.anomaly) {
      issues.push({ category: c.category, label, kind: "structure", severity: "critical", retry: false, message: `${label}：一覧の構造変化の疑い（削除検知を停止しました）` });
    }
    const errors = Number(c.errors) || 0;
    if (errors > 0) {
      const detected = Number(c.detected) || 0;
      const many = errors >= 3 && errors * 2 >= detected;
      issues.push({
        category: c.category,
        label,
        kind: "document-errors",
        severity: many ? "critical" : "warning",
        retry: false,
        message: `${label}：資料${errors}件を取得できませんでした${many ? "（多数）" : ""}`,
      });
    }
  }
  const level = issues.reduce((acc, i) => (SEVERITY_ORDER[i.severity] > SEVERITY_ORDER[acc] ? i.severity : acc), "ok");
  const retryNextRun = issues.some((i) => i.retry);
  return { level, retryNextRun, issues };
}

/** ジョブ要約用の Markdown。 */
export function buildHealthSummary(result) {
  const head = { ok: "問題なし", warning: "注意（失敗扱いにはしません）", critical: "要確認（ワークフローを失敗扱いにして通知します）" }[result.level];
  const lines = ["## 巡回の取得状況（重要度判定）", "", `- 判定: **${result.level}**（${head}）`];
  lines.push(`- 翌日の定期実行で再確認: ${result.retryNextRun ? "する（正常実行の記録を更新しません）" : "しない"}`);
  if (result.issues.length > 0) {
    lines.push("", "| カテゴリ | 種類 | 重要度 | 内容 |", "|---|---|---|---|");
    for (const i of result.issues) {
      lines.push(`| ${i.label.replace(/\|/g, "｜")} | ${i.kind} | ${i.severity} | ${i.message.replace(/\|/g, "｜")} |`);
    }
  }
  return `${lines.join("\n")}\n`;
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
  try {
    return path && existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback;
  } catch {
    return fallback;
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const report = readJsonOr(args.report ?? "reports/sync-council-data-report.json", {});
  const state = readJsonOr(args.state ?? "scripts/_sync-state.json", {});
  // history[0] は今回の巡回（sync-council-data.mjs が記録済み）、history[1] が前回。
  const history = Array.isArray(state?.history) ? state.history : [];
  const previousRun = history[0]?.runAt === report.runAt ? history[1] ?? null : history[0] ?? null;
  const result = classifySyncHealth(report, { previousRun });
  for (const i of result.issues) {
    // 注釈の本文には外部由来の文字列（カテゴリ名は固定値）以外を含めない。
    console.log(`${i.severity === "critical" ? "::error::" : "::warning::"}${i.message}`);
  }
  console.log(`[classify-sync-health] level=${result.level} retry_next_run=${result.retryNextRun} issues=${result.issues.length}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `level=${result.level}\nretry_next_run=${result.retryNextRun}\n`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, buildHealthSummary(result));
    } catch {
      // 要約の書き込み失敗は判定に影響させない。
    }
  }
}

const samePath = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  main();
}
