/**
 * 政治資金収支報告書の明細（politicalFundTransactions.json）を検索・集計する純粋関数群。
 *
 * このファイルはJSONを直接importしない（データは引数で受け取る）。
 * scripts/test-political-fund-transactions.mjs から node --experimental-strip-types で直接検証するため。
 *
 * 【方針】
 * ・確定値（confirmed）に含めるのは、ページ画像と照合済み（verified）で、訂正により置き換えられていない
 *   （superseded でない）明細だけ。未照合・置換済みの明細は件数・金額を別に数える。
 * ・明細は様式上の基準額（寄附は年間5万円超、支出は1件5万円以上など）以上だけが記載されるため、
 *   明細の合計は報告書の区分合計と一致しない。差額は「明細の記載がない部分」であり0ではない。
 * ・政治家と政治団体の結び付けはIDだけで行う（氏名の文字列一致では結び付けない）。
 * ・1つの政治団体に複数の政治家が紐付く場合、政治家別の内訳は合算しない（同じ明細を重複して数えない）。
 * ・空の結果は「取引がない」ではなく「収録資料内に該当明細なし」と表現し、収録範囲とあわせて示す。
 */
import type { PoliticalFundOrganization, PoliticalFundReport } from "../types";
import type {
  PoliticalFundCounterpartyKind,
  PoliticalFundTransaction,
  PoliticalFundTransactionsFile,
} from "../types/politicalFundTransactions";
import type { PoliticalFundSurveyData } from "./politicalFundProfileCore.ts";
import { toEraYearLabel } from "../config/site.ts";

/** 検索・集計に使うデータ一式。 */
export interface TransactionDataset {
  file: PoliticalFundTransactionsFile;
  reports: PoliticalFundReport[];
  organizations: PoliticalFundOrganization[];
  survey: PoliticalFundSurveyData;
}

export const EMPTY_RESULT_MESSAGE = "収録資料内に該当明細なし";

export const COUNTERPARTY_KIND_LABELS: Record<PoliticalFundCounterpartyKind, string> = {
  corporation: "法人",
  political_group: "政治団体",
  public_body: "公的機関",
  organization: "団体",
  individual: "個人（氏名非掲載）",
  unclassified: "名称非掲載（法人格を確認できない相手先）",
  unknown: "相手先の記載なし",
};

/** 名称を保持している（検索対象になる）相手先の区分。 */
export const NAMED_COUNTERPARTY_KINDS: readonly PoliticalFundCounterpartyKind[] = [
  "corporation",
  "political_group",
  "public_body",
  "organization",
];

/** 寄附の収入区分。 */
export const DONATION_INCOME_CATEGORIES = ["寄附（個人）", "寄附（法人その他の団体）", "寄附（政治団体）"] as const;

// ---------------------------------------------------------------------------
// 名称の正規化
// ---------------------------------------------------------------------------

/** 法人格の表記ゆれ（略記→正式名）。前株・後株どちらの位置でも同じ正式名にそろえる。 */
const LEGAL_FORM_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/[(（]株[)）]|㈱|^株[)）]/g, "株式会社"],
  [/[(（]有[)）]|㈲|^有[)）]/g, "有限会社"],
  [/[(（]同[)）]/g, "合同会社"],
  [/[(（]資[)）]/g, "合資会社"],
  [/[(（]名[)）]/g, "合名会社"],
  [/[(（]一社[)）]/g, "一般社団法人"],
  [/[(（]一財[)）]/g, "一般財団法人"],
  [/[(（]公社[)）]/g, "公益社団法人"],
  [/[(（]公財[)）]/g, "公益財団法人"],
  [/[(（]特非[)）]|ＮＰＯ法人/g, "特定非営利活動法人"],
];

/** 法人格を表す語（名称の前後どちらにあっても取り除いて照合キーを作る）。 */
const LEGAL_FORMS = [
  "株式会社",
  "有限会社",
  "合同会社",
  "合資会社",
  "合名会社",
  "一般社団法人",
  "一般財団法人",
  "公益社団法人",
  "公益財団法人",
  "特定非営利活動法人",
  "NPO法人",
  "学校法人",
  "医療法人",
  "社会福祉法人",
] as const;

/**
 * 旧商号・確認済みのOCR誤認識の別名表（別名→正規化名）。
 * 公式資料で確認できたものだけを登録する（推測で統合しない）。現時点の登録はなし。
 */
