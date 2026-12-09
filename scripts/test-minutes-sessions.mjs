// 会期ページのない臨時会の議決事項（src/data/minutesSessionDecisions.json）のテスト。
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const data = read("src/data/minutesSessionDecisions.json");
const ledger = new Map(read("src/data/minutesLedger.json").sessions.map((s) => [s.id, s]));
const sitePages = new Set(read("src/data/councilSessions.json").map((s) => s.id));
let pass = 0;
const fails = [];
const t = (name, fn) => { try { fn(); pass++; } catch (e) { fails.push(`${name}: ${e.message}`); } };
const K = "〇一二三四五六七八九";
const kanji = (n) => String(n).split("").map((d) => K[d]).join("");
const RAW = join(ROOT, ".claude/minutes-raw/speeches");

t("会期が1件以上", () => assert.ok(data.sessions.length > 0));
t("会期IDが重複しない", () => assert.equal(new Set(data.sessions.map((s) => s.id)).size, data.sessions.length));
for (const s of data.sessions) {
  const l = ledger.get(s.id);
  t(`${s.id} 台帳にある`, () => assert.ok(l));
  t(`${s.id} 既存の会期ページと重複しない`, () => assert.ok(!l?.siteSessionId || !sitePages.has(l.siteSessionId)));
  t(`${s.id} 議決事項がある（情報のないページを作らない）`, () => assert.ok(s.decisions.length > 0));
  const days = new Set(s.meetingDays.map((d) => d.fileName));
  t(`${s.id} 会議日が台帳と一致`, () => assert.deepEqual([...days].sort(), l.meetingDays.map((d) => d.fileName).sort()));
  for (const d of s.decisions) {
    const name = `${s.id} ${d.itemNumber}`;
    t(`${name} 番号の形`, () => assert.match(d.itemNumber, /^(議案|決議|意見書|請願|陳情)第\d+号$/));
    t(`${name} 件名・方法・結果がある`, () => assert.ok(d.title && d.method && d.result && d.subject));
    const m = d.sourceUrl.match(/^https:\/\/www\.kensakusystem\.jp\/nobeoka\/cgi-bin3\/GetText3\.exe\?48o046ot0cia1xvtw7\/([A-Z]\d{6}[A-Z])\/\d+\//);
    t(`${name} 出典が公式の会議録で、この会期の会議日`, () => assert.ok(m && days.has(m[1])));
    t(`${name} 確認の段階（人による確認と表示しない）`, () => assert.ok(d.verificationStage === "multi-ai-collated" && d.humanVerifiedAt === null && d.verificationMethod));
    if (existsSync(RAW) && m) {
      const text = readFileSync(join(RAW, `${m[1]}.jsonl`), "utf8").replace(/\s/g, "");
      const [, kind, num] = d.itemNumber.match(/^(.+)第(\d+)号$/);
      t(`${name} 件名と番号が会議録の原文にある`, () => assert.ok(text.includes(d.title.replace(/\s/g, "")) && text.includes(`${kind}第${kanji(num)}号`)));
    }
  }
}
console.log(`[test-minutes-sessions] ${pass}件成功（${data.sessions.length}会期・${data.sessions.reduce((a, s) => a + s.decisions.length, 0)}件）`);
if (fails.length) { console.error(fails.join("\n")); process.exit(1); }
