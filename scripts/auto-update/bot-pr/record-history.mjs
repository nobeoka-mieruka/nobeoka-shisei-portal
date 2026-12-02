#!/usr/bin/env node
/**
 * Phase300：自動PRの作成・更新履歴を1件のJSONとして残し、ジョブ要約へも追記する。
 * 出力した <BOT_PR_DIR>/history-<run_id>.json は、ワークフロー側で Artifact（bot-pr-history-*、90日保存）として保存する。
 *
 * 入力はすべて環境変数（ワークフローの ${{ }} を run: へ直接展開しないため）：
 *   BOT_PR_ACTION   created | updated | unchanged | failed | preview | skipped
 *   BOT_PR_BRANCH   固定ブランチ名
 *   BOT_PR_NUMBER   PR番号（無ければ空）
 *   BOT_PR_URL      PRのURL（無ければ空）
 *   BOT_PR_COMMIT   pushしたコミットSHA（無ければ空）
 *   BOT_PR_CI       CI起動結果（dispatched | dispatch-failed | not-dispatched）
 *   BOT_PR_NOTE     補足
 *   BOT_PR_DIR      出力先ディレクトリ（既定 .bot-pr。ワークフローでは $RUNNER_TEMP/bot-pr を使う）
 *   BOT_PR_META     pr-meta.json のパス（既定 <BOT_PR_DIR>/pr-meta.json）
 *   GITHUB_RUN_ID / GITHUB_SERVER_URL / GITHUB_REPOSITORY / GITHUB_WORKFLOW / GITHUB_STEP_SUMMARY（Actionsが設定）
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const env = process.env;
const outDir = env.BOT_PR_DIR || ".bot-pr";
const metaPath = env.BOT_PR_META || join(outDir, "pr-meta.json");
const meta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, "utf8")) : null;
const runId = env.GITHUB_RUN_ID || "local";
const runUrl =
  env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
    ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
    : null;

const entry = {
  recordedAt: new Date().toISOString(),
  workflow: env.GITHUB_WORKFLOW || null,
  runId,
  runUrl,
  action: env.BOT_PR_ACTION || "unknown",
  branch: env.BOT_PR_BRANCH || null,
  prNumber: env.BOT_PR_NUMBER ? Number(env.BOT_PR_NUMBER) : null,
  prUrl: env.BOT_PR_URL || null,
  commitSha: env.BOT_PR_COMMIT || null,
  ci: env.BOT_PR_CI || "not-dispatched",
  note: env.BOT_PR_NOTE || null,
  title: meta?.title ?? null,
  substantive: meta?.substantive ?? null,
  counts: meta?.counts ?? null,
  checks: meta?.checks ?? null,
  problemCategories: meta?.problemCategories ?? [],
  autoMerge: false,
  autoApprove: false,
};

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `history-${runId}.json`), `${JSON.stringify(entry, null, 2)}\n`, "utf8");

const ACTION_LABELS = {
  created: "自動PRを新規作成しました",
  updated: "既存の自動PRへ差分を集約しました",
  unchanged: "既存の自動PRと同じ内容のため、コミットは追加していません（本文のみ更新）",
  failed: "自動PRの作成・更新に失敗しました",
  preview: "プレビューモード：PR本文だけを作成しました（ブランチ・PRは作成していません）",
  skipped: "実質的な変更が無いため、PRを作成していません",
};

if (env.GITHUB_STEP_SUMMARY) {
  const lines = [
    "## 自動PRの作成履歴（この実行）",
    "",
    `- 結果: ${ACTION_LABELS[entry.action] ?? entry.action}`,
    `- ブランチ: ${entry.branch ?? "-"}`,
    `- PR: ${entry.prUrl ?? "-"}`,
    `- コミット: ${entry.commitSha ?? "-"}`,
    `- PR上のCI起動: ${entry.ci}`,
    entry.counts
      ? `- 差分: 新規${entry.counts.added} / 変更${entry.counts.changed} / 削除${entry.counts.removed} / 確認日時のみ${entry.counts.checkOnly}`
      : "- 差分: 記録なし",
    "- 自動承認・自動マージ: 行っていません",
    entry.note ? `- 補足: ${entry.note}` : "",
    "",
    "> この履歴は Artifact（bot-pr-history-<run_id>）として90日間保存されます。",
    "",
  ].filter((l) => l !== "");
  appendFileSync(env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n\n`);
}
console.log(`[record-history] action=${entry.action} pr=${entry.prUrl ?? "-"} ci=${entry.ci}`);