export const COUNTERPARTY_ALIASES: Readonly<Record<string, string>> = {};

export interface NormalizedCounterpartyName {
  original: string;
  /** 表示用の正規化名（略記を正式名に展開し、空白を除き、全角英数を半角にしたもの）。 */
  normalized: string;
  /** 照合キー（法人格の語を除いた名称＋法人格）。前株・後株の違いは同じキーになる。 */
  key: string;
  legalForm: string | null;
}

/** 文字列の表記ゆれ（全角/半角、空白、記号）をそろえる。検索語にも使う。 */
export function foldText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\s　]+/g, "")
    .replace(/[‐‑‒–—―ー－]/g, "ー")
    .toLowerCase();
}

export function normalizeCounterpartyName(name: string): NormalizedCounterpartyName {
  let s = name.normalize("NFKC").replace(/[\s　]+/g, "");
  for (const [re, rep] of LEGAL_FORM_PATTERNS) s = s.replace(re, rep);
  const aliased = COUNTERPARTY_ALIASES[s] ?? s;
  let core = aliased;
  let legalForm: string | null = null;
  for (const form of LEGAL_FORMS) {
    if (core.startsWith(form)) {
      legalForm = form === "NPO法人" ? "特定非営利活動法人" : form;
      core = core.slice(form.length);
      break;
    }
    if (core.endsWith(form)) {
      legalForm = form === "NPO法人" ? "特定非営利活動法人" : form;
      core = core.slice(0, -form.length);
      break;
    }
  }
  const key = `${foldText(core)}|${legalForm ?? ""}`;
  return { original: name, normalized: aliased, key, legalForm };
}

/** 明細の相手先の照合キー。名称を保持しない相手先はnull。法人番号がある場合は法人番号を優先する。 */
export function counterpartyKeyOf(tx: PoliticalFundTransaction): string | null {
  if (tx.corporateNumber) return `corp:${tx.corporateNumber}`;
  if (!tx.counterpartyNameOriginal) return null;
  return normalizeCounterpartyName(tx.counterpartyNameOriginal).key;
}

/** 照合キーから法人格を除いた名称部分（検索の部分一致用）。 */
export function counterpartyCoreOf(key: string): string {
  return key.split("|")[0];
}

/** 明細の相手先の表示名。 */
export function counterpartyDisplayName(tx: PoliticalFundTransaction): string {
  return tx.counterpartyNameNormalized ?? tx.counterpartyLabel ?? COUNTERPARTY_KIND_LABELS[tx.counterpartyKind];
}

// ---------------------------------------------------------------------------
// 基本判定
// ---------------------------------------------------------------------------

/** 確定値に含める明細か（照合済みかつ置換済みでない）。 */
export function isConfirmed(tx: PoliticalFundTransaction): boolean {
  return tx.verificationStatus === "verified" && tx.correctionStatus !== "superseded";
}

export function isDonation(tx: PoliticalFundTransaction): boolean {
  return tx.direction === "income" && (DONATION_INCOME_CATEGORIES as readonly string[]).includes(tx.incomeCategory ?? "");
}

/** 根拠PDFの該当ページへのリンク（PDFビューアの #page=N）。 */
export function pageLink(tx: Pick<PoliticalFundTransaction, "sourceUrl" | "pageNumber">): string {
  return `${tx.sourceUrl}#page=${tx.pageNumber}`;
}

export function categoryOf(tx: PoliticalFundTransaction): string {
  return (tx.direction === "income" ? tx.incomeCategory : tx.expenditureCategory) ?? "";
}

/** 政治団体にIDで紐付いた政治家ID（relatedMemberId と organizationLinks）。 */
export function politicianIdsForOrganization(ds: TransactionDataset, organizationId: string): string[] {
  const ids = new Set<string>();
  const org = ds.organizations.find((o) => o.id === organizationId);
  if (org?.relatedMemberId) ids.add(org.relatedMemberId);
  for (const link of ds.survey.organizationLinks) if (link.organizationId === organizationId) ids.add(link.politicianId);
  return [...ids];
}

/** 政治家にIDで紐付いた政治団体ID。 */
export function organizationIdsForPolitician(ds: TransactionDataset, politicianId: string): string[] {
  const ids = new Set<string>();
  for (const o of ds.organizations) if (o.relatedMemberId === politicianId) ids.add(o.id);
  for (const link of ds.survey.organizationLinks) if (link.politicianId === politicianId) ids.add(link.organizationId);
  return [...ids].sort();
}

