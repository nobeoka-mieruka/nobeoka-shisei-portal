/**
 * 企業を中心とする資金関係図（src/lib/companyGraph.ts、TASK-266）のテスト。
 * 支払（政治団体→企業）と寄附（企業→政治団体）を向きで分けること、同じ明細を二重に数えないこと、
 * 年分・費目の絞り込み、政治家とのつながり（破線）が資金の流れに混ざらないことを確かめる。
 */
import assert from "node:assert/strict";
import { companyFundGraph, filterCompanyItems } from "../src/lib/companyGraph.ts";

const row = (o) => ({
  organizationName: "A後援会",
  category: "宣伝事業費（機関紙誌の発行その他の事業費）",
  purpose: null,
  date: null,
  nameInReport: "株式会社テスト",
  sourceUrl: "https://example.test/a.pdf",
  pageNumber: 1,
  pageLink: "https://example.test/a.pdf#page=1",
  ...o,
});
const data = {
  kind: "company",
  company: { id: "co-999", officialName: "株式会社テスト" },
  items: [
    row({ id: "t1", fiscalYear: 2023, organizationId: "o1", flow: "paid", amount: 100 }),
    row({ id: "t2", fiscalYear: 2024, organizationId: "o1", flow: "paid", amount: 200 }),
    row({ id: "t3", fiscalYear: 2024, organizationId: "o2", organizationName: "B後援会", flow: "donation", amount: 50, category: "寄附（法人その他の団体）" }),
    row({ id: "t2", fiscalYear: 2024, organizationId: "o1", flow: "paid", amount: 200 }), // 同じ明細の重複
  ],
  byOrganization: [
    { organizationId: "o1", politicians: [{ id: "m01", name: "議員A", roleLabel: "現職市議", href: "/members/m01" }] },
    { organizationId: "o2", politicians: [] },
  ],
  donations: { amount: 50, count: 1 },
  targetFiscalYears: [2023, 2024],
  coverageDescription: "収録範囲",
};
let n = 0;
const ok = (c, m) => {
  n += 1;
  assert.ok(c, m);
};

const g = companyFundGraph(data);
const flows = g.edges.filter((e) => e.kind === "flow");
const paid = flows.find((e) => e.from === "org:o1" && e.to === "cp:co-999");
const don = flows.find((e) => e.from === "cp:co-999" && e.to === "org:o2");
ok(paid && paid.amount === 300 && paid.count === 2, "支払は政治団体→企業、同じ明細は1回だけ数える（100+200）");
ok(don && don.donation && don.amount === 50, "寄附は企業→政治団体の別の線");
ok(flows.length === 2, "資金の流れの線は2本");
const aff = g.edges.filter((e) => e.kind === "affiliation");
ok(aff.length === 1 && aff[0].personId === "m01" && aff[0].organizationId === "o1", "政治家とのつながりは資金の流れとは別（破線）");
ok(g.nodes.some((x) => x.id === "cp:co-999" && x.type === "counterparty"), "企業のノードがある");

const g2023 = companyFundGraph(data, { fiscalYear: 2023 });
ok(g2023.edges.filter((e) => e.kind === "flow").length === 1 && g2023.edges.find((e) => e.kind === "flow").amount === 100, "年分で絞り込める");
ok(filterCompanyItems(data.items, { category: "寄附（法人その他の団体）" }).length === 1, "費目で絞り込める");
ok(companyFundGraph(data, { fiscalYear: 2030 }).edges.length === 0, "該当なしなら線は無い");

console.log(`[test-company-graph] ${n} checks passed`);
