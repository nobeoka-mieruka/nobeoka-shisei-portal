/**
 * 会議録本文の取得状況（src/data/minutesBodyStatus.json）の検査（2026-12-08、TASK-258）。
 * 公開データに本文・発言者名・抜粋を含めない（件数だけ）こと、会議日が台帳に存在すること、合計が一致することを確かめる。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), "utf8"));
const status = read("src/data/minutesBodyStatus.json");
const ledger = read("src/data/minutesLedger.json");
const ledgerDays = new Set(ledger.sessions.flatMap((s) => s.meetingDays.map((d) => d.fileName)));
let n = 0;
const ok = (c, m) => {
  n += 1;
  assert.ok(c, m);
};
ok(typeof status.note === "string" && status.note.includes("機械"), "機械抽出であることを明記");
ok(status.totals.ledgerDays === ledgerDays.size, "台帳の会議日数と一致");
let speeches = 0;
let debates = 0;
for (const [fileName, d] of Object.entries(status.days)) {
  ok(ledgerDays.has(fileName), `${fileName}: 台帳に存在する会議日`);
  ok(Object.keys(d).every((k) => ["speechCount", "debateCount", "voteStatementCount"].includes(k)), `${fileName}: 件数以外の項目を持たない`);
  ok(Object.values(d).every((v) => Number.isInteger(v) && v >= 0), `${fileName}: 件数は0以上の整数`);
  ok(d.speechCount > 0, `${fileName}: 取得済みの日は発言が1件以上`);
  speeches += d.speechCount;
  debates += d.debateCount;
}
ok(status.totals.fetchedDays === Object.keys(status.days).length, "取得日数の合計が一致");
ok(status.totals.speeches === speeches, "発言数の合計が一致");
ok(status.totals.debates === debates, "討論数の合計が一致");
// 本文・氏名らしき文字列を含めない（数字と既定のキー・説明文以外の日本語を持たない）
const daysJson = JSON.stringify(status.days);
ok(!/[ぁ-んァ-ヶ一-龠]/.test(daysJson), "会議日ごとのデータに日本語の文字列（本文・氏名）を含めない");
console.log(`[test-minutes-body-status] ${n} checks passed（本文取得 ${status.totals.fetchedDays}／${status.totals.ledgerDays}日）`);