/** 明細データに含まれる対象年（西暦、昇順）。年の選択肢はデータから作る。 */
export function availableYears(ds: TransactionDataset): number[] {
  const years = new Set<number>(ds.file.targetFiscalYears);
  for (const t of ds.file.transactions) years.add(t.fiscalYear);
  return [...years].sort((a, b) => a - b);
}

/** 「令和6年分」→2024。 */
export function reportYear(report: PoliticalFundReport): number | null {
  const m = /^(令和|平成)(元|\d+)年/.exec(report.fiscalYear.normalize("NFKC"));
  if (!m) return null;
  const n = m[2] === "元" ? 1 : Number.parseInt(m[2], 10);
  return (m[1] === "令和" ? 2018 : 1988) + n;
}

// ---------------------------------------------------------------------------
// 検索
// ---------------------------------------------------------------------------

export type YearFilter = "all" | "last3" | "last5" | number;
export type FlowFilter = "all" | "income" | "donations" | "non-donation-income" | "expenditure";
export type RoleFilter = "all" | "mayor" | "member";

export interface TransactionFilters {
  years?: YearFilter;
  role?: RoleFilter;
  politicianIds?: string[];
  organizationIds?: string[];
  counterpartyKinds?: PoliticalFundCounterpartyKind[];
  counterpartyKeys?: string[];
  flow?: FlowFilter;
  /** 下限（円、以上）。 */
  minAmount?: number | null;
  /** 上限（円、以下）。 */
  maxAmount?: number | null;
  /** 収入区分または支出費目。 */
  categories?: string[];
  /** 支出の目的・内訳区分に含まれる語（いずれか）。 */
  purposeKeywords?: string[];
  verification?: "all" | "verified" | "unverified";
  includeSuperseded?: boolean;
}

/** 年フィルタを具体的な年の集合にする。 */
export function resolveYears(ds: TransactionDataset, filter: YearFilter | undefined): number[] {
  const years = availableYears(ds);
  if (filter === undefined || filter === "all") return years;
  if (typeof filter === "number") return years.includes(filter) ? [filter] : [filter];
  const n = filter === "last3" ? 3 : 5;
  const max = years.length ? years[years.length - 1] : 0;
  return years.filter((y) => y > max - n);
}

function isMayorId(id: string): boolean {
  return id.startsWith("mayor-");
}

export function matchesFilters(ds: TransactionDataset, tx: PoliticalFundTransaction, f: TransactionFilters): boolean {
  if (f.years !== undefined && f.years !== "all" && !resolveYears(ds, f.years).includes(tx.fiscalYear)) return false;
  if (f.role && f.role !== "all") {
    const want = f.role === "mayor";
    if (!tx.relatedPoliticianIds.some((id) => isMayorId(id) === want)) return false;
  }
  if (f.politicianIds?.length && !tx.relatedPoliticianIds.some((id) => f.politicianIds?.includes(id))) return false;
  if (f.organizationIds?.length && !f.organizationIds.includes(tx.organizationId)) return false;
  if (f.counterpartyKinds?.length && !f.counterpartyKinds.includes(tx.counterpartyKind)) return false;
  if (f.counterpartyKeys?.length) {
    const key = counterpartyKeyOf(tx);
    if (!key || !f.counterpartyKeys.includes(key)) return false;
  }
  switch (f.flow ?? "all") {
    case "income":
      if (tx.direction !== "income") return false;
      break;
    case "donations":
      if (!isDonation(tx)) return false;
      break;
    case "non-donation-income":
      if (tx.direction !== "income" || isDonation(tx)) return false;
      break;
    case "expenditure":
      if (tx.direction !== "expenditure") return false;
      break;
    default:
      break;
  }
  if (f.minAmount != null && tx.amount < f.minAmount) return false;
  if (f.maxAmount != null && tx.amount > f.maxAmount) return false;
  if (f.categories?.length && !f.categories.includes(categoryOf(tx))) return false;
  if (f.purposeKeywords?.length) {
    const hay = foldText(`${tx.purpose ?? ""}${tx.expenditureSubcategory ?? ""}`);
    if (!f.purposeKeywords.some((k) => hay.includes(foldText(k)))) return false;
  }
  if (f.verification === "verified" && tx.verificationStatus !== "verified") return false;
  if (f.verification === "unverified" && tx.verificationStatus !== "unverified") return false;
  if (!f.includeSuperseded && tx.correctionStatus === "superseded") return false;
  return true;
}

