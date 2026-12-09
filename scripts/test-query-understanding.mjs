// 質問の読み取り（src/lib/queryUnderstanding.ts）のテスト。
// 討論と採決を取り違えない・人物と年と議案番号を読み取る・キーワード検索は読み替えない、を確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { understandQuery, personIdFromResult } from "../src/lib/queryUnderstanding.ts";

const idx = JSON.parse(readFileSync(new URL("../src/data/searchIndex.json", import.meta.url), "utf8"));
const persons = idx
  .filter((e) => ["member", "former-member", "mayor"].includes(e.type))
  .map((e) => ({ id: (e.sourceId ?? e.id).replace(/^archive-/, ""), name: e.title, url: e.url, kind: e.type }));
let pass = 0;
const fails = [];
const t = (q, check) => {
  try { check(understandQuery(q, persons, 2026)); pass++; } catch (e) { fails.push(`${q}: ${e.message}`); }
};

// 質問文の読み替え
t("障がい福祉について質問した議員は誰か", (u) => { assert.ok(u.isQuestion); assert.equal(u.keywords, "障がい福祉"); assert.equal(u.intent, "who"); assert.ok(u.types.includes("question")); });
t("グループホームについて過去にどのような議論があったか", (u) => { assert.equal(u.keywords, "グループホーム"); assert.ok(u.wantsMinutes); });
t("歴代市長の人口減少対策に関する答弁", (u) => { assert.equal(u.keywords, "人口減少対策"); assert.ok(u.types.includes("mayor")); });
t("過去10年間の財政に関する議論", (u) => { assert.equal(u.keywords, "財政"); assert.equal(u.fromYear, 2017); assert.equal(u.toYear, 2026); });
t("平田信広議員の令和5年の発言", (u) => { assert.deepEqual(u.persons.map((p) => p.id), ["m20"]); assert.equal(u.fromYear, 2023); assert.equal(u.keywords, ""); });
t("三浦久知の政治資金を教えて", (u) => { assert.deepEqual(u.persons.map((p) => p.id), ["mayor-01"]); assert.ok(u.wantsPoliticalFunds); });
t("平成30年から令和2年の防災に関する質問", (u) => { assert.equal(u.fromYear, 2018); assert.equal(u.toYear, 2020); assert.equal(u.keywords, "防災"); });
t("2024年の子育て支援についての一般質問", (u) => { assert.equal(u.fromYear, 2024); assert.equal(u.keywords, "子育て支援"); });
t("令和元年度の水道料金について教えてください", (u) => { assert.equal(u.fromYear, 2019); assert.ok(u.keywords.includes("水道料金")); });
t("読谷山洋司市長の発言", (u) => { assert.deepEqual(u.persons.map((p) => p.id), ["mayor-03"]); assert.ok(u.wantsMinutes); });
t("早瀨賢一議員の質問を教えて", (u) => assert.deepEqual(u.persons.map((p) => p.id), ["m18"]));
t("吉本靖の令和4年の発言", (u) => { assert.deepEqual(u.persons.map((p) => p.id), ["fm01"]); assert.equal(u.persons[0].kind, "former-member"); });

// 討論と採決の区別
t("議案第108号に反対討論した議員は誰か", (u) => { assert.ok(u.wantsDebate); assert.ok(!u.wantsRollCall); assert.equal(u.stance, "against"); assert.equal(u.billNumber, "議案第108号"); });
t("議案第108号に賛成討論をしたのは誰か", (u) => { assert.ok(u.wantsDebate); assert.equal(u.stance, "for"); });
t("議案第108号に反対した議員は誰か", (u) => { assert.ok(u.wantsRollCall); assert.ok(!u.wantsDebate); assert.equal(u.stance, "against"); });
t("記名投票で誰が反対したか", (u) => { assert.ok(u.wantsRollCall); assert.ok(!u.wantsDebate); });
t("議員別の賛否を教えて", (u) => { assert.ok(u.wantsRollCall); assert.equal(u.stance, null); });
t("決議第1号の討論について", (u) => { assert.ok(u.wantsDebate); assert.equal(u.billNumber, "決議第1号"); assert.equal(u.stance, null); });
t("百条委員会の設置に反対討論した議員は誰か", (u) => { assert.ok(u.wantsDebate); assert.ok(u.keywords.includes("百条委員会")); });

// キーワード検索はそのまま（読み替えない）
for (const q of ["市長 予算", "稲田", "議案第108号", "地域新電力", "ごみ 収集", "保育所"]) t(q, (u) => { assert.equal(u.isQuestion, false); assert.equal(u.keywords, q); });
t("", (u) => assert.equal(u.isQuestion, false));

// 人物の取り出し
const cases = [["/members/m01/questions/m01-2025-12-02-ippan-shitsumon", "speech-x", "m01"], ["/questions/gq2026-06-m24", "question-gq2026-06-m24", "m24"], ["/bills/votes/2023-03-gian-108", "bill-x", null], ["/members/m10", "member-m10", "m10"]];
for (const [url, id, want] of cases) { try { assert.equal(personIdFromResult(url, id), want); pass++; } catch (e) { fails.push(`personIdFromResult ${url}: ${e.message}`); } }

console.log(`[test-query-understanding] ${pass}件成功`);
if (fails.length) { console.error(fails.join("\n")); process.exit(1); }
