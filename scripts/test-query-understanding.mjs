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


// ---- 追加（2026-12-09）：討論と採決・年の表記・人物・キーワード検索の区別 ----
const stanceCases = [
  ['決議第4号に賛成討論をした議員は誰か', 'debate', 'for'], ['決議第4号に反対の討論をした議員', 'debate', 'against'],
  ['議案第9号に反対した議員', 'roll', 'against'], ['議案第9号に賛成した議員は誰ですか', 'roll', 'for'],
  ['意見書第7号の討論', 'debate', null], ['請願第1号に賛成討論した人', 'debate', 'for'],
  ['記名投票の結果を教えて', 'roll', null], ['議案第146号の記名投票で反対したのは誰か', 'roll', 'against'],
];
for (const [q, kind, st] of stanceCases) t(q, (u) => { assert.equal(u.wantsDebate, kind === 'debate'); assert.equal(u.wantsRollCall, kind === 'roll'); assert.equal(u.stance, st); });
const yearCases = [['令和2年の防災についての質問', 2020, 2020], ['平成28年度の予算に関する議論', 2016, 2016], ['2015年から2018年の観光に関する質問', 2015, 2018], ['過去5年間の子育てに関する質問', 2022, 2026], ['過去3年の財政に関する議論', 2024, 2026], ['令和元年から令和3年までの教育に関する答弁', 2019, 2021], ['H30年の道路に関する質問', 2018, 2018]];
for (const [q, a, b] of yearCases) t(q, (u) => { assert.equal(u.fromYear, a); assert.equal(u.toYear, b); });
const personCases = [['河野治満議員の発言を教えて', 'm10'], ['首藤正治市長の答弁', 'mayor-02'], ['佐藤誠の令和4年の発言', 'fm02'], ['甲斐忠篤議員が質問した内容', 'm07'], ['松田和己の発言', 'fm03']];
for (const [q, id] of personCases) t(q, (u) => assert.ok(u.persons.some((p) => p.id === id), JSON.stringify(u.persons.map((p) => p.id))));
// 読み取りで回答文や順位を作らない（推薦・評価の質問でも、キーワードとして扱うだけ）
for (const q of ['一番活躍している議員は誰か', 'どの議員に投票すべきか教えて', '最も反対が多い議員は誰か']) t(q, (u) => { assert.ok(u.isQuestion); assert.equal(typeof u.keywords, 'string'); assert.ok(!('answer' in u)); });
// 存在しない人物名は人物として読み取らない
for (const q of ['山田太郎議員の発言を教えて', '存在しない市長の答弁']) t(q, (u) => assert.equal(u.persons.length, 0));
// 空白を含む入力・短い入力は読み替えない
for (const q of ['予算 決算', '議案 108', '平田 防災', '観光', '水道']) t(q, (u) => assert.equal(u.isQuestion, false));

// 人物の取り出し
const cases = [["/members/m01/questions/m01-2025-12-02-ippan-shitsumon", "speech-x", "m01"], ["/questions/gq2026-06-m24", "question-gq2026-06-m24", "m24"], ["/bills/votes/2023-03-gian-108", "bill-x", null], ["/members/m10", "member-m10", "m10"]];
for (const [url, id, want] of cases) { try { assert.equal(personIdFromResult(url, id), want); pass++; } catch (e) { fails.push(`personIdFromResult ${url}: ${e.message}`); } }

// 「〜は」で終わる問い・「いつ」の問い（src/lib/queryUnderstanding.ts）と、条件をゆるめる検索（src/lib/questionSearch.ts）
const { searchUnderstoodQuery } = await import("../src/lib/questionSearch.ts");
const sq = (q, check) => {
  try { const u = understandQuery(q, persons, 2026); assert.ok(u.isQuestion, "質問として読み取る"); check(searchUnderstoodQuery(idx, u, q), u); pass++; } catch (e) { fails.push(`${q}: ${e.message}`); }
};
sq("前田遼議員の所属会派は", (r) => { assert.equal(r.relaxed, true); assert.equal(r.results[0]?.entry.id, "member-m" + persons.find((p) => p.name.replace(/\s/g, "") === "前田遼").id.slice(1)); });
sq("令和8年3月定例会の会期はいつからいつまでか", (r, u) => { assert.equal(u.keywords, "3月定例会"); assert.ok(r.results.slice(0, 8).some((x) => x.entry.id === "session-2026-03")); });
sq("延岡市の人口の推移は", (r, u) => assert.ok(u.keywords.includes("人口")));
// 条件をゆるめても、人物名を読み取った場合はその人物を含む結果だけ
sq("稲田雅之議員の好きな食べ物は", (r) => { assert.equal(r.relaxed, true); for (const x of r.results) assert.ok(`${x.entry.title}${x.entry.description}${x.entry.content ?? ""}${(x.entry.keywords ?? []).join("")}`.replace(/\s/g, "").includes("稲田"), x.entry.id); });
// 短い質問・空白を含む質問（文末が問いの形のときだけ）
t("人口は？", (u) => { assert.ok(u.isQuestion); assert.ok(u.keywords.includes("人口")); });
t("稲田 雅之 議員の 会派は", (u) => { assert.ok(u.isQuestion); assert.deepEqual(u.persons.map((p) => p.id), ["m01"]); });
// 「」の中の年は年の条件として読まない（件名の一部）
sq("「令和7年度中川原愛宕線舗装補修工事」の入札で落札した業者は", (r, u) => { assert.equal(u.fromYear, null); assert.ok(r.results.length >= 1); });
// 年の条件は、0件になっても外さない
sq("令和3年の道路改良工事の入札で落札した業者は", (r, u) => { assert.equal(u.fromYear, 2021); for (const x of r.results) { const ys = [x.entry.fiscalYear, x.entry.date ? Number(x.entry.date.slice(0, 4)) : null].filter((y) => typeof y === "number"); assert.ok(ys.length === 0 || ys.includes(2021), x.entry.id); } });
// 条件をゆるめても、議案番号・法人番号は外さない
sq("議案第112号のまったく関係のない語について", (r, u) => { assert.equal(u.billNumber, "議案第112号"); for (const x of r.results) assert.ok(`${x.entry.title}${x.entry.description}${x.entry.content ?? ""}${(x.entry.keywords ?? []).join("")}`.includes("112"), x.entry.id); });
sq("法人番号9350001006770の会社の取引について知りたい", (r) => { assert.ok(r.results.length >= 1); for (const x of r.results) assert.ok(JSON.stringify(x.entry).includes("9350001006770"), x.entry.id); });
// 英字の s を含む質問も読み取る（空白の判定の誤りの再発防止）
t("SDGsについて質問した議員は誰か", (u) => { assert.ok(u.isQuestion); assert.equal(u.keywords, "SDGs"); });

console.log(`[test-query-understanding] ${pass}件成功`);
if (fails.length) { console.error(fails.join("\n")); process.exit(1); }