/** 自由語が明細に一致するか（相手先名・目的・区分・団体名）。 */
function matchesQuery(ds: TransactionDataset, tx: PoliticalFundTransaction, query: string): boolean {
  const q = foldText(query);
  if (!q) return true;
  const org = ds.organizations.find((o) => o.id === tx.organizationId);
  const hay = foldText(
    [
      tx.counterpartyNameOriginal,
      tx.counterpartyNameNormalized,
      ...tx.counterpartyAliases,
      tx.purpose,
      tx.expenditureSubcategory,
      categoryOf(tx),
      org?.name,
    ]
      .filter(Boolean)
      .join(" "),
  );
  if (hay.includes(q)) return true;
  const key = counterpartyKeyOf(tx);
  return key ? q.includes(counterpartyCoreOf(key)) && counterpartyCoreOf(key).length >= 2 : false;
}

export interface CoverageScope {
  targetYears: number[];
  yearsCovered: number[];
  processedReportCount: number;
  noActivityReportCount: number;
  notProcessedReportCount: number;
  /** 県の「収支報告書の要旨」から寄附（収入）だけを収録した報告書の件数（支出の相手先は未収録）。 */
  summaryIncomeOnlyReportCount: number;
  organizationCount: number;
  /** 収録範囲の説明文（空の結果と一緒に表示する）。 */
  description: string;
}

export interface VerificationSummary {
  confirmedCount: number;
  unverifiedCount: number;
  unverifiedAmount: number;
  supersededCount: number;
  supersededAmount: number;
}

export interface SourceRef {
  reportId: string;
  url: string;
  pageNumber: number;
  link: string;
}

export interface ResultMeta {
  sources: SourceRef[];
  yearsCovered: number[];
  coverage: CoverageScope;
  verification: VerificationSummary;
  emptyMessage: string | null;
}

export function coverageScope(ds: TransactionDataset, organizationIds?: string[]): CoverageScope {
  const rows = ds.file.coverage.filter((c) => !organizationIds?.length || organizationIds.includes(c.organizationId));
  const processed = rows.filter((c) => c.status === "processed");
  const yearsCovered = [...new Set(rows.filter((c) => c.status !== "not-processed").map((c) => c.fiscalYear ?? 0))]
    .filter(Boolean)
    .sort((a, b) => a - b);
  const notProcessed = rows.filter((c) => c.status === "not-processed").length;
  const summaryOnly = rows.filter((c) => c.status === "summary-income-only").length;
  const orgCount = new Set(rows.map((c) => c.organizationId)).size;
  const yearsText = ds.file.targetFiscalYears.map((y) => `${toEraYearLabel(y)}分`).join("・");
  return {
    targetYears: ds.file.targetFiscalYears,
    yearsCovered,
    processedReportCount: processed.length,
    noActivityReportCount: rows.filter((c) => c.status === "no-activity").length,
    notProcessedReportCount: notProcessed,
    summaryIncomeOnlyReportCount: summaryOnly,
    organizationCount: orgCount,
    description: `収録範囲：当サイト収録の${orgCount}団体の収支報告書のうち${yearsText}（明細を確認したPDF ${processed.length}件、収支0円の報告書 ${rows.filter((c) => c.status === "no-activity").length}件${summaryOnly ? `、県の「収支報告書の要旨」から寄附だけを収録した報告書 ${summaryOnly}件（支出の相手先は未収録）` : ""}）。${notProcessed ? `それ以外の年分（未処理 ${notProcessed}件）と、` : ""}様式上の基準額未満で明細の記載がない寄附・支出は含みません。`,
  };
}

