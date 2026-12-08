/**
 * 会期要約の「作成日（summaryGeneratedAt）」と「人による確認日（summaryVerifiedAt）」の分離（2026-12-08、PR #40 の再発防止）。
 * - 自動生成スクリプトは summaryVerifiedAt へ代入しない
 * - 画面は、確認日が作成日より前なら「確認前」と表示する
 * - データの日付の形式
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let checks = 0;
const ok = (cond, msg) => {
  checks += 1;
  assert.ok(cond, msg);
};

const gen = readFileSync("scripts/generate-session-summaries.mjs", "utf8")
  .split(/\r?\n/)
  .filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*"))
  .join("\n");
ok(!/summaryVerifiedAt\s*=/.test(gen), "generate-session-summaries.mjs は summaryVerifiedAt を書き換えない");
ok(/summaryGeneratedAt\s*=\s*today/.test(gen), "generate-session-summaries.mjs は summaryGeneratedAt に生成日を入れる");

const page = readFileSync("src/pages/CouncilSessionDetailPage.tsx", "utf8");
ok(/summaryVerifiedAt >= session\.summaryGeneratedAt/.test(page), "画面は確認日と作成日を比較する");
ok(/確認前/.test(page), "確認日が作成日より前なら「確認前」と表示する");

const DATE = /^\d{4}-\d{2}-\d{2}$/;
for (const s of JSON.parse(readFileSync("src/data/councilSessions.json", "utf8"))) {
  if (s.summaryGeneratedAt !== undefined) ok(DATE.test(s.summaryGeneratedAt), `${s.id}: summaryGeneratedAt の形式`);
  if (s.summaryVerifiedAt !== undefined) ok(DATE.test(s.summaryVerifiedAt), `${s.id}: summaryVerifiedAt の形式`);
}

console.log(`[test-session-summary-dates] ${checks} checks passed`);
