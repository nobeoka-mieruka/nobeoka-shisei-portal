/**
 * 企業プロフィール（/companies・/companies/:id）のデータ（TASK-265・266、Phase89〜95）。
 *
 * - 企業マスター（src/data/companies.json）は、政治資金収支報告書の原本に記載された法人を、国税庁法人番号
 *   公表サイトで照合した結果。法人番号が確認できない企業は「未確認」のまま扱う（名称だけで同一法人としない）。
 * - 取引は politicalFundTransactions.json の明細（原本で照合した確定値）だけから集計する。件数・金額は固定値にしない。
 * - 寄附（企業→政治団体）と支払（政治団体→企業）は別々に集計する。政治団体の支出を議員個人の支出として表示しない。
 * - 収録範囲外（未収録の年分・報告書、様式上の基準額未満で明細の記載がないもの）を 0 円として扱わない。
 *
 * ビルド時に Node 上で実行し、結果だけを仮想モジュール（virtual:company-profile:<id>・virtual:company-list）として
 * 埋め込む（vite.config.ts の companyProfilePlugin）。明細JSON全体をブラウザへ送らない（TASK-272 第1段階）。
 */
import companiesFile from "../data/companies.json";
import transactionsFile from "../data/politicalFundTransactions.json";
import type { PoliticalFundTransaction, PoliticalFundTransactionsFile } from "../types/politicalFundTransactions";
import { politicalFundDataset } from "./politicalFundProfile";
import { getPolitician, POLITICIAN_ROLE_LABELS } from "./politicalFundPoliticians";
import { buildResultMeta, categoryOf, isConfirmed, isDonation, pageLink, type TransactionDataset } from "./politicalFundTransactions";
import type { SeoResult } from "./seo";
import { getSeoForPath } from "./seoDetail";
import { COMPANY_VERIFICATION_LABELS, type CompanyVerificationStatus } from "./companyLabels";
export { COMPANY_VERIFICATION_LABELS };

export interface CompanyMasterEntry {
  id: string;
  /** 法人番号公表サイトの商号（未確認の場合は原本の記載から「株式会社」等の位置をそろえた名称）。 */
  officialName: string;
  /** 照合に使う、明細の counterpartyNameNormalized の値。 */
  counterpartyNames: string[];
  corporateNumber: string | null;
  corporationType: string;
  /** 法人番号公表サイトの本店所在地（都道府県・市区町村まで。番地は掲載しない）。 */
  headOfficePrefecture: string | null;
  headOfficeMunicipality: string | null;
  /** 原本の「支出を受けた者の住所」の市区町村（番地は掲載しない）。 */
  payeeMunicipalitiesInReports: string[];
  formerNames: string[];
  verificationStatus: CompanyVerificationStatus;
  verificationNote: string;
  sourceUrl: string | null;
  checkedAt: string;
}

interface CompaniesFile {
  schemaVersion: number;
  verifiedAt: string;
  companies: CompanyMasterEntry[];
}

const companies = (companiesFile as CompaniesFile).companies;
const txFile = transactionsFile as unknown as PoliticalFundTransactionsFile;

function dataset(): TransactionDataset {
  return { file: txFile, reports: politicalFundDataset.reports, organizations: politicalFundDataset.organizations, survey: politicalFundDataset.survey };
}

function organizationName(id: string): string {
  return politicalFundDataset.organizations.find((o) => o.id === id)?.name ?? "（団体名未登録）";
}

export function companyIds(): string[] {
  return companies.map((c) => c.id);
}

export function companyTransactions(company: Pick<CompanyMasterEntry, "counterpartyNames">): PoliticalFundTransaction[] {
  return txFile.transactions.filter(
    (t) => t.counterpartyKind === "corporation" && t.counterpartyNameNormalized !== null && company.counterpartyNames.includes(t.counterpartyNameNormalized),
  );
}

export interface AmountCount {
  amount: number;
  count: number;
}

export interface CompanyTransactionRow {
  id: string;
  fiscalYear: number;
  date: string | null;
  organizationId: string;
  organizationName: string;
  /** "paid"：政治団体から企業への支払、"donation"：企業から政治団体への寄附、"otherIncome"：寄附以外の収入。 */
  flow: "paid" | "donation" | "otherIncome";
  category: string;
  purpose: string | null;
  amount: number;
  nameInReport: string | null;
  sourceUrl: string;
  pageNumber: number;
  pageLink: string;
}

