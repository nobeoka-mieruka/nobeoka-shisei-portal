/**
 * 政治資金の明細から、取引相手が法人（counterpartyKind: corporation）のものを企業別に集計する（読み取りのみ・Phase89）。
 * 件数は固定値にせず、実データから毎回集計する。私人（individual）は集計の対象外。
 *
 *   node scripts/report-company-counterparties.mjs            # 表を表示
 *   node scripts/report-company-counterparties.mjs --json     # JSONで出力
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = JSON.parse(readFileSync(join(root, "src/data/politicalFundTransactions.json"), "utf8"));
const orgs = JSON.parse(readFileSync(join(root, "src/data/politicalFundOrganizations.json"), "utf8"));
const orgList = Array.isArray(orgs) ? orgs : Object.values(orgs).find(Array.isArray);
const orgName = new Map(orgList.map((o) => [o.id, o.name]));

const kinds = {};
const companies = new Map();
for (const tx of data.transactions) {
  kinds[tx.counterpartyKind] = (kinds[tx.counterpartyKind] ?? 0) + 1;
  if (tx.counterpartyKind !== "corporation") continue;
  // 名寄せはしない：原本の正規化名ごとに数える（似た名前の統合は TASK-265 で一次資料により確認してから）
  const key = tx.counterpartyNameNormalized ?? tx.counterpartyNameOriginal ?? tx.counterpartyLabel;
  const c = companies.get(key) ?? {
    name: key,
    originalNames: new Set(),
    corporateNumbers: new Set(),
    transactions: 0,
    incomeCount: 0,
    expenditureCount: 0,
    incomeAmount: 0,
    expenditureAmount: 0,
    years: new Set(),
    organizations: new Set(),
    withPage: 0,
  };
  c.transactions += 1;
  if (tx.counterpartyNameOriginal) c.originalNames.add(tx.counterpartyNameOriginal);
  if (tx.corporateNumber) c.corporateNumbers.add(tx.corporateNumber);
  if (tx.direction === "income") {
    c.incomeCount += 1;
    c.incomeAmount += tx.amount ?? 0;
  } else {
    c.expenditureCount += 1;
    c.expenditureAmount += tx.amount ?? 0;
  }
  if (tx.fiscalYear) c.years.add(tx.fiscalYear);
  c.organizations.add(orgName.get(tx.organizationId) ?? tx.organizationId);
  if (tx.sourceUrl && tx.pageNumber) c.withPage += 1;
  companies.set(key, c);
}

const list = [...companies.values()]
  .map((c) => ({
    ...c,
    originalNames: [...c.originalNames],
    corporateNumbers: [...c.corporateNumbers],
    years: [...c.years].sort(),
    organizations: [...c.organizations],
  }))
  .sort((a, b) => b.transactions - a.transactions || a.name.localeCompare(b.name, "ja"));

const summary = {
  transactions: data.transactions.length,
  byCounterpartyKind: kinds,
  companies: list.length,
  companiesWithCorporateNumber: list.filter((c) => c.corporateNumbers.length > 0).length,
  companiesWithMultipleOriginalNames: list.filter((c) => c.originalNames.length > 1).length,
  corporationTransactions: list.reduce((a, c) => a + c.transactions, 0),
  corporationTransactionsWithSourcePage: list.reduce((a, c) => a + c.withPage, 0),
};

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ summary, companies: list }, null, 2));
} else {
  console.log(summary);
  console.log("企業名\t明細\t寄附等(収入)\t支出\t年分\t関係団体\t法人番号");
  for (const c of list) {
    console.log(
      `${c.name}\t${c.transactions}\t${c.incomeCount}件 ${c.incomeAmount.toLocaleString()}円\t${c.expenditureCount}件 ${c.expenditureAmount.toLocaleString()}円\t${c.years.join(",")}\t${c.organizations.join("・")}\t${c.corporateNumbers.join(",") || "未確認"}`,
    );
  }
}
