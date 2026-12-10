/**
 * 政治資金の明細収録状況（src/lib/politicalFundCoverage.ts、TASK-235）のテスト。
 *
 * 1. 表示する件数が、実データ（politicalFundReports.json・politicalFundTransactions.json）を
 *    このテスト内で独立に数え直した値と一致すること（固定値と比べない。明細が追加されても通る）
 * 2. 年分×政治団体の表の各マスが、coverage の status と明細から導いた状態と一致すること
 * 3. 企業名検索の範囲の説明文がデータから作られていること（年分・件数がデータに追随する）
 * 4. 明細未抽出の報告書を企業名検索の対象のように表示しないこと
 * 5. 画面側が件数を固定値で書いていないこと（ソースの構造チェック）
 *
 * 使い方：node --experimental-strip-types scripts/test-political-fund-coverage.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));
const readText = (p) => readFileSync(join(root, p), "utf8");

const lib = await import("../src/lib/politicalFundCoverage.ts");

const file = readJson("src/data/politicalFundTransactions.json");
const reports = readJson("src/data/politicalFundReports.json");
const organizations = readJson("src/data/politicalFundOrganizations.json");
const input = { file, reports, organizations };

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
// 独立した数え直し（ライブラリの関数を使わない）
// ---------------------------------------------------------------------------
const confirmed = (t) => t.verificationStatus === "verified" && t.correctionStatus !== "superseded";
const covByReport = new Map(file.coverage.map((c) => [c.reportId, c]));
const itemsOf = (reportId) => file.transactions.filter((t) => t.reportId === reportId && t.correctionStatus !== "superseded");
function expectedState(report) {
  // 年度間不一致・要旨による収録は、出典の種類で区別する（明細の状態より優先）
  if (report.interYearDiscrepancy) return "inter-year-mismatch";
  if (report.sourceDocumentKind === "要旨") return "summary-totals-only";
  const status = covByReport.get(report.id)?.status;
  if (status === "processed") {
    const items = itemsOf(report.id);
    if (items.length === 0) return "no-itemized-entries";
    return items.some(confirmed) ? "verified-items" : "checking";
  }
  if (status === "no-activity") return "no-activity";
  if (status === "summary-income-only") return "summary-income-only";
  if (status === "not-processed") return "not-extracted";
  if (status === "unavailable") return "unavailable";
  return "checking";
}
const stateCount = (s) => reports.filter((r) => expectedState(r) === s).length;
const legalFold = (name) =>
  name
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/\(株\)|㈱|^株\)/g, "株式会社")
    .replace(/\(有\)|㈲|^有\)/g, "有限会社");
const distinctNames = (kind) => new Set(file.transactions.filter((t) => confirmed(t) && t.counterpartyKind === kind).map((t) => t.corporateNumber ?? legalFold(t.counterpartyNameOriginal))).size;
const toWestern = (label) => {
  const m = /^(令和|平成)(元|\d+)年/.exec(label.normalize("NFKC"));
  return m ? (m[1] === "令和" ? 2018 : 1988) + (m[2] === "元" ? 1 : Number(m[2])) : null;
};

const summary = lib.summarizeTransactionCoverage(input);

test("登録報告書数＝報告書データの件数、各状態の件数の合計と一致", () => {
  assert.equal(summary.reportCount, reports.length);
  assert.equal(
    summary.processedWithItems + summary.processedWithoutItems + summary.noActivity + summary.summaryIncomeOnly + summary.summaryTotalsOnly + summary.interYearMismatch + summary.notProcessed + summary.unavailable + summary.checking,
    reports.length,
    "状態の内訳の合計が登録報告書数と一致しない（どこにも数えられていない報告書がある）",
  );
});
test("状態ごとの件数が数え直しと一致", () => {
  assert.equal(summary.processedWithItems, stateCount("verified-items"));
  assert.equal(summary.processedWithoutItems, stateCount("no-itemized-entries"));
  assert.equal(summary.noActivity, stateCount("no-activity"));
  assert.equal(summary.summaryIncomeOnly, stateCount("summary-income-only"));
  assert.equal(summary.notProcessed, stateCount("not-extracted"));
  assert.equal(summary.unavailable, stateCount("unavailable"));
  assert.equal(summary.checking, stateCount("checking"));
  assert.equal(summary.summaryTotalsOnly, stateCount("summary-totals-only"));
  assert.equal(summary.interYearMismatch, stateCount("inter-year-mismatch"));
});
test("coverage の status 別件数とも一致（processed＝明細あり＋記載なし＋照合待ちのみ）", () => {
  // 年度間不一致・要旨による収録として区別した報告書は、coverage の status ではなく出典の種類で数えるため除く
  const overridden = new Set(reports.filter((r) => r.interYearDiscrepancy || r.sourceDocumentKind === "要旨").map((r) => r.id));
  const byStatus = (s) => file.coverage.filter((c) => c.status === s && !overridden.has(c.reportId)).length;
  assert.equal(summary.noActivity, byStatus("no-activity"));
  assert.equal(summary.summaryIncomeOnly, byStatus("summary-income-only"));
  assert.equal(summary.notProcessed, byStatus("not-processed"));
  assert.equal(summary.unavailable, byStatus("unavailable"));
  const processedChecking = reports.filter((r) => covByReport.get(r.id)?.status === "processed" && expectedState(r) === "checking").length;
  assert.equal(summary.processedWithItems + summary.processedWithoutItems + processedChecking, byStatus("processed"));
});
test("原本照合済み明細数＝照合済みかつ置換済みでない明細の数", () => {
  assert.equal(summary.verifiedItemCount, file.transactions.filter(confirmed).length);
  assert.equal(summary.unverifiedItemCount, file.transactions.filter((t) => t.verificationStatus !== "verified" && t.correctionStatus !== "superseded").length);
});
test("検索可能企業数・取引相手の政治団体数＝照合済み明細の相手先（表記ゆれは同一）", () => {
  assert.equal(summary.searchableCorporationCount, distinctNames("corporation"));
  assert.equal(summary.searchablePoliticalGroupCount, distinctNames("political_group"));
  // 個人・名称非掲載の相手先は数えない
  assert.ok(summary.searchableCorporationCount <= new Set(file.transactions.map((t) => t.counterpartyNameOriginal).filter(Boolean)).size);
});
test("PDF閲覧可能な報告書数＝https の出典URLがある報告書（リンク切れ判定を渡すと除外される）", () => {
  assert.equal(summary.pdfAvailableCount, reports.filter((r) => /^https:\/\//.test(r.sourceUrl ?? "")).length);
  const first = reports.find((r) => r.sourceUrl)?.sourceUrl;
  const withBroken = lib.summarizeTransactionCoverage({ ...input, isBrokenUrl: (u) => u === first });
  assert.equal(withBroken.pdfAvailableCount, summary.pdfAvailableCount - reports.filter((r) => r.sourceUrl === first).length);
});

// ---------------------------------------------------------------------------
// 年分×政治団体の表
// ---------------------------------------------------------------------------
const matrix = lib.buildCoverageMatrix(input);
test("表の年分＝報告書データの年分、行＝報告書のある政治団体", () => {
  const years = [...new Set(reports.map((r) => covByReport.get(r.id)?.fiscalYear ?? toWestern(r.fiscalYear)))].sort((a, b) => a - b);
  assert.deepEqual(matrix.years, years);
  assert.deepEqual(matrix.rows.map((r) => r.organizationId).sort(), [...new Set(reports.map((r) => r.organizationId))].sort());
});
test("各マスの状態・明細数が数え直しと一致し、報告書のないマスは「登録なし」", () => {
  let cellsWithReport = 0;
  for (const row of matrix.rows) {
    for (const cell of row.cells) {
      const report = reports.find((r) => r.organizationId === row.organizationId && (covByReport.get(r.id)?.fiscalYear ?? toWestern(r.fiscalYear)) === cell.year);
      if (!report) {
        assert.equal(cell.state, "no-report", `${row.organizationId} ${cell.year}`);
        assert.equal(cell.reportId, null);
        continue;
      }
      cellsWithReport++;
      assert.equal(cell.reportId, report.id);
      assert.equal(cell.state, expectedState(report), report.id);
      assert.equal(cell.verifiedItemCount, itemsOf(report.id).filter(confirmed).length, report.id);
      assert.ok(cell.description.includes(lib.coverageYearLabel(cell.year)), "説明文に年分を含む");
    }
  }
  assert.equal(cellsWithReport, reports.length, "すべての報告書が表のどこかのマスに1回だけ現れる");
});
test("年分別の集計＝その年分の報告書の状態の内訳", () => {
  for (const yt of matrix.yearTotals) {
    const inYear = reports.filter((r) => (covByReport.get(r.id)?.fiscalYear ?? toWestern(r.fiscalYear)) === yt.year);
    assert.equal(yt.reportCount, inYear.length);
    for (const [state, n] of Object.entries(yt.counts)) assert.equal(n, inYear.filter((r) => expectedState(r) === state).length, `${yt.year} ${state}`);
  }
});
test("明細未抽出のマスには「企業名検索の対象外」と書き、照合済みのように表さない", () => {
  for (const row of matrix.rows)
    for (const cell of row.cells) {
      if (cell.state === "not-extracted") {
        assert.ok(cell.description.includes(lib.NOT_EXTRACTED_SEARCH_NOTE), cell.description);
        assert.ok(!cell.description.includes("照合済"), cell.description);
      }
    }
  assert.ok(lib.COVERAGE_CELL_LABELS["not-extracted"].includes("企業名検索の対象外"));
});

// ---------------------------------------------------------------------------
// 説明文がデータに追随すること
// ---------------------------------------------------------------------------
test("検索範囲の説明文は、データ上の年分・件数から作られる", () => {
  const note = lib.companySearchScopeNote(summary);
  for (const y of summary.extractedYears) assert.ok(note.includes(lib.coverageYearLabel(y)), `照合済みの年分 ${y} が説明文にない`);
  if (summary.notProcessed > 0) {
    assert.ok(note.includes(`${summary.notProcessed}件`));
    assert.ok(note.includes(lib.NOT_EXTRACTED_SEARCH_NOTE));
    for (const y of summary.notExtractedYears) assert.ok(note.includes(lib.coverageYearLabel(y)));
  }
});
test("明細未抽出の報告書を処理済みにすると、件数・説明文・表が自動で変わる（固定値でない）", () => {
  const target = file.coverage.find((c) => c.status === "not-processed");
  if (!target) return; // すべて処理済みになった後は、この確認は不要
  const sample = file.transactions.find(confirmed);
  const mutated = {
    ...file,
    coverage: file.coverage.map((c) => (c.reportId === target.reportId ? { ...c, status: "processed", itemizedLineCount: 1 } : c)),
    transactions: [...file.transactions, { ...sample, id: "pft-test-999", reportId: target.reportId, organizationId: target.organizationId, fiscalYear: target.fiscalYear }],
  };
  const s2 = lib.summarizeTransactionCoverage({ ...input, file: mutated });
  assert.equal(s2.notProcessed, summary.notProcessed - 1);
  assert.equal(s2.processedWithItems, summary.processedWithItems + 1);
  assert.equal(s2.verifiedItemCount, summary.verifiedItemCount + 1);
  assert.ok(s2.extractedYears.includes(target.fiscalYear));
  assert.notEqual(lib.companySearchScopeNote(s2), lib.companySearchScopeNote(summary));
  const m2 = lib.buildCoverageMatrix({ ...input, file: mutated });
  const cell = m2.rows.find((r) => r.organizationId === target.organizationId).cells.find((c) => c.year === target.fiscalYear);
  assert.equal(cell.state, "verified-items");
});
test("新しい status（unavailable）は「公式資料取得不可」として数え、未知の status は確認中", () => {
  const [a, b] = file.coverage;
  const mutated = {
    ...file,
    coverage: file.coverage.map((c) => (c === a ? { ...c, status: "unavailable" } : c === b ? { ...c, status: "something-new" } : c)),
  };
  const s2 = lib.summarizeTransactionCoverage({ ...input, file: mutated });
  assert.equal(s2.unavailable, summary.unavailable + 1);
  assert.equal(s2.checking, summary.checking + 1);
  assert.ok(lib.companySearchScopeNote(s2).includes("公式資料を取得できなかった報告書"));
});

// ---------------------------------------------------------------------------
// 画面側の構造チェック
// ---------------------------------------------------------------------------
test("収録状況パネルは件数をライブラリから表示し、数字を直書きしない", () => {
  const panel = readText("src/components/politicalFunds/PoliticalFundCoveragePanel.tsx");
  assert.ok(panel.includes("summarizeTransactionCoverage("));
  assert.ok(panel.includes("buildCoverageMatrix("));
  assert.ok(panel.includes("companySearchScopeNote("));
  assert.ok(!/[>：]\s*\d{2,}\s*(件|社|団体)/.test(panel), "件数を固定値で書いている箇所がある");
  assert.ok(panel.includes("overflow-x-auto"), "表は自分の枠内で横スクロールする（ページ全体を横スクロールさせない）");
  for (const page of ["src/pages/PoliticalFundsPage.tsx", "src/pages/DataStatusPage.tsx"])
    assert.ok(readText(page).includes("PoliticalFundCoveragePanel"), `${page} に収録状況パネルがない`);
});

test("人物別の収録状況：件数（本体・要旨・不一致）と年分が報告書データの数え直しと一致", () => {
  const persons = lib.buildPersonCoverage({ reports, organizations });
  assert.ok(persons.length > 0);
  for (const p of persons) {
    const ids = new Set(p.organizations.map((o) => o.id));
    const rs = reports.filter((r) => ids.has(r.organizationId));
    assert.equal(p.summaryCount, rs.filter((r) => r.sourceDocumentKind === "要旨").length, p.personName);
    assert.equal(p.originalCount, rs.filter((r) => r.sourceDocumentKind !== "要旨").length, p.personName);
    assert.equal(p.mismatchCount, rs.filter((r) => r.interYearDiscrepancy).length, p.personName);
    assert.deepEqual(p.years, [...p.years].sort((a, b) => a - b));
    assert.ok(!/0円/.test(lib.personYearsLabel(p.years)));
  }
  // 1つの政治団体は1人にだけまとめる
  const orgIds = persons.flatMap((p) => p.organizations.map((o) => o.id));
  assert.equal(new Set(orgIds).size, orgIds.length);
  assert.equal(lib.personYearsLabel([2013, 2014, 2016]), "平成25年分〜平成28年分のうち3年分（途中に未収録の年分あり）");
});

console.log(`[test-political-fund-coverage] ${passed} tests passed (reports=${summary.reportCount}, withItems=${summary.processedWithItems}, noItems=${summary.processedWithoutItems}, noActivity=${summary.noActivity}, notProcessed=${summary.notProcessed}, unavailable=${summary.unavailable}, verifiedItems=${summary.verifiedItemCount}, corporations=${summary.searchableCorporationCount}, groups=${summary.searchablePoliticalGroupCount})`);