export interface CompanyProfileData {
  kind: "company";
  /** seoDetail の getSeoForPath(`/companies/${id}`) の結果（プリレンダリングと同じ導出）。 */
  seo: SeoResult;
  company: CompanyMasterEntry;
  paid: AmountCount;
  donations: AmountCount;
  otherIncome: AmountCount;
  byYear: { fiscalYear: number; paid: AmountCount; donations: AmountCount }[];
  byCategory: { flow: CompanyTransactionRow["flow"]; category: string; amount: number; count: number }[];
  byOrganization: {
    organizationId: string;
    organizationName: string;
    paid: AmountCount;
    donations: AmountCount;
    politicians: { id: string; name: string; roleLabel: string; href: string }[];
  }[];
  items: CompanyTransactionRow[];
  /** 原本と照合できていない、または訂正で置き換えられた明細（確定値に含めない）。 */
  excludedCount: number;
  namesInReports: string[];
  coverageDescription: string;
  targetFiscalYears: number[];
}

function add(b: AmountCount, amount: number): void {
  b.amount += amount;
  b.count += 1;
}

const zero = (): AmountCount => ({ amount: 0, count: 0 });

function flowOf(t: PoliticalFundTransaction): CompanyTransactionRow["flow"] {
  if (t.direction === "expenditure") return "paid";
  return isDonation(t) ? "donation" : "otherIncome";
}

export function buildCompanyProfile(id: string): CompanyProfileData | null {
  const company = companies.find((c) => c.id === id);
  if (!company) return null;
  const all = companyTransactions(company);
  const items = all.filter(isConfirmed).sort((a, b) => a.fiscalYear - b.fiscalYear || (a.date ?? "").localeCompare(b.date ?? "") || a.id.localeCompare(b.id));
  const excluded = all.filter((t) => !isConfirmed(t));

  const paid = zero();
  const donations = zero();
  const otherIncome = zero();
  const years = new Map<number, { paid: AmountCount; donations: AmountCount }>();
  const cats = new Map<string, { flow: CompanyTransactionRow["flow"]; category: string; amount: number; count: number }>();
  const orgs = new Map<string, { paid: AmountCount; donations: AmountCount; politicianIds: Set<string> }>();
  const rows: CompanyTransactionRow[] = [];

  for (const t of items) {
    const flow = flowOf(t);
    // 様式の区分（例：宣伝事業費）が記載されている支出は「宣伝事業費（機関紙誌の発行その他の事業費）」と表示する。
    const category = t.direction === "expenditure" && t.expenditureSubcategory ? `${t.expenditureSubcategory}（${categoryOf(t)}）` : categoryOf(t);
    if (flow === "paid") add(paid, t.amount);
    else if (flow === "donation") add(donations, t.amount);
    else add(otherIncome, t.amount);

    const y = years.get(t.fiscalYear) ?? { paid: zero(), donations: zero() };
    if (flow === "paid") add(y.paid, t.amount);
    if (flow === "donation") add(y.donations, t.amount);
    years.set(t.fiscalYear, y);

    const ck = `${flow}|${category}`;
    const c = cats.get(ck) ?? { flow, category, amount: 0, count: 0 };
    c.amount += t.amount;
    c.count += 1;
    cats.set(ck, c);

    const o = orgs.get(t.organizationId) ?? { paid: zero(), donations: zero(), politicianIds: new Set<string>() };
    if (flow === "paid") add(o.paid, t.amount);
    if (flow === "donation") add(o.donations, t.amount);
    for (const pid of t.relatedPoliticianIds) o.politicianIds.add(pid);
    orgs.set(t.organizationId, o);

    rows.push({
      id: t.id,
      fiscalYear: t.fiscalYear,
      date: t.date,
      organizationId: t.organizationId,
      organizationName: organizationName(t.organizationId),
      flow,
      category,
      purpose: t.purpose,
      amount: t.amount,
      nameInReport: t.counterpartyNameOriginal,
      sourceUrl: t.sourceUrl,
      pageNumber: t.pageNumber,
      pageLink: pageLink(t),
    });
  }

  const meta = buildResultMeta(dataset(), items, excluded);
  return {
    kind: "company",
    seo: getSeoForPath(`/companies/${id}`),
    company,
    paid,
    donations,
    otherIncome,
    byYear: [...years.entries()].sort((a, b) => a[0] - b[0]).map(([fiscalYear, v]) => ({ fiscalYear, ...v })),
    byCategory: [...cats.values()].sort((a, b) => b.amount - a.amount),
    byOrganization: [...orgs.entries()]
      .map(([organizationId, v]) => ({
        organizationId,
        organizationName: organizationName(organizationId),
        paid: v.paid,
        donations: v.donations,
        politicians: [...v.politicianIds]
          .map((pid) => getPolitician(pid))
          .filter((p): p is NonNullable<typeof p> => !!p)
          .map((p) => ({ id: p.id, name: p.name, roleLabel: POLITICIAN_ROLE_LABELS[p.role], href: p.profileHref })),
      }))
      .sort((a, b) => b.paid.amount + b.donations.amount - (a.paid.amount + a.donations.amount)),
    items: rows,
    excludedCount: excluded.length,
    namesInReports: [...new Set(all.map((t) => t.counterpartyNameOriginal).filter((n): n is string => !!n))],
    coverageDescription: meta.coverage.description,
    targetFiscalYears: txFile.targetFiscalYears,
  };
}