export function buildResultMeta(
  ds: TransactionDataset,
  items: PoliticalFundTransaction[],
  excluded: PoliticalFundTransaction[] = [],
  organizationIds?: string[],
): ResultMeta {
  const sources = new Map<string, SourceRef>();
  for (const t of items) {
    const link = pageLink(t);
    if (!sources.has(link)) sources.set(link, { reportId: t.reportId, url: t.sourceUrl, pageNumber: t.pageNumber, link });
  }
  const unverified = excluded.filter((t) => t.verificationStatus !== "verified" && t.correctionStatus !== "superseded");
  const superseded = excluded.filter((t) => t.correctionStatus === "superseded");
  return {
    sources: [...sources.values()],
    yearsCovered: [...new Set(items.map((t) => t.fiscalYear))].sort((a, b) => a - b),
    coverage: coverageScope(ds, organizationIds),
    verification: {
      confirmedCount: items.filter(isConfirmed).length,
      unverifiedCount: unverified.length,
      unverifiedAmount: unverified.reduce((s, t) => s + t.amount, 0),
      supersededCount: superseded.length,
      supersededAmount: superseded.reduce((s, t) => s + t.amount, 0),
    },
    emptyMessage: items.length === 0 ? EMPTY_RESULT_MESSAGE : null,
  };
}

export interface SearchResult {
  query: string;
  filters: TransactionFilters;
  /** 確定値の明細（日付順）。 */
  items: PoliticalFundTransaction[];
  /** 条件に合うが確定値から除外した明細（未照合・置換済み）。 */
  excluded: PoliticalFundTransaction[];
  confirmedTotal: number;
  meta: ResultMeta;
}

function sortTx(a: PoliticalFundTransaction, b: PoliticalFundTransaction): number {
  return (
    a.fiscalYear - b.fiscalYear ||
    (a.date ?? "9999").localeCompare(b.date ?? "9999") ||
    a.organizationId.localeCompare(b.organizationId) ||
    a.id.localeCompare(b.id)
  );
}

export function searchTransactions(ds: TransactionDataset, query: string, filters: TransactionFilters = {}): SearchResult {
  const matched = ds.file.transactions.filter(
    (t) => matchesFilters(ds, t, { ...filters, includeSuperseded: true }) && matchesQuery(ds, t, query),
  );
  const wantUnverified = filters.verification === "unverified";
  const items = matched
    .filter((t) => (wantUnverified ? t.verificationStatus === "unverified" : isConfirmed(t)))
    .filter((t) => filters.includeSuperseded || t.correctionStatus !== "superseded")
    .sort(sortTx);
  const excluded = matched.filter((t) => !items.includes(t));
  return {
    query,
    filters,
    items,
    excluded,
    confirmedTotal: items.filter(isConfirmed).reduce((s, t) => s + t.amount, 0),
    meta: buildResultMeta(ds, items, excluded, filters.organizationIds),
  };
}

// ---------------------------------------------------------------------------
// 集計
// ---------------------------------------------------------------------------

export interface AmountBucket {
  amount: number;
  count: number;
}

function addTo(map: Map<string, AmountBucket>, key: string, amount: number): void {
  const b = map.get(key) ?? { amount: 0, count: 0 };
  b.amount += amount;
  b.count += 1;
  map.set(key, b);
}

