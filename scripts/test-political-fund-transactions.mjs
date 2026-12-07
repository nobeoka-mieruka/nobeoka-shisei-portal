/**
 * 政治資金の明細検索（src/lib/politicalFundTransactions.ts / politicalFundUnifiedSearch.ts）のテスト。
 *
 * 1. 名称の正規化（株式会社／(株)／㈱、前株・後株、全角半角、空白）
 * 2. 実データでの検索（議員・市長・企業・政治団体、議員＋企業、複数年、支払・寄附、目的・日付、PDFページリンク）
 * 3. 確定値（照合済み・置換済みでない明細のみ）と、訂正・未照合の扱い、二重計上の防止
 * 4. 明細合計 ≤ 報告書の区分合計
 * 5. 自然文の解析（13パターン）と、ラベル付きクエリ集合での正解率
 * 6. 空の結果は「収録資料内に該当明細なし」と収録範囲を返す
 * 7. 個人情報：個人・名称非掲載の相手先に名称が無いこと
 *
 * 使い方：node --experimental-strip-types scripts/test-political-fund-transactions.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));

const core = await import("../src/lib/politicalFundTransactions.ts");
const uni = await import("../src/lib/politicalFundUnifiedSearch.ts");

const file = readJson("src/data/politicalFundTransactions.json");
const reports = readJson("src/data/politicalFundReports.json");
const organizations = readJson("src/data/politicalFundOrganizations.json");
const survey = readJson("src/data/politicalFundSurveyStatus.json");
const members = readJson("src/data/members.json");
const formerMembers = readJson("src/data/formerMembers.json");
const mayors = readJson("src/data/archiveMayors.json");
const people = [
  ...members.map((m) => ({ id: m.id, name: m.name, nameKana: m.nameKana ?? null, role: "current-member", profileHref: `/members/${m.id}` })),
  ...formerMembers.map((m) => ({ id: m.id, name: m.name, nameKana: m.nameKana ?? null, role: "former-member", profileHref: "/members/former" })),
  ...mayors.map((m) => ({ id: m.id, name: m.name, nameKana: m.nameKana ?? null, role: m.isCurrentMayor ? "current-mayor" : "former-mayor", profileHref: `/mayors/${m.slug}` })),
];
const ds = { file, reports, organizations, survey, people };

let passed = 0;
const test = (name, fn) => {
  try {
    fn();
    passed++;
  } catch (e) {
    console.error(`FAIL: ${name}`);
    throw e;
  }
};

// ---------------------------------------------------------------------------
// 1. 正規化
// ---------------------------------------------------------------------------
test("略記と正式名・前株後株が同じキーになる", () => {
  const a = core.normalizeCounterpartyName("株式会社ながと");
  const b = core.normalizeCounterpartyName("(株)ながと");
  const c = core.normalizeCounterpartyName("ながと株式会社");
  const d = core.normalizeCounterpartyName("㈱　ながと");
  const e = core.normalizeCounterpartyName("（株）ながと");
  assert.equal(a.key, b.key);
  assert.equal(a.key, c.key);
  assert.equal(a.key, d.key);
  assert.equal(a.key, e.key);
  assert.equal(c.original, "ながと株式会社", "元の表記は保持する");
  assert.equal(b.normalized, "株式会社ながと");
});
test("有限会社の略記（有）・全角英数・空白", () => {
  assert.equal(core.normalizeCounterpartyName("有）クリップ").key, core.normalizeCounterpartyName("有限会社 クリップ").key);
  assert.equal(core.normalizeCounterpartyName("ＭＳ企画株式会社").key, core.normalizeCounterpartyName("MS企画株式会社").key);
  assert.notEqual(core.normalizeCounterpartyName("有限会社河野印刷").key, core.normalizeCounterpartyName("株式会社河野印刷").key, "法人格が違えば別キー");
});
test("法人番号がある場合は法人番号で照合し、名称が同じでも法人番号が違えば統合しない", () => {
  const base = file.transactions.find((t) => t.counterpartyKind === "corporation");
  const t1 = { ...base, corporateNumber: "1234567890123" };
  const t2 = { ...base, corporateNumber: "9999999999999" };
  assert.notEqual(core.counterpartyKeyOf(t1), core.counterpartyKeyOf(t2));
});
test("別名表は確認済みのものだけ（現状は空）", () => {
  assert.deepEqual(Object.keys(core.COUNTERPARTY_ALIASES), []);
});

// ---------------------------------------------------------------------------
// 2. 実データでの検索
// ---------------------------------------------------------------------------
const kono = core.normalizeCounterpartyName("有限会社河野印刷").key;
test("企業名検索：河野印刷への支払いが複数の団体・年にまたがって見つかる", () => {
  const r = core.searchTransactions(ds, "河野印刷", { flow: "expenditure" });
  assert.ok(r.items.length >= 10);
  assert.ok(new Set(r.items.map((t) => t.organizationId)).size >= 4);
  assert.ok(new Set(r.items.map((t) => t.fiscalYear)).size >= 3, "令和5〜7年にまたがる");
  for (const t of r.items) assert.equal(core.counterpartyKeyOf(t), kono);
});
test("表記ゆれ：（有）河野印刷 と 有限会社　河野印刷 が同じ相手先として集計される", () => {
  const agg = core.aggregateByCounterparty(ds, kono);
  assert.ok(agg.originalNames.includes("（有）河野印刷"));
  assert.ok(agg.originalNames.includes("有限会社　河野印刷"));
});
test("支出の目的と年月日が取れる（ゼンリン東海は日付判読不能のため null）", () => {
  const key = core.findCounterpartyKeys(ds, "株式会社ブロス")[0];
  const agg = core.aggregateByCounterparty(ds, key);
  assert.deepEqual(agg.items.map((t) => [t.date, t.purpose, t.amount]), [
    ["2023-01-27", "新聞印刷代", 176000],
    ["2023-04-13", "デザイン費", 440000],
  ]);
  const zenrin = core.aggregateByCounterparty(ds, core.findCounterpartyKeys(ds, "ゼンリン東海")[0]);
  assert.equal(zenrin.items[0].date, null);
});
test("根拠PDFのページリンク（sourceUrl#page=N）", () => {
  const t = core.searchTransactions(ds, "五ヶ瀬不動産").items[0];
  assert.equal(core.pageLink(t), `${t.sourceUrl}#page=${t.pageNumber}`);
  assert.match(core.pageLink(t), /^https:\/\/www\.pref\.miyazaki\.lg\.jp\/.+\.pdf#page=7$/);
});
test("寄附元の検索：国民民主党宮崎県総支部連合会から複数団体への寄附", () => {
  const key = core.findCounterpartyKeys(ds, "国民民主党宮崎県総支部連合会")[0];
  const agg = core.aggregateByCounterparty(ds, key);
  assert.ok(agg.donationsReceived.count >= 20);
  assert.equal(agg.paidByGroups.count, 0);
  assert.ok(agg.organizationIds.length >= 5);
});
test("議員名検索：甲斐忠篤（m07）の関連団体の明細", () => {
  const v = uni.personView(ds, "m07");
  assert.deepEqual(v.organizationIds, ["pf-org-006"]);
  assert.ok(v.items.length >= 10);
  assert.ok(v.payees.some((p) => p.label === "有限会社河野印刷"));
  assert.match(v.notice, /本人の個人収入ではありません/);
});
test("市長名検索：三浦久知（mayor-01）の関連団体の支出先", () => {
  const v = uni.personView(ds, "mayor-01");
  assert.deepEqual(v.organizationIds, ["pf-org-001"]);
  assert.ok(v.payees.some((p) => p.label === "ヴォーグ有限会社"));
  assert.ok(v.donors.every((d) => !d.named || d.kind !== "individual"));
});
test("政治団体名検索：はやせけんいち後援会のビュー（訂正報告書を含む）", () => {
  const v = uni.organizationView(ds, "pf-org-015");
  assert.ok(v.publishedYears.includes(2025));
  assert.ok(v.corrections.length >= 1, "令和6年分の訂正後の記載");
  assert.deepEqual(v.politicianIds, ["m18"]);
});
test("議員＋企業の複合検索（自然文）", () => {
  const r = uni.runUnifiedSearch(ds, "甲斐忠篤議員 河野印刷");
  assert.equal(r.parsed.intent, "person-counterparty-flows");
  assert.ok(r.items.length > 0);
  assert.ok(r.items.every((t) => t.organizationId === "pf-org-006"));
});
test("年の絞り込み：令和7年・過去3年・特定年は選択肢がデータ由来", () => {
  const dataYears = [...new Set([...file.targetFiscalYears, ...file.transactions.map((t) => t.fiscalYear)])].sort((a, b) => a - b);
  assert.deepEqual(core.availableYears(ds), dataYears);
  assert.ok([2021, 2022, 2023, 2024, 2025].every((y) => dataYears.includes(y)));
  const r7 = core.searchTransactions(ds, "", { years: 2025 });
  assert.ok(r7.items.length > 0 && r7.items.every((t) => t.fiscalYear === 2025));
  assert.deepEqual(core.resolveYears(ds, "last3"), [2023, 2024, 2025]);
});
test("金額条件：10万円以上", () => {
  const r = uni.runUnifiedSearch(ds, "河野印刷 10万円以上");
  assert.ok(r.items.length > 0 && r.items.every((t) => t.amount >= 100000));
});

// ---------------------------------------------------------------------------
// 3. 確定値・訂正・二重計上
// ---------------------------------------------------------------------------
test("確定値は照合済み・置換済みでない明細だけ（未照合と置換済みは別に数える）", () => {
  const t0 = file.transactions[0];
  const fake = {
    ...ds,
    file: {
      ...file,
      transactions: [
        ...file.transactions,
        { ...t0, id: "pft-test-unverified-001", verificationStatus: "unverified", amount: 1111 },
        { ...t0, id: "pft-test-superseded-001", correctionStatus: "superseded", amount: 2222 },
      ],
    },
  };
  const key = core.counterpartyKeyOf(t0);
  const real = core.searchTransactions(ds, "", { organizationIds: [t0.organizationId] });
  const r = core.searchTransactions(fake, "", { organizationIds: [t0.organizationId] });
  assert.equal(r.confirmedTotal, real.confirmedTotal);
  assert.equal(r.meta.verification.unverifiedCount, 1);
  assert.equal(r.meta.verification.unverifiedAmount, 1111);
  assert.equal(r.meta.verification.supersededCount, 1);
  if (key) assert.equal(core.aggregateByCounterparty(fake, key).excluded.length, 2);
});
test("訂正報告書の反映：訂正後の明細は corrected として確定値に含まれる", () => {
  const corrected = file.transactions.filter((t) => t.correctionStatus === "corrected");
  assert.ok(corrected.length >= 8);
  assert.ok(corrected.every(core.isConfirmed));
});
test("二重計上の防止：政治家別内訳は非加算として返し、団体別の合計と相手先の合計が一致する", () => {
  const agg = core.aggregateByCounterparty(ds, kono);
  const byOrg = Object.values(agg.byOrganization).reduce((s, b) => s + b.amount, 0);
  assert.equal(byOrg, agg.paidByGroups.amount + agg.donationsReceived.amount + agg.nonDonationIncome.amount);
  assert.ok("byPoliticianNonAdditive" in agg);
  // 1団体に2人の政治家が紐付くケースを作っても団体別合計は変わらない
  const t0 = file.transactions.find((t) => core.counterpartyKeyOf(t) === kono);
  const fake = { ...ds, file: { ...file, transactions: file.transactions.map((t) => (t.id === t0.id ? { ...t, relatedPoliticianIds: [...t.relatedPoliticianIds, "m99"] } : t)) } };
  const agg2 = core.aggregateByCounterparty(fake, kono);
  assert.equal(Object.values(agg2.byOrganization).reduce((s, b) => s + b.amount, 0), byOrg);
});
test("人物ビューの合算は本年の収入だけ（前年繰越を足さない）", () => {
  const v = uni.personView(ds, "mayor-01");
  const r7 = v.combined.find((c) => c.fiscalYear === 2025);
  const rep = reports.find((r) => r.id === "pfr-pf-org-001-r7");
  assert.equal(r7.totalIncome, rep.totalIncome);
});
test("報告書の数値（区分合計）と明細合計は別に扱う", () => {
  const v = uni.organizationView(ds, "pf-org-022");
  const f = v.figures.find((x) => x.fiscalYear === 2023);
  const itemized = v.items.filter((t) => t.fiscalYear === 2023 && t.direction === "expenditure").reduce((s, t) => s + t.amount, 0);
  assert.ok(itemized < f.totalExpenditure, "明細の記載がない部分がある");
});

// ---------------------------------------------------------------------------
// 4. 区分合計との照合
// ---------------------------------------------------------------------------
test("明細合計 ≤ 報告書の区分合計（区分合計が未登録のものは除く）", () => {
  const rec = core.reconcileWithReports(ds);
  assert.ok(rec.length > 30);
  assert.deepEqual(rec.filter((r) => r.status === "exceeds"), []);
  for (const r of rec.filter((x) => x.status === "ok")) assert.ok(r.unitemized >= 0);
});

// ---------------------------------------------------------------------------
// 5. 自然文
// ---------------------------------------------------------------------------
test("曖昧な名字は全候補を返して自動で決めない", () => {
  const e = uni.resolveEntities(ds, "甲斐議員 印刷費");
  assert.equal(e.people.length, 1);
  assert.ok(e.people[0].needsDisambiguation);
  assert.ok(e.people[0].candidates.length >= 3);
  const r = uni.runUnifiedSearch(ds, "甲斐議員 印刷費");
  assert.equal(r.items.length, 0);
  assert.match(r.meta.emptyMessage, /候補が複数/);
});
test("三浦（市長2人）は「市長」でも候補が複数", () => {
  const e = uni.resolveEntities(ds, "三浦市長の関連政治団体");
  assert.ok(e.people[0].needsDisambiguation);
  assert.ok(e.people[0].candidates.every((c) => c.role.endsWith("mayor")));
});

const LABELED = [
  { q: "株式会社ながとにどの議員の関連政治団体がいくら支払ったか", intent: "payments-to-counterparty", cp: "ながと" },
  { q: "国民民主党宮崎県総支部連合会からどの議員の関連政治団体がいくら献金を受けたか", intent: "donations-from-counterparty", cp: "国民民主党宮崎県総支部連合会" },
  { q: "有限会社河野印刷と政治団体の過去3年間の資金の流れを教えて", intent: "flows-with-counterparty", cp: "河野印刷", years: "last3" },
  { q: "0982株式会社への支出目的と支払日を一覧にして", intent: "expenditure-details-to-counterparty", cp: "0982" },
  { q: "複数の政治団体に共通する支出先を教えて", intent: "common-payees" },
  { q: "長友幸子議員の関連政治団体は、どの企業にいくら支払っていますか？", intent: "person-payees", person: "m17" },
  { q: "はやせけんいち議員の関連政治団体は、どの企業からいくら寄附を受けていますか？", intent: "person-donors", person: "m18" },
  { q: "株式会社ブロスに支払いをした議員の関連政治団体を教えてください", intent: "payments-to-counterparty", cp: "ブロス" },
  { q: "延岡市医師連盟から寄附を受けた政治団体を教えてください", intent: "donations-from-counterparty", cp: "延岡市医師連盟" },
  { q: "甲斐忠篤議員と有限会社河野印刷の過去3年間の資金取引を教えてください", intent: "person-counterparty-flows", person: "m07", cp: "河野印刷", years: "last3" },
  { q: "複数の議員の関連政治団体に共通する支出先を教えてください", intent: "common-payees" },
  { q: "三浦久知市長の事務所費の支出先を年度別に教えてください", intent: "person-category-payees-by-year", person: "mayor-01" },
  { q: "株式会社ゼンリン東海への支出目的と支払日を教えてください", intent: "expenditure-details-to-counterparty", cp: "ゼンリン東海" },
  { q: "みねだ克明後援会 令和6年", intent: "search", org: "pf-org-024", years: 2024 },
  { q: "宮田博徳議員 10万円以上", intent: "search", person: "m24" },
  { q: "株式会社ながと 寄附", intent: "donations-from-counterparty", cp: "ながと" },
  { q: "0982株式会社 令和7年", intent: "search", cp: "0982", years: 2025 },
  { q: "うちだりさ後援会 事務所費", intent: "search", org: "pf-org-022" },
  { q: "株式会社ながと 過去3年間", intent: "search", cp: "ながと", years: "last3" },
  { q: "松本哲也 印刷", intent: "search", person: "fm07" },
];

let correct = 0;
const misses = [];
for (const l of LABELED) {
  const p = uni.parseNaturalLanguageQuery(ds, l.q);
  const ok =
    p.intent === l.intent &&
    (!l.cp || p.entities.counterparties.some((c) => c.text.includes(core.counterpartyCoreOf(core.normalizeCounterpartyName(l.cp).key)) || c.displayNames.some((n) => n.includes(l.cp)))) &&
    (!l.person || p.entities.people.some((m) => !m.needsDisambiguation && m.candidates.some((c) => c.id === l.person))) &&
    (!l.org || p.entities.organizations.some((o) => o.organizationIds.includes(l.org))) &&
    (l.years === undefined || p.filters.years === l.years);
  if (ok) correct++;
  else misses.push({ q: l.q, intent: p.intent, people: p.entities.people.map((m) => m.candidates.map((c) => c.id)), cps: p.entities.counterparties.map((c) => c.text), years: p.filters.years });
}
const precision = correct / LABELED.length;
console.log(`[test-political-fund-transactions] labeled NL queries: ${correct}/${LABELED.length} correct (precision ${(precision * 100).toFixed(1)}%)`);
if (misses.length) console.log(JSON.stringify(misses, null, 2));
test("ラベル付きクエリ集合の正解率が90%以上", () => assert.ok(precision >= 0.9));

test("13パターンの結果は出典・年・収録範囲・検証状況を持つ", () => {
  for (const l of LABELED.slice(0, 13)) {
    const r = uni.runUnifiedSearch(ds, l.q);
    assert.ok(Array.isArray(r.meta.sources));
    assert.ok(Array.isArray(r.meta.yearsCovered));
    assert.ok(r.meta.coverage.description.length > 0);
    assert.ok("confirmedCount" in r.meta.verification);
    if (r.items.length) assert.ok(r.meta.sources.length > 0, l.q);
  }
});
test("共通する支出先：河野印刷が4団体以上", () => {
  const c = core.commonCounterparties(ds, { direction: "expenditure" });
  const k = c.find((x) => x.key === kono);
  assert.ok(k && k.organizationIds.length >= 4);
});

// ---------------------------------------------------------------------------
// 6. 空の結果
// ---------------------------------------------------------------------------
test("空の結果は「収録資料内に該当明細なし」と収録範囲", () => {
  const r = core.searchTransactions(ds, "存在しない商事");
  assert.equal(r.items.length, 0);
  assert.equal(r.meta.emptyMessage, "収録資料内に該当明細なし");
  assert.match(uni.emptyMessageWithScope(r.meta), /収録範囲/);
  assert.doesNotMatch(r.meta.emptyMessage, /存在しない|ありません/);
  const u = uni.runUnifiedSearch(ds, "存在しない商事");
  assert.equal(u.items.length, 0, "統合検索でも認識できない語は部分一致で絞り込む");
  assert.equal(u.meta.emptyMessage, "収録資料内に該当明細なし");
  const v = uni.runUnifiedSearch(ds, "印刷 令和7年");
  assert.ok(v.items.length > 0 && v.items.every((t) => t.fiscalYear === 2025));
});

// ---------------------------------------------------------------------------
// 7. グラフ・個人情報
// ---------------------------------------------------------------------------
test("グラフ：所属線と資金の流れを区別し、各辺が明細IDを持つ（確定値のみ）", () => {
  const g = uni.fundGraph(ds, { organizationIds: ["pf-org-006"] });
  assert.ok(g.edges.some((e) => e.kind === "affiliation"));
  assert.ok(g.edges.some((e) => e.kind === "flow"));
  for (const e of g.edges) assert.ok(e.transactionIds.length > 0);
  const ids = new Set(file.transactions.filter(core.isConfirmed).map((t) => t.id));
  for (const e of g.edges.filter((x) => x.kind === "flow")) for (const id of e.transactionIds) assert.ok(ids.has(id));
});
test("個人・名称非掲載の相手先は名称を持たない", () => {
  for (const t of file.transactions) {
    if (["individual", "unclassified", "unknown"].includes(t.counterpartyKind)) {
      assert.equal(t.counterpartyNameOriginal, null, t.id);
      assert.equal(t.counterpartyNameNormalized, null, t.id);
    }
  }
  const text = JSON.stringify(file);
  for (const p of ["丁目", "番地"]) assert.ok(!text.includes(p), `住所らしき語「${p}」を含まない`);
});
test("要旨から収録した報告書（summary-income-only）は寄附（収入）だけで、件数が収録範囲と一致する", () => {
  const summary = file.coverage.filter((c) => c.status === "summary-income-only");
  for (const c of summary) {
    const items = file.transactions.filter((t) => t.reportId === c.reportId);
    assert.equal(items.length, c.itemizedLineCount, c.reportId);
    for (const t of items) {
      assert.equal(t.direction, "income", t.id);
      assert.ok(t.incomeCategory.startsWith("寄附"), t.id);
      assert.match(t.sourceUrl, /^https:\/\/www\.pref\.miyazaki\.lg\.jp\/documents\//, t.id);
    }
  }
  const scope = core.coverageScope(ds);
  assert.equal(scope.summaryIncomeOnlyReportCount, summary.length);
  if (summary.length) assert.ok(scope.description.includes("支出の相手先は未収録"));
});

console.log(`[test-political-fund-transactions] ${passed} passed`);