export interface CompanyListRow {
  id: string;
  officialName: string;
  corporateNumber: string | null;
  verificationStatus: CompanyVerificationStatus;
  headOfficeMunicipality: string | null;
  headOfficePrefecture: string | null;
  paid: AmountCount;
  donations: AmountCount;
  organizationCount: number;
  fiscalYears: number[];
  /** 検索用（TASK-266・企業検索）：原本での表記・旧商号・取引のある政治団体・関係する政治家・費目・明細の金額。 */
  namesInReports: string[];
  formerNames: string[];
  organizations: { id: string; name: string }[];
  politicians: { id: string; name: string }[];
  categories: string[];
  /** 明細ごとの年分・向き・費目・金額（検索条件を同じ明細で同時に満たすかを判定するため）。 */
  itemFacets: { fiscalYear: number; flow: CompanyTransactionRow["flow"]; category: string; amount: number }[];
}

export interface CompanyListData {
  rows: CompanyListRow[];
  coverageDescription: string;
  verifiedAt: string;
  /** 明細にある法人のうち、企業マスターに未登録の名称（登録漏れの検出用。0件が正常）。 */
  unregisteredCounterpartyNames: string[];
}

export function buildCompanyList(): CompanyListData {
  const rows = companies.map((c): CompanyListRow => {
    const p = buildCompanyProfile(c.id)!;
    return {
      id: c.id,
      officialName: c.officialName,
      corporateNumber: c.corporateNumber,
      verificationStatus: c.verificationStatus,
      headOfficeMunicipality: c.headOfficeMunicipality,
      headOfficePrefecture: c.headOfficePrefecture,
      paid: p.paid,
      donations: p.donations,
      organizationCount: p.byOrganization.length,
      fiscalYears: p.byYear.map((y) => y.fiscalYear),
      namesInReports: p.namesInReports,
      formerNames: c.formerNames,
      organizations: p.byOrganization.map((o) => ({ id: o.organizationId, name: o.organizationName })),
      politicians: [...new Map(p.byOrganization.flatMap((o) => o.politicians).map((x) => [x.id, { id: x.id, name: x.name }])).values()],
      categories: [...new Set(p.items.map((i) => i.category))],
      itemFacets: p.items.map((i) => ({ fiscalYear: i.fiscalYear, flow: i.flow, category: i.category, amount: i.amount })),
    };
  });
  const registered = new Set(companies.flatMap((c) => c.counterpartyNames));
  const unregistered = [
    ...new Set(
      txFile.transactions
        .filter((t) => t.counterpartyKind === "corporation" && t.counterpartyNameNormalized && !registered.has(t.counterpartyNameNormalized))
        .map((t) => t.counterpartyNameNormalized as string),
    ),
  ];
  return {
    rows: rows.sort((a, b) => a.officialName.localeCompare(b.officialName, "ja")),
    coverageDescription: buildResultMeta(dataset(), []).coverage.description,
    verifiedAt: (companiesFile as CompaniesFile).verifiedAt,
    unregisteredCounterpartyNames: unregistered,
  };
}
