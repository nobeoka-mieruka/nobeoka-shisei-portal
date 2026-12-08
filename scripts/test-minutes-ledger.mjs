/**
 * 会議録の収録台帳（src/data/minutesLedger.json、TASK-258）の検証。
 * - 本文を含まない（bodyStored=false、本文らしき項目が無い）
 * - id の重複なし、日付の形式、ファイル名（H/R＋元号年＋月日＋A）と日付の一致、公式会議録URLの形式
 * - 当サイトの会期ページとの対応は、その会期に同じ本会議日（ファイル名）がある場合だけ
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ledger = JSON.parse(readFileSync("src/data/minutesLedger.json", "utf8"));
const site = JSON.parse(readFileSync("src/data/councilSessions.json", "utf8"));
const siteFiles = new Map(site.map((s) => [s.id, new Set((s.meetingDays ?? []).map((d) => d.fileName))]));
let n = 0;
const ok = (c, m) => {
  n += 1;
  assert.ok(c, m);
};

ok(ledger.bodyStored === false, "会議録の本文は保存していない");
ok(/^\d{4}-\d{2}-\d{2}$/.test(ledger.retrievedAt), "取得日の形式");
const ids = new Set();
const files = new Set();
for (const s of ledger.sessions) {
  ok(!ids.has(s.id), `${s.id}: id の重複なし`);
  ids.add(s.id);
  ok(["定例会", "臨時会", null].includes(s.sessionType), `${s.id}: 区分`);
  ok(s.firstMeetingDate <= s.lastMeetingDate, `${s.id}: 本会議日の順序`);
  ok(Array.isArray(s.meetingDays) && s.meetingDays.length > 0, `${s.id}: 本会議日がある`);
  for (const k of Object.keys(s)) ok(!/text|body|content|speech/i.test(k), `${s.id}: 本文らしき項目（${k}）を持たない`);
  for (const d of s.meetingDays) {
    ok(!files.has(d.fileName), `${d.fileName}: 本会議日の重複なし`);
    files.add(d.fileName);
    const m = d.fileName.match(/^([HR])(\d{2})(\d{2})(\d{2})A$/);
    ok(m, `${d.fileName}: ファイル名の形式`);
    const year = (m[1] === "H" ? 1988 : 2018) + Number(m[2]);
    ok(d.date === `${year}-${m[3]}-${m[4]}`, `${d.fileName}: ファイル名と日付が一致（${d.date}）`);
    ok(!("minutesUrl" in d), `${d.fileName}: URL はファイル名から組み立てる（データに持たない）`);
  }
  if (s.siteSessionId !== null) {
    ok(siteFiles.has(s.siteSessionId), `${s.id}: 対応する会期ページ（${s.siteSessionId}）が存在する`);
    ok(s.meetingDays.some((d) => siteFiles.get(s.siteSessionId).has(d.fileName)), `${s.id}: 対応は本会議日の一致に基づく`);
  }
}
const page = readFileSync("src/pages/CouncilMinutesLedgerPage.tsx", "utf8");
ok(page.includes("ResultFrame.exe?Code=48o046ot0cia1xvtw7&fileName="), "ページで公式会議録のURLを組み立てる");
console.log(`[test-minutes-ledger] ${n} checks passed（会期 ${ledger.sessions.length}件・本会議日 ${files.size}日）`);
