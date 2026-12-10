/**
 * Phase309（TASK-231）：プロフィールページの政治資金セクションのテスト。
 *
 * 1. 紐付け：政治家と政治団体はIDだけ（relatedMemberId と politicalFundSurveyStatus.json の organizationLinks）で
 *    結び付く。氏名・団体名の文字列が一致しても、IDが無ければ結び付かない。
 * 2. 状態：収支報告書確認済み／一部年度収録済み／関連団体確認済み・報告書未取得／関連団体調査中／
 *    関連団体未確認／解散済み／資料公開期間終了 をデータから導く。
 * 3. 欠損：収録していない年分を0で埋めない（系列はnull、収入総額は構成要素が欠けたらnull）。
 * 4. 実データ：調査状況ファイルの参照先が存在し、UNRの政治家が「調査中」になる等。
 * 5. プリレンダリング（dist/ がある場合）：全ての政治家プロフィールに政治資金セクションが含まれる。
 *
 * 使い方：node --experimental-strip-types scripts/test-political-fund-profile.mjs
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));
const readText = (p) => readFileSync(join(root, p), "utf8");

const core = await import("../src/lib/politicalFundProfileCore.ts");
const {
  derivePoliticalFundProfileStatus,
  linkedOrganizationsFor,
  linkedPoliticianIdsFor,
  organizationSeries,
  metricValue,
  fiscalYearToWesternYear,
  formatYen,
  formatManYenSupplement,
  POLITICAL_FUND_PROFILE_STATUSES,
  POLITICAL_FUND_PROFILE_STATUS_DESCRIPTIONS,
} = core;
// 元号換算は config/site.ts の toEraYearLabel に一本化されている（画面側の politicalFundYearLabel と同じ組み立て）。
const { toEraYearLabel } = await import("../src/config/site.ts");
const yearLabel = (y) => `${toEraYearLabel(y)}分`;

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

// ---- テスト専用の架空データ（サイトには使わない） ----
const org = (id, extra = {}) => ({
  id,
  name: `テスト団体${id}`,
  organizationType: "後援会",
  representativeName: "テスト 太郎",
  treasurerName: null,
  verificationStatus: "confirmed",
  relatedMemberId: null,
  relatedPersonName: null,
  disclosureAuthority: "宮崎県選挙管理委員会",
  officialListUrl: "https://example.invalid/list",
  verifiedAt: "2026-12-04",
  notes: null,
  ...extra,
});
const report = (organizationId, fiscalYear, v = {}) => ({
  id: `r-${organizationId}-${fiscalYear}`,
  organizationId,
  fiscalYear,
  reportStatus: "確認済み",
  amountUnit: "円",
  carriedOverFromPreviousYear: 100,
  totalIncome: 200,
  incomeBreakdown: null,
  totalExpenditure: 50,
  expenditureBreakdown: null,
  carriedOverToNextYear: 250,
  publishedDate: null,
  sourceTitle: null,
  sourceUrl: "https://example.invalid/r.pdf",
  verifiedAt: "2026-12-04",
  notes: null,
  ...v,
});
const emptySurvey = () => ({ politicians: {}, organizationLinks: [], organizationFacts: {} });

test("IDで紐付く（relatedMemberId）", () => {
  const ds = { organizations: [org("o1", { relatedMemberId: "x1" })], reports: [], survey: emptySurvey() };
  assert.deepEqual(linkedOrganizationsFor(ds, "x1").map((l) => l.organization.id), ["o1"]);
  assert.deepEqual(linkedPoliticianIdsFor(ds, "o1"), ["x1"]);
});

test("氏名・団体名が一致してもIDが無ければ紐付かない（名前一致による紐付けをしない）", () => {
  const ds = {
    organizations: [org("o1", { name: "x1後援会", relatedPersonName: "x1", representativeName: "x1" })],
    reports: [report("o1", "令和6年分")],
    survey: emptySurvey(),
  };
  assert.equal(linkedOrganizationsFor(ds, "x1").length, 0);
  assert.equal(derivePoliticalFundProfileStatus(ds, "x1").status, "関連団体未確認");
});

test("organizationLinks（市長等）でIDにより紐付く", () => {
  const survey = emptySurvey();
  survey.organizationLinks.push({ politicianId: "mayor-x", organizationId: "o1", relation: "資金管理団体", basis: "根拠", checkedAt: "2026-12-04" });
  const ds = { organizations: [org("o1")], reports: [], survey };
  const linked = linkedOrganizationsFor(ds, "mayor-x");
  assert.equal(linked.length, 1);
  assert.equal(linked[0].source, "organizationLink");
  assert.equal(linked[0].relation, "資金管理団体");
});

test("状態：収支報告書確認済み・一部年度収録済み・報告書未取得・解散済み", () => {
  const ds = {
    organizations: [
      org("full", { relatedMemberId: "a" }),
      org("part", { relatedMemberId: "b" }),
      org("none", { relatedMemberId: "c" }),
      org("gone", { relatedMemberId: "d" }),
    ],
    reports: [
      report("full", "令和5年分"),
      report("full", "令和6年分"),
      report("part", "令和6年分"),
      report("gone", "令和5年分"),
    ],
    survey: { ...emptySurvey(), organizationFacts: { gone: { dissolved: true, dissolvedOn: "2023-05-23", basis: "x", checkedAt: "2026-12-04" } } },
  };
  assert.equal(derivePoliticalFundProfileStatus(ds, "a").status, "収支報告書確認済み");
  assert.equal(derivePoliticalFundProfileStatus(ds, "b").status, "一部年度収録済み");
  assert.equal(derivePoliticalFundProfileStatus(ds, "c").status, "関連団体確認済み・報告書未取得");
  assert.equal(derivePoliticalFundProfileStatus(ds, "d").status, "解散済み");
});

test("状態：紐付けが無い場合は調査状況ファイル、それも無ければ関連団体未確認", () => {
  const survey = emptySurvey();
  survey.politicians.s1 = { status: "関連団体調査中", checkedYears: [], note: "n", checkedAt: "2026-12-04" };
  survey.politicians.s2 = { status: "資料公開期間終了", checkedYears: [], note: "n", checkedAt: "2026-12-04" };
  const ds = { organizations: [], reports: [], survey };
  assert.equal(derivePoliticalFundProfileStatus(ds, "s1").status, "関連団体調査中");
  assert.equal(derivePoliticalFundProfileStatus(ds, "s2").status, "資料公開期間終了");
  assert.equal(derivePoliticalFundProfileStatus(ds, "nobody").status, "関連団体未確認");
});

test("状態の説明は「存在しない」「未提出」と断定しない", () => {
  for (const s of POLITICAL_FUND_PROFILE_STATUSES) {
    const d = POLITICAL_FUND_PROFILE_STATUS_DESCRIPTIONS[s];
    assert.ok(d, s);
    assert.ok(!/存在しません。|未提出です|提出していません/.test(d), `${s}: ${d}`);
  }
});

test("欠損年分を0で埋めない（系列はnull、線でつながない）", () => {
  const ds = {
    organizations: [org("o1")],
    reports: [report("o1", "令和5年分"), report("o1", "令和7年分", { totalIncome: null })],
    survey: emptySurvey(),
  };
  const s = organizationSeries(ds, "o1", "totalIncome", yearLabel);
  assert.deepEqual(s.map((p) => p.label), ["令和5年分", "令和6年分", "令和7年分"]);
  assert.deepEqual(s.map((p) => p.value), [200, null, null]);
  const total = organizationSeries(ds, "o1", "incomeTotal", yearLabel);
  assert.deepEqual(total.map((p) => p.value), [300, null, null]);
  assert.equal(metricValue(undefined, "totalIncome"), null);
  assert.equal(formatYen(null), "確認中");
  assert.equal(formatYen(1334850), "1,334,850円");
  assert.equal(formatManYenSupplement(1334850), "約133.5万円");
  assert.equal(formatManYenSupplement(9999), null);
});

test("年分の変換", () => {
  assert.equal(fiscalYearToWesternYear("令和6年分"), 2024);
  assert.equal(fiscalYearToWesternYear("令和元年分"), 2019);
  assert.equal(fiscalYearToWesternYear("平成30年分"), 2018);
  assert.equal(fiscalYearToWesternYear("不明"), null);
  assert.equal(yearLabel(2024), "令和6年分");
  assert.equal(yearLabel(2019), "令和元年分");
});

// ---- 2026-12-07：公表区分・訂正・PDF・内訳・6区分 ----
const {
  reportPublicationType,
  hasPublicationTypeData,
  reportCorrectionLabel,
  reportCorrectionInfo,
  reportBreakdownSourcePages,
  organizationAliasNames,
  pdfHrefWithPage,
  reportPdfPage,
  reportPdfHref,
  isArchivedSourceUrl,
  breakdownItems,
  derivePoliticalFundCoverageCategory,
  POLITICAL_FUND_COVERAGE_CATEGORIES,
  POLITICAL_FUND_COVERAGE_DESCRIPTIONS,
  POLITICAL_FUND_ARCHIVE_LABEL,
} = core;

test("公表区分・訂正：項目が無ければ「確認中」（「なし」にしない）", () => {
  const r = report("o1", "令和6年分");
  assert.equal(reportPublicationType(r), null);
  assert.equal(reportCorrectionLabel(r), "確認中");
  assert.equal(reportCorrectionInfo(r), null);
  assert.equal(hasPublicationTypeData([r]), false);
  const withCorrection = report("o1", "令和6年分", {
    correctionReport: { correctedOn: "2026-03-01", listingUrl: "https://example.invalid/list", note: "n" },
  });
  assert.equal(reportCorrectionLabel(withCorrection), "あり");
  assert.deepEqual(reportCorrectionInfo(withCorrection), { correctedOn: "2026-03-01", listingUrl: "https://example.invalid/list", note: "n" });
  assert.equal(reportCorrectionInfo(report("o1", "令和6年分", { correctionReport: true })), null, "形の違う値は使わない");
  const corrected = report("o1", "令和6年分", { publicationType: "訂正" });
  assert.equal(reportPublicationType(corrected), "訂正");
  assert.equal(reportCorrectionLabel(corrected), "あり");
  assert.equal(hasPublicationTypeData([r, corrected]), true);
  assert.equal(reportPublicationType(report("o1", "令和6年分", { publicationType: "解散団体" })), "解散団体");
  assert.equal(reportPublicationType(report("o1", "令和6年分", { publicationType: "不明な区分" })), null);
});

test("内訳の記載ページ・団体の別表記を防御的に読む", () => {
  const r = report("o1", "令和6年分", { breakdownSourcePages: { income: [3, 0, "4"], expenditure: [] } });
  assert.deepEqual(reportBreakdownSourcePages(r, "income"), [3]);
  assert.deepEqual(reportBreakdownSourcePages(r, "expenditure"), []);
  assert.deepEqual(reportBreakdownSourcePages(report("o1", "令和6年分"), "income"), []);
  assert.equal(pdfHrefWithPage("https://example.invalid/r.pdf", 3), "https://example.invalid/r.pdf#page=3");
  assert.equal(pdfHrefWithPage("https://example.invalid/r.pdf", null), "https://example.invalid/r.pdf");
  assert.deepEqual(organizationAliasNames(org("o1", { aliases: [{ name: "別名会", kind: "一覧表記" }, { name: "" }, null] })), ["別名会"]);
  assert.deepEqual(organizationAliasNames(org("o1")), []);
});

test("PDF：ページ番号が分かるときだけ #page=N を付ける", () => {
  assert.equal(reportPdfHref(report("o1", "令和6年分")), "https://example.invalid/r.pdf");
  assert.equal(reportPdfPage(report("o1", "令和6年分", { pdfPage: 0 })), null);
  assert.equal(reportPdfPage(report("o1", "令和6年分", { pdfPage: "2" })), null);
  assert.equal(reportPdfHref(report("o1", "令和6年分", { pdfPage: 2 })), "https://example.invalid/r.pdf#page=2");
  assert.equal(reportPdfHref(report("o1", "令和6年分", { sourceUrl: null })), null);
  assert.equal(isArchivedSourceUrl("https://web.archive.org/web/2026/https://www.pref.miyazaki.lg.jp/a.pdf"), true);
  assert.equal(isArchivedSourceUrl("https://www.pref.miyazaki.lg.jp/a.pdf"), false);
  assert.equal(isArchivedSourceUrl("not a url"), false);
  assert.match(POLITICAL_FUND_ARCHIVE_LABEL, /県の公表は終了/);
});

test("内訳：null は描かず0で補わない。0円は既定で除く", () => {
  const labels = { a: "A", b: "B", c: "C" };
  assert.deepEqual(breakdownItems({ a: 100, b: null, c: 0 }, labels).map((i) => i.key), ["a"]);
  assert.deepEqual(breakdownItems({ a: 100, b: null, c: 0 }, labels, true).map((i) => [i.key, i.value]), [["a", 100], ["c", 0]]);
  assert.deepEqual(breakdownItems(null, labels), []);
  assert.deepEqual(breakdownItems({ a: undefined }, labels), []);
});

test("6区分：#19の状態と網羅調査の対象者から導く", () => {
  const survey = emptySurvey();
  survey.politicians.inv = { status: "関連団体調査中", checkedYears: [], note: "n", checkedAt: "2026-12-04" };
  survey.politicians.end = { status: "資料公開期間終了", checkedYears: [], note: "n", checkedAt: "2026-12-04" };
  const ds = {
    organizations: [org("withR", { relatedMemberId: "a" }), org("noR", { relatedMemberId: "b" }), org("wait", { relatedMemberId: "w" })],
    reports: [report("withR", "令和6年分")],
    survey,
  };
  const cov = { surveyedAt: "2026-12-05", scope: "s", sourceRef: "r", surveyedPoliticianIds: ["found-nothing"], awaitingPublicationPoliticianIds: ["w"] };
  assert.equal(derivePoliticalFundCoverageCategory(ds, cov, "a"), "公式資料確認済み");
  assert.equal(derivePoliticalFundCoverageCategory(ds, cov, "b"), "全文抽出未完了");
  assert.equal(derivePoliticalFundCoverageCategory(ds, cov, "w"), "公式資料公開待ち");
  assert.equal(derivePoliticalFundCoverageCategory(ds, cov, "inv"), "関連団体確認中");
  assert.equal(derivePoliticalFundCoverageCategory(ds, cov, "end"), "公開資料が見つからない");
  assert.equal(derivePoliticalFundCoverageCategory(ds, cov, "found-nothing"), "公開資料が見つからない");
  assert.equal(derivePoliticalFundCoverageCategory(ds, cov, "never"), "調査未実施");
  assert.equal(derivePoliticalFundCoverageCategory(ds, null, "found-nothing"), "調査未実施");
  // 全文検索の台帳が未整備（null）なら全文抽出で区分を変えない。台帳があれば未対応の団体は「全文抽出未完了」。
  assert.equal(derivePoliticalFundCoverageCategory(ds, cov, "a", null), "公式資料確認済み");
  assert.equal(derivePoliticalFundCoverageCategory(ds, cov, "a", new Set()), "全文抽出未完了");
  assert.equal(derivePoliticalFundCoverageCategory(ds, cov, "a", new Set(["withR"])), "公式資料確認済み");
});

test("6区分の説明：「見つからない」は政治資金が無いという意味ではないと明記", () => {
  assert.equal(POLITICAL_FUND_COVERAGE_CATEGORIES.length, 6);
  for (const c of POLITICAL_FUND_COVERAGE_CATEGORIES) assert.ok(POLITICAL_FUND_COVERAGE_DESCRIPTIONS[c], c);
  assert.match(POLITICAL_FUND_COVERAGE_DESCRIPTIONS["公開資料が見つからない"], /無いという意味ではありません/);
});

// ---- 実データ ----
const organizations = readJson("src/data/politicalFundOrganizations.json");
const reports = readJson("src/data/politicalFundReports.json");
const survey = readJson("src/data/politicalFundSurveyStatus.json");
const members = readJson("src/data/members.json");
const formerMembers = readJson("src/data/formerMembers.json");
const archiveMayors = readJson("src/data/archiveMayors.json");
const archiveMemberProfiles = readJson("src/data/archiveMemberProfiles.json");
const ds = { organizations, reports, survey };
const politicianIds = new Set([...members, ...formerMembers, ...archiveMayors].map((p) => p.id));

test("実データ：全ての団体のrelatedMemberIdで政治家から団体を引ける", () => {
  for (const o of organizations.filter((x) => x.relatedMemberId)) {
    assert.ok(
      linkedOrganizationsFor(ds, o.relatedMemberId).some((l) => l.organization.id === o.id),
      `${o.id} → ${o.relatedMemberId}`,
    );
  }
});

test("実データ：調査状況ファイルの参照先が存在する", () => {
  for (const id of Object.keys(survey.politicians)) assert.ok(politicianIds.has(id), id);
  for (const l of survey.organizationLinks) {
    assert.ok(politicianIds.has(l.politicianId), l.politicianId);
    assert.ok(organizations.some((o) => o.id === l.organizationId), l.organizationId);
  }
  for (const id of Object.keys(survey.organizationFacts)) assert.ok(organizations.some((o) => o.id === id), id);
});

test("実データ：収録状況の例（ID紐付けとUNR）", () => {
  for (const id of ["m02", "m12", "m15"]) {
    // 他の作業でIDの紐付けが追加された場合は、データから導いた状態が優先される。
    if (linkedOrganizationsFor(ds, id).length === 0) assert.equal(derivePoliticalFundProfileStatus(ds, id).status, "関連団体調査中", id);
  }
  const current = archiveMayors.find((m) => m.isCurrentMayor);
  assert.ok(current);
  assert.ok(linkedOrganizationsFor(ds, current.id).length >= 1, "現職市長の資金管理団体");
  // 全ての政治家の状態が定義済みの値である
  for (const id of politicianIds) assert.ok(POLITICAL_FUND_PROFILE_STATUSES.includes(derivePoliticalFundProfileStatus(ds, id).status), id);
});

test("実データ：収録済みの報告書の年分の飛びはnullで表す（0にならない）", () => {
  for (const o of organizations) {
    const series = organizationSeries(ds, o.id, "totalIncome", yearLabel);
    const recorded = new Set(reports.filter((r) => r.organizationId === o.id).map((r) => r.fiscalYear));
    for (const p of series) if (!recorded.has(p.label)) assert.equal(p.value, null, `${o.id} ${p.label}`);
  }
});

test("ソース：紐付けに氏名文字列（relatedPersonName）を使っていない", () => {
  const coreSrc = readText("src/lib/politicalFundProfileCore.ts");
  assert.ok(!coreSrc.includes("relatedPersonName"), "politicalFundProfileCore.ts");
  const section = readText("src/components/politicalFunds/PoliticalFundProfileSection.tsx");
  assert.ok(!section.includes("relatedPersonName"), "PoliticalFundProfileSection.tsx");
  const searchGen = readText("scripts/generate-search-index.mjs");
  const block = searchGen.slice(searchGen.indexOf("// --- political fund organizations"), searchGen.indexOf("// --- election results"));
  assert.ok(block.length > 0);
  assert.ok(!block.includes("org.relatedPersonName"), "検索インデックスの政治資金は関連政治家をIDで引く");
  const detail = readText("src/pages/PoliticalFundOrganizationDetailPage.tsx");
  assert.ok(detail.includes("linkedPoliticianIdsFor"), "団体詳細はIDで関連政治家を引く");
});

test("検索インデックス：団体は詳細ページへリンクし、関連政治家はIDで引いた氏名・年分を含む", () => {
  const idx = readJson("src/data/searchIndex.json");
  const entries = Array.isArray(idx) ? idx : idx.entries;
  for (const o of organizations) {
    const e = entries.find((x) => x.id === `political-fund-${o.id}`);
    assert.ok(e, o.id);
    assert.equal(e.url, `/political-funds/${o.id}`);
    for (const pid of linkedPoliticianIdsFor(ds, o.id)) {
      const p = [...members, ...formerMembers, ...archiveMayors].find((x) => x.id === pid);
      assert.ok(e.keywords.includes(p.name), `${o.id} keywords include ${p.name}`);
    }
    for (const r of reports.filter((x) => x.organizationId === o.id)) assert.ok(e.keywords.includes(r.fiscalYear), `${o.id} ${r.fiscalYear}`);
  }
  const fm = entries.find((x) => x.type === "former-member" && x.sourceId === archiveMemberProfiles.find((p) => p.legacyFormerMemberId === "fm01")?.id);
  if (fm) assert.ok(fm.keywords.includes(formerMembers.find((m) => m.id === "fm01").nameKana), "元議員のひらがな読み");
});

test("実データ：網羅調査の対象者は実在し、全員が6区分のいずれかになる", () => {
  const cov = readJson("src/data/politicalFundSurveyCoverage.json");
  for (const id of cov.surveyedPoliticianIds) assert.ok(politicianIds.has(id), id);
  for (const id of cov.awaitingPublicationPoliticianIds) assert.ok(politicianIds.has(id), id);
  for (const id of politicianIds) {
    assert.ok(POLITICAL_FUND_COVERAGE_CATEGORIES.includes(derivePoliticalFundCoverageCategory(ds, cov, id)), id);
  }
  // 現職市長は資金管理団体の報告書を収録済み
  const current = archiveMayors.find((m) => m.isCurrentMayor);
  assert.equal(derivePoliticalFundCoverageCategory(ds, cov, current.id), "公式資料確認済み");
});

test("ソース：県のPDFは複製せず、サイト内に埋め込まない（宮崎県ホームページの利用規約）", () => {
  const src = readText("src/components/politicalFunds/PoliticalFundReportSource.tsx");
  for (const f of [
    "src/components/politicalFunds/PoliticalFundReportSource.tsx",
    "src/components/politicalFunds/PoliticalFundProfileSection.tsx",
    "src/components/politicalFunds/PoliticalFundBreakdownCharts.tsx",
    "src/pages/PoliticalFundsPage.tsx",
    "src/pages/PoliticalFundOrganizationDetailPage.tsx",
  ]) {
    assert.ok(!/<(iframe|object|embed)\b/i.test(readText(f)), `${f} にPDFの埋め込みがない`);
  }
  assert.ok(src.includes("公式PDF（宮崎県ホームページ）"), "公式PDFの表示名");
  assert.ok(src.includes("利用規約"), "サイト内で表示しない理由を説明");
  assert.ok(src.includes('target="_blank"') && src.includes("noopener noreferrer"), "新しいタブで開く");
  assert.ok(src.includes("POLITICAL_FUND_ARCHIVE_LABEL"), "保存版の表示");
  // pdfjs-dist はPDFの文字抽出スクリプト（scripts/）専用。画面のコードからは読み込まない（本体バンドルに入れない）。
  for (const f of [
    "src/components/politicalFunds/PoliticalFundReportSource.tsx",
    "src/components/politicalFunds/PoliticalFundProfileSection.tsx",
    "src/components/politicalFunds/PoliticalFundBreakdownCharts.tsx",
    "src/pages/PoliticalFundsPage.tsx",
    "src/pages/PoliticalFundOrganizationDetailPage.tsx",
  ]) {
    assert.ok(!/from\s+["']pdfjs-dist/.test(readText(f)), `${f} が pdf.js を読み込んでいない`);
  }
  assert.ok(!existsSync(join(root, "public", "political-funds")), "県のPDFを public に複製していない");
  const headers = readText("public/_headers");
  assert.ok(!/frame-src/.test(headers), "外部PDFを枠内に表示するためのCSP緩和をしていない");
});

test("ソース：文書検索のページが無い間は「報告書全文検索」へのリンクを出さない", () => {
  const profile = readText("src/lib/politicalFundProfileLight.ts");
  const enabled = /POLITICAL_FUND_DOCUMENT_SEARCH_ENABLED\s*=\s*true/.test(profile);
  const app = readText("src/App.tsx");
  if (enabled) assert.ok(app.includes('path="/documents/search"'), "文書検索のルートが必要");
  else assert.ok(/POLITICAL_FUND_DOCUMENT_SEARCH_ENABLED\s*=\s*false/.test(profile));
});

test("ソース：サイト共通メニューに政治資金がある", () => {
  assert.ok(readText("src/config/siteNavigation.ts").includes('to: "/political-funds"'));
});

// ---- プリレンダリング済みHTML（ビルド後のみ） ----
const dist = join(root, "dist");
const counts = { currentMember: 0, formerMember: 0, formerFallback: 0, mayor: 0, currentMayorPage: 0 };
// TASK-272：プロフィールページは本人分だけを切り出したデータ（ビルド時に分割）を読み込む。切り出しても判定・表示内容が全件のときと同じであること
{
  const full = (await import("../src/lib/politicalFundProfile.ts")).politicalFundDataset;
  const { politicalFundProfileIds, buildPoliticalFundProfileDataset } = await import("../src/lib/politicalFundProfileData.ts");
  const coverageData = (await import("../src/lib/politicalFundProfileLight.ts")).politicalFundSurveyCoverage;
  test("本人分のデータ：全政治家で、状態・関連団体・調査状況・報告書が全件のときと一致し、他人の報告書を含まない", () => {
    const ids = politicalFundProfileIds();
    assert.ok(ids.length > 0);
    const extra = ["m01", "fm01", "no-such-person"];
    for (const id of [...ids, ...extra]) {
      const sub = buildPoliticalFundProfileDataset(id);
      const a = derivePoliticalFundProfileStatus(full, id);
      const b = derivePoliticalFundProfileStatus(sub, id);
      assert.equal(b.status, a.status, id);
      assert.deepEqual(b.linked.map((l) => [l.organization.id, l.source, l.relation]), a.linked.map((l) => [l.organization.id, l.source, l.relation]), id);
      assert.deepEqual(b.survey ?? null, a.survey ?? null, id);
      assert.equal(core.derivePoliticalFundCoverageCategory(sub, coverageData, id, null), core.derivePoliticalFundCoverageCategory(full, coverageData, id, null), id);
      const orgIds = new Set(a.linked.map((l) => l.organization.id));
      assert.deepEqual(sub.reports.map((r) => r.id).sort(), full.reports.filter((r) => orgIds.has(r.organizationId)).map((r) => r.id).sort(), id);
      for (const o of orgIds) assert.equal(core.isOrganizationDissolved(sub, o), core.isOrganizationDissolved(full, o), id + o);
    }
  });
  test("プロフィールの政治資金セクションは収支報告書の全件を読み込まない（politicalFundProfile.ts を import しない）", () => {
    for (const f of ["src/components/politicalFunds/PoliticalFundProfileSection.tsx", "src/components/politicalFunds/PoliticalFundReportSource.tsx"]) {
      assert.ok(!/from "\.\.\/\.\.\/lib\/politicalFundProfile"/.test(readText(f)), f);
      assert.ok(!/politicalFunds"|politicalFundReports\.json/.test(readText(f)), f);
    }
  });
}


if (existsSync(join(dist, "members"))) {
  const htmlOf = (route) => {
    const file = join(dist, route.replace(/^\//, ""), "index.html");
    return existsSync(file) ? readFileSync(file, "utf8") : null;
  };
  const check = (route, key) => {
    const html = htmlOf(route);
    assert.ok(html, `プリレンダリングHTMLがありません: ${route}`);
    assert.ok(html.includes('id="political-funds"') && html.includes("政治資金収支報告書"), `政治資金セクションがありません: ${route}`);
    assert.ok(html.includes("政治団体の収支"), `本人の収入ではない旨の説明がありません: ${route}`);
    counts[key]++;
  };
  test("プリレンダリング：全ての政治家プロフィールに政治資金セクションがある", () => {
    for (const m of members) check(`/members/${m.id}`, "currentMember");
    for (const p of archiveMemberProfiles.filter((x) => !x.legacyMemberId)) check(`/members/former/${p.slug}`, "formerMember");
    for (const fm of formerMembers) check(`/members/${fm.id}`, "formerFallback");
    for (const m of archiveMayors) check(`/mayors/${m.slug}`, "mayor");
    check("/mayor", "currentMayorPage");
  });
  test("プリレンダリング：関連団体の金額が団体ごとに表示される（例：最初のID紐付け団体）", () => {
    const o = organizations.find((x) => x.relatedMemberId && members.some((m) => m.id === x.relatedMemberId));
    if (!o) return;
    const html = htmlOf(`/members/${o.relatedMemberId}`);
    assert.ok(html.includes(`/political-funds/${o.id}`), "団体詳細へのリンク");
  });
} else {
  console.log("[test-political-fund-profile] dist/ が無いため、プリレンダリングHTMLの確認は省略しました（npm run build 後に実行してください）");
}

console.log(`[test-political-fund-profile] ${passed} tests passed`, existsSync(join(dist, "members")) ? JSON.stringify(counts) : "");
