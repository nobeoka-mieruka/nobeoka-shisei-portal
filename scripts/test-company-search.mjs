/**
 * 企業一覧の検索（src/lib/companySearch.ts）のテスト。
 * 表記ゆれ（全角半角・空白・（株）㈱・カタカナ／ひらがな・ヶ／ケ）、法人番号、政治団体名・政治家名、
 * 複数語の AND、年分・区分・費目・金額が「同じ明細で同時に」満たされることを確かめる。
 */
import assert from "node:assert/strict";
import { normalizeCompanyText, searchCompanies } from "../src/lib/companySearch.ts";

const base = {
  verificationStatus: "confirmed",
  headOfficeMunicipality: "延岡市",
  headOfficePrefecture: "宮崎県",
  paid: { amount: 0, count: 0 },
  donations: { amount: 0, count: 0 },
  organizationCount: 1,
  formerNames: [],
  categories: [],
};
const rows = [
  {
    ...base,
    id: "co-001",
    officialName: "株式会社五ケ瀬不動産",
    corporateNumber: "9350001006770",
    namesInReports: ["（株）五ヶ瀬不動産"],
    organizations: [{ id: "o1", name: "みうら久知後援会" }],
    politicians: [{ id: "mayor-01", name: "三浦 久知" }],
    fiscalYears: [2025],
    itemFacets: [{ fiscalYear: 2025, flow: "paid", category: "事務所費", amount: 66000 }],
  },
  {
    ...base,
    id: "co-002",
    officialName: "株式会社山本建装",
    corporateNumber: "6350003001244",
    namesInReports: ["（株）山本建装"],
    formerNames: ["合資会社山本建装"],
    organizations: [{ id: "o1", name: "みうら久知後援会" }],
    politicians: [],
    fiscalYears: [2023, 2025],
    itemFacets: [
      { fiscalYear: 2023, flow: "paid", category: "宣伝事業費", amount: 10000 },
      { fiscalYear: 2025, flow: "paid", category: "宣伝事業費", amount: 261030 },
    ],
  },
];
let n = 0;
const ids = (q) => searchCompanies(rows, q).map((r) => r.id);
const eq = (a, b, m) => {
  n += 1;
  assert.deepEqual(a, b, m);
};

eq(normalizeCompanyText("（株）五ヶ瀬 不動産"), normalizeCompanyText("株式会社五ケ瀬不動産"), "（株）・ヶ/ケ・空白を揃える");
eq(normalizeCompanyText("ＭＳ企画"), normalizeCompanyText("MS企画"), "全角英字を揃える");
eq(ids({ q: "ごかせ" }), [], "読み（ひらがな）は名称に含まれないので一致しない（推測で読みを付けない）");
eq(ids({ q: "五ヶ瀬" }), ["co-001"], "ヶ／ケの違いを吸収");
eq(ids({ q: "9350001006770" }), ["co-001"], "法人番号で検索");
eq(ids({ q: "合資会社山本建装" }), ["co-002"], "旧商号で検索");
eq(ids({ q: "みうら久知後援会" }), ["co-001", "co-002"], "政治団体名で検索");
eq(ids({ q: "三浦 久知" }), ["co-001"], "政治家名（複数語 AND）で検索");
eq(ids({ q: "みうら 山本" }), ["co-002"], "複数語は AND");
eq(ids({ fiscalYear: 2023 }), ["co-002"], "年分で絞り込み");
eq(ids({ fiscalYear: 2023, minAmount: 100000 }), [], "年分と金額は同じ明細で同時に満たす必要がある");
eq(ids({ fiscalYear: 2025, minAmount: 100000 }), ["co-002"], "同じ明細で満たせば一致");
eq(ids({ flow: "donation" }), [], "寄附の明細が無い企業は区分=寄附で一致しない");
eq(ids({ category: "事務所費" }), ["co-001"], "費目で絞り込み");
eq(ids({}), ["co-001", "co-002"], "条件なしは全件");

console.log(`[test-company-search] ${n} checks passed`);