function toRecord(map: Map<string, AmountBucket>): Record<string, AmountBucket> {
  return Object.fromEntries([...map.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

export interface CounterpartyAggregate {
  key: string;
  displayName: string;
  originalNames: string[];
  kind: PoliticalFundCounterpartyKind;
  corporateNumber: string | null;
  /** 政治団体が相手先へ支払った額（確定値）。 */
  paidByGroups: AmountBucket;
  /** 相手先から受けた寄附（確定値）。 */
  donationsReceived: AmountBucket;
  /** 相手先からの寄附以外の収入（確定値）。 */
  nonDonationIncome: AmountBucket;
  byOrganization: Record<string, AmountBucket>;
  byYear: Record<string, AmountBucket>;
  byCategory: Record<string, AmountBucket>;
  /** 政治家別の内訳。1団体に複数の政治家が紐付く場合は同じ明細が複数の政治家に現れるため、合計しないこと。 */
  byPoliticianNonAdditive: Record<string, AmountBucket>;
  organizationIds: string[];
  years: number[];
  items: PoliticalFundTransaction[];
  excluded: PoliticalFundTransaction[];
  meta: ResultMeta;
}

/** 相手先の照合キーを、相手先名（部分一致）から探す。 */
export function findCounterpartyKeys(ds: TransactionDataset, name: string): string[] {
  const q = foldText(normalizeCounterpartyName(name).normalized);
  const qCore = counterpartyCoreOf(normalizeCounterpartyName(name).key);
  const keys = new Set<string>();
  for (const t of ds.file.transactions) {
    const key = counterpartyKeyOf(t);
    if (!key) continue;
    const core = counterpartyCoreOf(key);
    const norm = foldText(t.counterpartyNameNormalized ?? "");
    if (norm === q || core === qCore || (qCore.length >= 2 && core.includes(qCore)) || (core.length >= 2 && q.includes(core))) keys.add(key);
  }
  return [...keys].sort();
}

export function aggregateByCounterparty(ds: TransactionDataset, key: string, filters: TransactionFilters = {}): CounterpartyAggregate {
  const all = ds.file.transactions.filter((t) => counterpartyKeyOf(t) === key && matchesFilters(ds, t, { ...filters, includeSuperseded: true }));
  const items = all.filter(isConfirmed).sort(sortTx);
  const excluded = all.filter((t) => !isConfirmed(t));
  const paid = new Map<string, AmountBucket>();
  const byOrg = new Map<string, AmountBucket>();
  const byYear = new Map<string, AmountBucket>();
  const byCat = new Map<string, AmountBucket>();
  const byPol = new Map<string, AmountBucket>();
  for (const t of items) {
    const flow = t.direction === "expenditure" ? "paid" : isDonation(t) ? "donation" : "other";
    addTo(paid, flow, t.amount);
    addTo(byOrg, t.organizationId, t.amount);
    addTo(byYear, String(t.fiscalYear), t.amount);
    addTo(byCat, categoryOf(t), t.amount);
    for (const pid of t.relatedPoliticianIds) addTo(byPol, pid, t.amount);
  }
  const sample = all[0];
  const zero = { amount: 0, count: 0 };
  return {
    key,
    displayName: sample ? counterpartyDisplayName(sample) : counterpartyCoreOf(key),
    originalNames: [...new Set(all.map((t) => t.counterpartyNameOriginal).filter((n): n is string => !!n))],
    kind: sample?.counterpartyKind ?? "unknown",
    corporateNumber: all.find((t) => t.corporateNumber)?.corporateNumber ?? null,
    paidByGroups: paid.get("paid") ?? zero,
    donationsReceived: paid.get("donation") ?? zero,
    nonDonationIncome: paid.get("other") ?? zero,
    byOrganization: toRecord(byOrg),
    byYear: toRecord(byYear),
    byCategory: toRecord(byCat),
    byPoliticianNonAdditive: toRecord(byPol),
    organizationIds: [...byOrg.keys()].sort(),
    years: [...new Set(items.map((t) => t.fiscalYear))].sort((a, b) => a - b),
    items,
    excluded,
    meta: buildResultMeta(ds, items, excluded, filters.organizationIds),
  };
}

export interface CommonCounterparty {
  key: string;
  displayName: string;
  kind: PoliticalFundCounterpartyKind;
  organizationIds: string[];
  politicianIds: string[];
  confirmedAmount: number;
  count: number;
}

/** 2つ以上の政治団体に共通して現れる相手先（名称を保持する相手先のみ）。 */
export function commonCounterparties(
  ds: TransactionDataset,
  options: { direction?: "income" | "expenditure"; minOrganizations?: number; filters?: TransactionFilters } = {},
): CommonCounterparty[] {
  const min = options.minOrganizations ?? 2;
  const groups = new Map<string, PoliticalFundTransaction[]>();
  for (const t of ds.file.transactions) {
    if (!isConfirmed(t)) continue;
    if (options.direction && t.direction !== options.direction) continue;
    if (options.filters && !matchesFilters(ds, t, options.filters)) continue;
    const key = counterpartyKeyOf(t);
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(t);
    groups.set(key, list);
  }
  const out: CommonCounterparty[] = [];
  for (const [key, list] of groups) {
    const orgIds = [...new Set(list.map((t) => t.organizationId))].sort();
    if (orgIds.length < min) continue;
    out.push({
      key,
      displayName: counterpartyDisplayName(list[0]),
      kind: list[0].counterpartyKind,
      organizationIds: orgIds,
      politicianIds: [...new Set(list.flatMap((t) => t.relatedPoliticianIds))].sort(),
      confirmedAmount: list.reduce((s, t) => s + t.amount, 0),
      count: list.length,
    });
  }
  return out.sort((a, b) => b.organizationIds.length - a.organizationIds.length || b.confirmedAmount - a.confirmedAmount);
}

/** 名称を保持している相手先の一覧（検索候補・件数集計用）。 */
export function namedCounterparties(ds: TransactionDataset): Array<{ key: string; displayName: string; kind: PoliticalFundCounterpartyKind; aliases: string[] }> {
  const map = new Map<string, { key: string; displayName: string; kind: PoliticalFundCounterpartyKind; aliases: Set<string> }>();
  for (const t of ds.file.transactions) {
    const key = counterpartyKeyOf(t);
    if (!key) continue;
    const entry = map.get(key) ?? { key, displayName: counterpartyDisplayName(t), kind: t.counterpartyKind, aliases: new Set<string>() };
    if (t.counterpartyNameOriginal) entry.aliases.add(t.counterpartyNameOriginal);
    for (const a of t.counterpartyAliases) entry.aliases.add(a);
    map.set(key, entry);
  }
  return [...map.values()].map((e) => ({ ...e, aliases: [...e.aliases] })).sort((a, b) => a.displayName.localeCompare(b.displayName, "ja"));
}

/** 収入区分・支出費目の明細合計と、報告書の区分合計の照合（明細合計 ≤ 区分合計であること）。 */
export const INCOME_CATEGORY_TO_BREAKDOWN: Readonly<Record<string, string>> = {
  "寄附（個人）": "donationsFromIndividuals",
  "寄附（法人その他の団体）": "donationsFromOrganizations",
  "寄附（政治団体）": "donationsFromPoliticalOrganizations",
  個人の負担する党費又は会費: "membershipFees",
  政治資金パーティー: "businessIncome",
  機関紙誌の発行その他の事業による収入: "businessIncome",
  借入金: "loans",
  本部又は支部から供与された交付金: "grantsFromHeadquartersOrBranches",
  その他の収入: "other",
};

export const EXPENDITURE_CATEGORY_TO_BREAKDOWN: Readonly<Record<string, string>> = {
  人件費: "personnelExpenses",
  光熱水費: "utilityExpenses",
  "備品・消耗品費": "equipmentExpenses",
  事務所費: "officeExpenses",
  組織活動費: "organizationActivityExpenses",
  選挙関係費: "electionExpenses",
  機関紙誌の発行その他の事業費: "publicationExpenses",
  調査研究費: "researchExpenses",
  "寄附・交付金": "donationsAndGrantsPaid",
  その他の経費: "other",
};

export interface CategoryReconciliation {
  reportId: string;
  direction: "income" | "expenditure";
  category: string;
  itemizedTotal: number;
  /** 報告書の区分合計。未登録（確認中）はnull。 */
  reportCategoryTotal: number | null;
  /** 明細の記載がない部分（区分合計−明細合計）。区分合計が不明ならnull。 */
  unitemized: number | null;
  status: "ok" | "exceeds" | "category-total-unknown";
}

export function reconcileWithReports(ds: TransactionDataset): CategoryReconciliation[] {
  const sums = new Map<string, number>();
  for (const t of ds.file.transactions) {
    if (!isConfirmed(t)) continue;
    const k = `${t.reportId}\u0000${t.direction}\u0000${categoryOf(t)}`;
    sums.set(k, (sums.get(k) ?? 0) + t.amount);
  }
  const out: CategoryReconciliation[] = [];
  for (const [k, sum] of sums) {
    const [reportId, direction, category] = k.split("\u0000") as [string, "income" | "expenditure", string];
    const report = ds.reports.find((r) => r.id === reportId);
    const breakdown = (direction === "income" ? report?.incomeBreakdown : report?.expenditureBreakdown) as Record<string, number | null> | null | undefined;
    const field = direction === "income" ? INCOME_CATEGORY_TO_BREAKDOWN[category] : EXPENDITURE_CATEGORY_TO_BREAKDOWN[category];
    const total = breakdown && field ? (breakdown[field] ?? null) : null;
    out.push({
      reportId,
      direction,
      category,
      itemizedTotal: sum,
      reportCategoryTotal: total,
      unitemized: total == null ? null : total - sum,
      status: total == null ? "category-total-unknown" : sum > total ? "exceeds" : "ok",
    });
  }
  return out.sort((a, b) => a.reportId.localeCompare(b.reportId) || a.category.localeCompare(b.category));
}

export function formatYenPlain(value: number): string {
  return `${value.toLocaleString("ja-JP")}円`;
}
