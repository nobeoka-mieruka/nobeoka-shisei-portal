/**
 * 公開資料レジストリ：既存の資料データを共通スキーマ（src/types/documentRegistry.ts）へ写像する
 * アダプタ、検証（validate:data から呼ぶ）、ページ単位の検索。
 *
 * このモジュールは索引JSONを静的importしない。データは呼び出し側が渡す
 * （/documents/search ページは動的importで遅延読み込みし、validate:data・テストはファイルを読んで渡す）。
 * これにより初期表示のJavaScriptへ巨大な索引が入り込まない。
 */
import type {
  DocumentCategory,
  DocumentExtractionStatus,
  DocumentIndexScope,
  DocumentPageEntry,
  DocumentPageTextExtraction,
  DocumentRecord,
  DocumentSourceAvailability,
  DocumentVerificationStatus,
} from "../types/documentRegistry";
import type { KohoNobeokaIssue } from "../types/kohoNobeoka";
import type { KohoOcrSearchEntry } from "../types/kohoSearch";
import type {
  PoliticalFundExpenditureBreakdown,
  PoliticalFundIncomeBreakdown,
  PoliticalFundOrganization,
  PoliticalFundReport,
} from "../types";
import { POLITICAL_FUND_EXPENDITURE_LABELS, POLITICAL_FUND_INCOME_LABELS } from "./politicalFundLabels.ts";
import { expandEraYearQuery, normalizeForSearch, normalizeForSearchWithMap } from "./searchTextNormalize.ts";

// ---------------------------------------------------------------------------
// 定数
// ---------------------------------------------------------------------------

export const DOCUMENT_CATEGORY_LABEL: Record<DocumentCategory, string> = {
  "general-question-notice": "一般質問通告書",
  "council-minutes": "会議録",
  "bill-document": "議案書",
  "budget-document": "予算書",
  "settlement-document": "決算書",
  "mayor-press-conference": "市長記者会見資料",
  "mayor-manifesto": "市長公約",
  "koho-nobeoka": "広報のべおか",
  "council-newsletter": "市議会だより",
  "administrative-plan": "行政計画",
  "public-comment": "パブリックコメント",
  "political-fund-report": "政治資金収支報告書",
  "council-resolution": "決議・意見書",
  "council-schedule": "会議日程・委員会開催予定",
  "committee-report": "委員会活動報告",
};

export const DOCUMENT_CATEGORIES = Object.keys(DOCUMENT_CATEGORY_LABEL) as DocumentCategory[];

/** URLクエリ（?category=political-fund）で使う短い別名。 */
export const DOCUMENT_CATEGORY_ALIASES: Record<string, DocumentCategory> = {
  "political-fund": "political-fund-report",
  koho: "koho-nobeoka",
  "question-notice": "general-question-notice",
};

export const DOCUMENT_EXTRACTION_STATUSES: DocumentExtractionStatus[] = ["text", "ocr", "pending", "failed"];
export const DOCUMENT_VERIFICATION_STATUSES: DocumentVerificationStatus[] = ["unverified", "spot-checked", "verified"];
export const DOCUMENT_INDEX_SCOPES: DocumentIndexScope[] = ["page-text", "keyword-snippets", "structured-items", "metadata-only"];
export const DOCUMENT_SOURCE_AVAILABILITIES: DocumentSourceAvailability[] = ["available", "removed", "unknown"];

/** 原資料として登録を認めるホスト（公式一次資料のみ）。 */
export const DOCUMENT_ALLOWED_SOURCE_HOSTS = [
  "www.city.nobeoka.miyazaki.jp",
  "www.pref.miyazaki.lg.jp",
  "www.soumu.go.jp",
];

/** 検索結果のページ（/documents/search）のパス。他ページからのリンクは documentSearchUrl() で作る。 */
export const DOCUMENT_SEARCH_PATH = "/documents/search";

// ---------------------------------------------------------------------------
// 小物
// ---------------------------------------------------------------------------

/** 原資料PDFの該当ページへのURL（PDFビューアのページ指定 #page=N）。ページ不明なら原資料URLそのまま。 */
export function buildPdfPageUrl(sourceUrl: string, page: number | null | undefined): string {
  const base = sourceUrl.split("#")[0];
  if (page == null || !Number.isInteger(page) || page < 1) return base;
  return `${base}#page=${page}`;
}

/** /documents/search へのリンクURL。政治資金ページの「報告書全文検索」ボタン等から使う。 */
export function documentSearchUrl(params: {
  q?: string;
  category?: DocumentCategory | "political-fund";
  org?: string;
  person?: string;
  year?: number;
}): string {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.category) sp.set("category", params.category === "political-fund-report" ? "political-fund" : params.category);
  if (params.org) sp.set("org", params.org);
  if (params.person) sp.set("person", params.person);
  if (params.year != null) sp.set("year", String(params.year));
  const qs = sp.toString();
  return qs ? `${DOCUMENT_SEARCH_PATH}?${qs}` : DOCUMENT_SEARCH_PATH;
}

export function resolveDocumentCategory(value: string | null | undefined): DocumentCategory | undefined {
  if (!value) return undefined;
  if ((DOCUMENT_CATEGORIES as string[]).includes(value)) return value as DocumentCategory;
  return DOCUMENT_CATEGORY_ALIASES[value];
}

/** 「令和6年分」「平成30年」等の元号年表記から西暦年を返す（変換できなければnull）。 */
export function eraYearToWestern(label: string | null | undefined): number | null {
  if (!label) return null;
  const m = label.match(/(令和|平成)(元|\d{1,2})年/);
  if (!m) return null;
  const n = m[2] === "元" ? 1 : Number(m[2]);
  return (m[1] === "令和" ? 2018 : 1988) + n;
}

function stripFileSizeSuffix(title: string): string {
  return title.replace(/\s*\[PDFファイル／[^\]]*\]\s*$/, "").trim();
}

// ---------------------------------------------------------------------------
// アダプタ：既存データ → 共通スキーマ
// ---------------------------------------------------------------------------

/** councilWatchedDocuments.json の1件（このモジュールで使う項目のみ）。 */
export interface WatchedDocumentInput {
  id: string;
  category: string;
  title: string;
  sourceUrl: string;
  sourcePageUrl?: string | null;
  fileHash?: string | null;
  ocrStatus?: string;
  status: string;
  fetchedAt?: string | null;
  memberId?: string | null;
  speakerIdentificationStatus?: string;
}

const WATCHED_CATEGORY_MAP: Record<string, DocumentCategory> = {
  "question-notice": "general-question-notice",
  "statement-resolution": "council-resolution",
  "session-schedule": "council-schedule",
  "committee-activity-report": "committee-report",
};

const WATCHED_AVAILABILITY: Record<string, DocumentSourceAvailability> = {
  published: "available",
  "removed-confirmed": "removed",
};

export function documentsFromWatchedDocuments(items: WatchedDocumentInput[]): DocumentRecord[] {
  const out: DocumentRecord[] = [];
  for (const w of items) {
    const category = WATCHED_CATEGORY_MAP[w.category];
    if (!category || !/\.pdf$/i.test(w.sourceUrl ?? "")) continue;
    out.push({
      documentId: `cwd-${w.id}`,
      title: stripFileSizeSuffix(w.title),
      category,
      fiscalYear: null,
      calendarYear: null,
      publishedAt: null,
      sourceUrl: w.sourceUrl,
      sourcePageUrl: w.sourcePageUrl ?? null,
      fetchedAt: w.fetchedAt ?? null,
      pageCount: null,
      contentHash: w.fileHash ?? null,
      // 監視処理でPDF内蔵テキストを抽出済みの資料は "text"。ただし本文は索引していない（metadata-only）。
      extractionStatus: w.ocrStatus === "text-extracted" ? "text" : "pending",
      verificationStatus: "unverified",
      indexScope: "metadata-only",
      sourceAvailability: WATCHED_AVAILABILITY[w.status] ?? "unknown",
      organizationId: null,
      personIds: w.memberId && w.speakerIdentificationStatus === "confirmed" ? [w.memberId] : [],
      derivedFrom: "councilWatchedDocuments.json",
    });
  }
  return out;
}

export function kohoDocumentId(issueId: string): string {
  return `koho-${issueId.replace(/^koho-/, "")}`;
}

export function documentsFromKohoIssues(
  issues: KohoNobeokaIssue[],
  ocrEntries: KohoOcrSearchEntry[],
): DocumentRecord[] {
  const spotChecked = new Set(ocrEntries.filter((e) => e.verificationStatus === "verified").map((e) => e.issueId));
  const hasEntries = new Set(ocrEntries.map((e) => e.issueId));
  return issues.map((issue) => {
    let extractionStatus: DocumentExtractionStatus = "pending";
    if (issue.sourceStatus?.code === "SOURCE_DAMAGED") extractionStatus = "failed";
    else if (issue.ocrCompleted) extractionStatus = issue.ocrMethod === "pdfjs-text" ? "text" : "ocr";
    const sourceAvailability: DocumentSourceAvailability =
      issue.httpStatus === 404 ? "removed" : issue.httpStatus === 200 ? "available" : "unknown";
    return {
      documentId: kohoDocumentId(issue.id),
      title: issue.title,
      category: "koho-nobeoka",
      fiscalYear: null,
      calendarYear: null,
      publishedAt: issue.issueYearMonth,
      sourceUrl: issue.pdfUrl,
      sourcePageUrl: "https://www.city.nobeoka.miyazaki.jp/site/koho/1714.html",
      fetchedAt: null,
      // ocrCompleted は全ページ処理済みを意味するため、その処理ページ数をページ数として扱う。
      pageCount: issue.ocrCompleted && issue.ocrPageCount ? issue.ocrPageCount : null,
      contentHash: null,
      extractionStatus,
      verificationStatus: spotChecked.has(issue.id) ? "spot-checked" : "unverified",
      indexScope: hasEntries.has(issue.id) ? "keyword-snippets" : "metadata-only",
      sourceAvailability,
      organizationId: null,
      personIds: [],
      derivedFrom: "kohoNobeokaIssues.json",
    } satisfies DocumentRecord;
  });
}

/** 広報のべおかOCR索引（キーワード抜粋）を、ページ単位の検索エントリへ写像する。 */
export function entriesFromKohoOcrIndex(
  ocrEntries: KohoOcrSearchEntry[],
  issues: KohoNobeokaIssue[],
): DocumentPageEntry[] {
  const methodByIssue = new Map(issues.map((i) => [i.id, i.ocrMethod]));
  const seen = new Set<string>();
  const out: DocumentPageEntry[] = [];
  for (const e of ocrEntries) {
    const documentId = kohoDocumentId(e.issueId);
    const key = `${documentId}|${e.page}|${e.context}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      documentId,
      page: e.page,
      kind: "keyword-snippet",
      text: e.context,
      extractionMethod: methodByIssue.get(e.issueId) === "pdfjs-text" ? "text" : "ocr",
      verificationStatus: e.verificationStatus === "verified" ? "verified" : "unverified",
    });
  }
  return out;
}

/** 政治資金収支報告書のdocumentIdは、報告書id（pfr-…）をそのまま使う。 */
export function politicalFundDocumentId(reportId: string): string {
  return reportId;
}

/** 政治資金収支報告書（構造化データ）→ 資料目録。PDF本文は索引しない。 */
export function documentsFromPoliticalFundReports(
  reports: PoliticalFundReport[],
  organizations: PoliticalFundOrganization[],
): DocumentRecord[] {
  const orgById = new Map(organizations.map((o) => [o.id, o]));
  const out: DocumentRecord[] = [];
  for (const r of reports) {
    if (!r.sourceUrl) continue;
    const org = orgById.get(r.organizationId);
    const hasStructured =
      r.totalIncome != null || r.totalExpenditure != null || r.incomeBreakdown != null || r.expenditureBreakdown != null;
    out.push({
      documentId: politicalFundDocumentId(r.id),
      title: r.sourceTitle ?? `${org?.name ?? r.organizationId} 政治資金収支報告書（${r.fiscalYear}）`,
      category: "political-fund-report",
      fiscalYear: null,
      calendarYear: eraYearToWestern(r.fiscalYear),
      publishedAt: r.publishedDate,
      sourceUrl: r.sourceUrl,
      sourcePageUrl: null,
      fetchedAt: null,
      pageCount: null,
      contentHash: null,
      // 個人情報を含むためPDF本文の抽出・索引は行わない（金額は人手で原資料と照合した構造化データのみ）。
      extractionStatus: "pending",
      verificationStatus: r.reportStatus === "確認済み" ? "verified" : "unverified",
      indexScope: hasStructured ? "structured-items" : "metadata-only",
      sourceAvailability: "unknown",
      organizationId: r.organizationId,
      personIds: org?.relatedMemberId ? [org.relatedMemberId] : [],
      derivedFrom: "politicalFundReports.json",
    });
  }
  return out;
}

/**
 * 政治資金収支報告書の構造化データ → 検索エントリ。
 * 索引に含めるのは、団体名・代表者・関連人物・対象年・資料種別と、構造化データにある費目名・金額のみ。
 * 寄附者の氏名・住所、会計責任者名、PDF本文は含めない。
 * 構造化データには費目の掲載ページが記録されていないため、page は null（原資料PDFの先頭へリンク）。
 */
export function entriesFromPoliticalFundReports(
  reports: PoliticalFundReport[],
  organizations: PoliticalFundOrganization[],
): DocumentPageEntry[] {
  const orgById = new Map(organizations.map((o) => [o.id, o]));
  const out: DocumentPageEntry[] = [];
  for (const r of reports) {
    if (!r.sourceUrl) continue;
    const org = orgById.get(r.organizationId);
    const documentId = politicalFundDocumentId(r.id);
    const verificationStatus: DocumentVerificationStatus = r.reportStatus === "確認済み" ? "verified" : "unverified";
    const amountStatus = r.reportStatus === "確認済み" ? "confirmed" : "unconfirmed";
    const headerParts = [
      org?.name,
      org?.organizationType,
      org?.representativeName ? `代表者 ${org.representativeName}` : null,
      org?.relatedPersonName ? `関連人物 ${org.relatedPersonName}` : null,
      `${r.fiscalYear} 政治資金収支報告書`,
    ].filter(Boolean);
    out.push({
      documentId,
      page: null,
      kind: "structured-item",
      text: headerParts.join(" "),
      extractionMethod: "structured",
      verificationStatus,
      itemLabel: "団体・対象年",
    });
    const totals: [string, number | null][] = [
      ["前年繰越額", r.carriedOverFromPreviousYear],
      ["本年収入額", r.totalIncome],
      ["本年支出額", r.totalExpenditure],
      ["翌年繰越額", r.carriedOverToNextYear],
    ];
    // 内訳の記載ページ（W6 が原本で確認して登録した breakdownSourcePages）。登録が無ければ null（推測しない）。
    const incomePage = r.breakdownSourcePages?.income?.[0] ?? null;
    const expenditurePage = r.breakdownSourcePages?.expenditure?.[0] ?? null;
    const pushItem = (label: string, amount: number | null, page: number | null = null) => {
      if (amount == null) return;
      out.push({
        documentId,
        page,
        kind: "structured-item",
        text: label,
        extractionMethod: "structured",
        verificationStatus,
        itemLabel: label,
        amountYen: amount,
        amountStatus,
      });
    };
    for (const [label, amount] of totals) pushItem(label, amount);
    if (r.incomeBreakdown) {
      for (const [key, label] of Object.entries(POLITICAL_FUND_INCOME_LABELS)) {
        pushItem(label, r.incomeBreakdown[key as keyof PoliticalFundIncomeBreakdown], incomePage);
      }
    }
    if (r.expenditureBreakdown) {
      for (const [key, label] of Object.entries(POLITICAL_FUND_EXPENDITURE_LABELS)) {
        pushItem(label, r.expenditureBreakdown[key as keyof PoliticalFundExpenditureBreakdown], expenditurePage);
      }
    }
  }
  return out;
}

/** ページ本文の抽出結果（documentPageTexts.json）を、目録へ反映し検索エントリへ写像する。 */
export function applyPageTextExtractions(
  documents: DocumentRecord[],
  extractions: DocumentPageTextExtraction[],
): { documents: DocumentRecord[]; entries: DocumentPageEntry[] } {
  const byId = new Map(extractions.map((x) => [x.documentId, x]));
  const merged = documents.map((d) => {
    const x = byId.get(d.documentId);
    // 政治資金は個人情報保護のため本文を索引しない（validateで別途エラーにする）。
    if (!x || d.category === "political-fund-report") return d;
    return {
      ...d,
      fetchedAt: x.fetchedAt,
      contentHash: x.contentHash,
      pageCount: x.pageCount,
      extractionStatus: x.method,
      verificationStatus: x.verificationStatus,
      indexScope: "page-text" as const,
    };
  });
  const allowed = new Set(merged.filter((d) => d.indexScope === "page-text").map((d) => d.documentId));
  const entries: DocumentPageEntry[] = [];
  for (const x of extractions) {
    if (!allowed.has(x.documentId)) continue;
    for (const p of x.pages) {
      if (!p.text.trim()) continue;
      entries.push({
        documentId: x.documentId,
        page: p.page,
        kind: "page-text",
        text: p.text,
        extractionMethod: x.method,
        verificationStatus: x.verificationStatus,
      });
    }
  }
  return { documents: merged, entries };
}

export interface DocumentRegistrySources {
  watchedDocuments: WatchedDocumentInput[];
  kohoIssues: KohoNobeokaIssue[];
  kohoOcrEntries: KohoOcrSearchEntry[];
  politicalFundReports: PoliticalFundReport[];
  politicalFundOrganizations: PoliticalFundOrganization[];
  pageTextExtractions: DocumentPageTextExtraction[];
}

export interface DocumentRegistry {
  documents: DocumentRecord[];
  entries: DocumentPageEntry[];
}

/** 各アダプタを合成してレジストリ全体を作る。 */
export function buildDocumentRegistry(src: DocumentRegistrySources): DocumentRegistry {
  const base = [
    ...documentsFromWatchedDocuments(src.watchedDocuments),
    ...documentsFromKohoIssues(src.kohoIssues, src.kohoOcrEntries),
    ...documentsFromPoliticalFundReports(src.politicalFundReports, src.politicalFundOrganizations),
  ];
  const { documents, entries: pageEntries } = applyPageTextExtractions(base, src.pageTextExtractions);
  return {
    documents,
    entries: [
      ...pageEntries,
      ...entriesFromKohoOcrIndex(src.kohoOcrEntries, src.kohoIssues),
      ...entriesFromPoliticalFundReports(src.politicalFundReports, src.politicalFundOrganizations),
    ],
  };
}

// ---------------------------------------------------------------------------
// 検証
// ---------------------------------------------------------------------------

export interface DocumentRegistryIssue {
  level: "error" | "warning";
  tag: string;
  message: string;
}

const DOCUMENT_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const PUBLISHED_AT_PATTERN = /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/;
const ISO_DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

function isValidYear(y: unknown): boolean {
  return y === null || (typeof y === "number" && Number.isInteger(y) && y >= 1950 && y <= 2100);
}

const WAYBACK_PATTERN = /^https:\/\/web\.archive\.org\/web\/\d{4,14}(?:[a-z]{2}_)?\/(https?:\/\/.+)$/;

/** インターネットアーカイブ（Wayback Machine）の保存版URLなら、保存元の原本URLを返す。 */
export function archivedOriginalUrl(url: string): string | null {
  const m = url.match(WAYBACK_PATTERN);
  return m ? m[1] : null;
}

/**
 * 公式一次資料のURLか。公式サイトで掲載終了した資料のインターネットアーカイブ保存版は、
 * 保存元が公式ホストである場合に限り認める。
 */
export function isAllowedSourceUrl(url: string): boolean {
  const original = archivedOriginalUrl(url);
  try {
    const u = new URL(original ?? url);
    return (original ? true : u.protocol === "https:") && DOCUMENT_ALLOWED_SOURCE_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}

/** 目録と検索エントリを検証する。 */
export function validateDocumentRegistry(registry: DocumentRegistry): DocumentRegistryIssue[] {
  const issues: DocumentRegistryIssue[] = [];
  const error = (tag: string, message: string) => issues.push({ level: "error", tag, message });
  const docById = new Map<string, DocumentRecord>();

  for (const d of registry.documents) {
    const tag = `document ${d.documentId ?? "(id不明)"}`;
    if (typeof d.documentId !== "string" || !DOCUMENT_ID_PATTERN.test(d.documentId)) {
      error(tag, `documentIdの形式が不正です: ${d.documentId}`);
    } else if (docById.has(d.documentId)) {
      error(tag, "documentIdが重複しています");
    } else {
      docById.set(d.documentId, d);
    }
    if (typeof d.title !== "string" || !d.title.trim()) error(tag, "titleが空です");
    if (!DOCUMENT_CATEGORIES.includes(d.category)) error(tag, `未定義のcategoryです: ${d.category}`);
    if (!isValidYear(d.fiscalYear)) error(tag, `fiscalYearが不正です: ${d.fiscalYear}`);
    if (!isValidYear(d.calendarYear)) error(tag, `calendarYearが不正です: ${d.calendarYear}`);
    if (d.publishedAt !== null && !(typeof d.publishedAt === "string" && PUBLISHED_AT_PATTERN.test(d.publishedAt))) {
      error(tag, `publishedAtの形式が不正です: ${d.publishedAt}`);
    }
    if (typeof d.sourceUrl !== "string" || !isAllowedSourceUrl(d.sourceUrl)) {
      error(tag, `sourceUrlが公式一次資料のhttpsのURLではありません: ${d.sourceUrl}`);
    }
    if (d.sourcePageUrl !== null && !isAllowedSourceUrl(d.sourcePageUrl)) {
      error(tag, `sourcePageUrlが公式一次資料のhttpsのURLではありません: ${d.sourcePageUrl}`);
    }
    if (d.fetchedAt !== null && !(typeof d.fetchedAt === "string" && ISO_DATETIME_PATTERN.test(d.fetchedAt))) {
      error(tag, `fetchedAtの形式が不正です: ${d.fetchedAt}`);
    }
    if (d.pageCount !== null && !(Number.isInteger(d.pageCount) && d.pageCount >= 1)) {
      error(tag, `pageCountが不正です: ${d.pageCount}`);
    }
    if (d.contentHash !== null && !(typeof d.contentHash === "string" && SHA256_PATTERN.test(d.contentHash))) {
      error(tag, `contentHashがSHA-256（16進小文字64桁）ではありません: ${d.contentHash}`);
    }
    if (!DOCUMENT_EXTRACTION_STATUSES.includes(d.extractionStatus)) error(tag, `未定義のextractionStatusです: ${d.extractionStatus}`);
    if (!DOCUMENT_VERIFICATION_STATUSES.includes(d.verificationStatus)) {
      error(tag, `未定義のverificationStatusです: ${d.verificationStatus}`);
    }
    if (!DOCUMENT_INDEX_SCOPES.includes(d.indexScope)) error(tag, `未定義のindexScopeです: ${d.indexScope}`);
    if (!DOCUMENT_SOURCE_AVAILABILITIES.includes(d.sourceAvailability)) {
      error(tag, `未定義のsourceAvailabilityです: ${d.sourceAvailability}`);
    }
    if (d.indexScope === "page-text" && (d.extractionStatus === "pending" || d.extractionStatus === "failed")) {
      error(tag, `本文を索引しているのにextractionStatusが${d.extractionStatus}です`);
    }
    if (d.category === "political-fund-report" && (d.indexScope === "page-text" || d.indexScope === "keyword-snippets")) {
      error(tag, "政治資金収支報告書は個人情報を含むため、PDF本文を索引できません（structured-items／metadata-onlyのみ）");
    }
    if (!Array.isArray(d.personIds) || d.personIds.some((p) => typeof p !== "string" || !p)) {
      error(tag, "personIdsが文字列の配列ではありません");
    }
  }

  const entryKeys = new Set<string>();
  for (const e of registry.entries) {
    const tag = `entry ${e.documentId} p${e.page ?? "-"}`;
    const doc = docById.get(e.documentId);
    if (!doc) {
      error(tag, "documentIdが目録に存在しません");
      continue;
    }
    if (e.page !== null && !(Number.isInteger(e.page) && e.page >= 1)) error(tag, `pageが不正です: ${e.page}`);
    if (e.page !== null && doc.pageCount !== null && e.page > doc.pageCount) {
      error(tag, `pageがページ数（${doc.pageCount}）を超えています: ${e.page}`);
    }
    if (typeof e.text !== "string" || !e.text.trim()) error(tag, "textが空です");
    if (!DOCUMENT_VERIFICATION_STATUSES.includes(e.verificationStatus)) {
      error(tag, `未定義のverificationStatusです: ${e.verificationStatus}`);
    }
    if (e.kind === "page-text") {
      if (doc.indexScope !== "page-text") error(tag, "本文を索引しない資料にページ本文が登録されています");
      if (e.extractionMethod !== doc.extractionStatus) {
        error(tag, `抽出方法（${e.extractionMethod}）が資料のextractionStatus（${doc.extractionStatus}）と一致しません`);
      }
      const key = `${e.documentId}|${e.page}`;
      if (entryKeys.has(key)) error(tag, "同じページの本文が重複しています");
      entryKeys.add(key);
    }
    if (doc.category === "political-fund-report" && e.kind !== "structured-item") {
      error(tag, "政治資金収支報告書には構造化データ以外の検索エントリを登録できません");
    }
    if (e.kind === "structured-item" && e.extractionMethod !== "structured") {
      error(tag, "構造化データのエントリはextractionMethod=structuredである必要があります");
    }
    if (e.amountStatus === "confirmed" && e.extractionMethod === "ocr") {
      error(tag, "OCRで読み取った金額をconfirmedにはできません");
    }
    if (e.amountStatus === "confirmed" && e.verificationStatus !== "verified") {
      error(tag, "照合済みでない構造化データの金額をconfirmedにはできません");
    }
    if (e.amountYen != null && !(Number.isInteger(e.amountYen) && e.amountYen >= 0)) {
      error(tag, `amountYenが不正です: ${e.amountYen}`);
    }
  }
  return issues;
}

/** documentPageTexts.json（抽出結果）そのものの検証。 */
export function validatePageTextExtractions(
  extractions: DocumentPageTextExtraction[],
  documents: DocumentRecord[],
): DocumentRegistryIssue[] {
  const issues: DocumentRegistryIssue[] = [];
  const error = (tag: string, message: string) => issues.push({ level: "error", tag, message });
  const docById = new Map(documents.map((d) => [d.documentId, d]));
  const seen = new Set<string>();
  for (const x of extractions) {
    const tag = `documentPageTexts ${x.documentId}`;
    if (seen.has(x.documentId)) error(tag, "documentIdが重複しています");
    seen.add(x.documentId);
    const doc = docById.get(x.documentId);
    if (!doc) {
      error(tag, "documentIdがレジストリの目録に存在しません");
      continue;
    }
    if (doc.category === "political-fund-report") {
      error(tag, "政治資金収支報告書の本文は個人情報保護のため登録できません");
    }
    if (x.sourceUrl.split("#")[0] !== doc.sourceUrl.split("#")[0]) error(tag, "sourceUrlが目録と一致しません");
    if (!ISO_DATETIME_PATTERN.test(x.fetchedAt)) error(tag, `fetchedAtの形式が不正です: ${x.fetchedAt}`);
    if (!SHA256_PATTERN.test(x.contentHash)) error(tag, "contentHashがSHA-256ではありません");
    if (!(Number.isInteger(x.pageCount) && x.pageCount >= 1)) error(tag, `pageCountが不正です: ${x.pageCount}`);
    if (x.method !== "text" && x.method !== "ocr") error(tag, `未定義のmethodです: ${x.method}`);
    if (!DOCUMENT_VERIFICATION_STATUSES.includes(x.verificationStatus)) error(tag, "未定義のverificationStatusです");
    const pages = new Set<number>();
    for (const p of x.pages) {
      if (!(Number.isInteger(p.page) && p.page >= 1 && p.page <= x.pageCount)) error(tag, `pageが範囲外です: ${p.page}`);
      if (pages.has(p.page)) error(tag, `pageが重複しています: ${p.page}`);
      pages.add(p.page);
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------
// 検索
// ---------------------------------------------------------------------------

export interface DocumentSearchPerson {
  id: string;
  name: string;
  nameKana?: string | null;
}

export interface DocumentSearchFilters {
  category?: DocumentCategory;
  organizationId?: string;
  personId?: string;
  /** 西暦年。対象年度（fiscalYear）・対象年（calendarYear）が一致すれば対象。どちらも無い資料は公表年で判定する。 */
  year?: number;
}

export interface DocumentSearchHit {
  document: DocumentRecord;
  entry: DocumentPageEntry;
  /** 検索語に一致した箇所の前後（ハイライト表示用）。人物id・絞り込みのみで一致した場合はnull。 */
  highlight: { before: string; match: string; after: string } | null;
  /** 人物名から人物idを解決して一致した場合の人物id。 */
  matchedPersonIds: string[];
  /** 原資料へのリンク（ページが分かれば #page=N 付き）。 */
  pageUrl: string;
}

const SNIPPET_RADIUS = 40;

function compactName(s: string): string {
  return normalizeForSearch(s).replace(/[\s　]+/g, "");
}

/** 検索語を人物idへ解決する（氏名・読みの空白を除いた完全一致または部分一致。2文字未満は解決しない）。 */
export function resolvePersonIds(query: string, people: DocumentSearchPerson[]): string[] {
  const q = compactName(query);
  if (q.length < 2) return [];
  return people
    .filter((p) => {
      const name = compactName(p.name);
      const kana = p.nameKana ? compactName(p.nameKana) : "";
      return name === q || kana === q || name.includes(q) || (kana !== "" && kana.includes(q));
    })
    .map((p) => p.id);
}

/** 年での絞り込みに使う年。対象年度・対象年があればそれを優先し、無い資料だけ公表年を使う。 */
function documentYears(d: DocumentRecord): number[] {
  const ys: number[] = [];
  if (d.fiscalYear != null) ys.push(d.fiscalYear);
  if (d.calendarYear != null) ys.push(d.calendarYear);
  if (ys.length === 0 && d.publishedAt) ys.push(Number(d.publishedAt.slice(0, 4)));
  return ys;
}

function findHighlight(text: string, variants: string[]): DocumentSearchHit["highlight"] {
  const { normalized, originIndex } = normalizeForSearchWithMap(text);
  for (const v of variants) {
    if (!v) continue;
    const at = normalized.indexOf(v);
    if (at < 0) continue;
    const start = originIndex[at];
    // 終わりは「一致した最後の文字」の直後。正規化で取り除いた空白をハイライトに含めない。
    const lastOrigin = originIndex[at + v.length - 1];
    const end = lastOrigin + ((text.codePointAt(lastOrigin) ?? 0) > 0xffff ? 2 : 1);
    const from = Math.max(0, start - SNIPPET_RADIUS);
    const to = Math.min(text.length, end + SNIPPET_RADIUS);
    return {
      before: (from > 0 ? "…" : "") + text.slice(from, start),
      match: text.slice(start, end),
      after: text.slice(end, to) + (to < text.length ? "…" : ""),
    };
  }
  return null;
}

/**
 * レジストリのページ単位エントリを検索する。
 * ・検索語は本文テキストと資料題名に対して部分一致（異体字・全角半角・元号/西暦を吸収）
 * ・検索語が人物名に一致した場合は人物idへ解決し、その人物に関連づいた資料も対象にする
 * ・検索語が空でも、団体・人物の絞り込みがあればその資料のエントリを返す
 */
export function searchDocumentRegistry(
  registry: DocumentRegistry,
  query: string,
  filters: DocumentSearchFilters = {},
  people: DocumentSearchPerson[] = [],
): DocumentSearchHit[] {
  const q = query.trim();
  if (!q && !filters.organizationId && !filters.personId) return [];
  const variants = q ? expandEraYearQuery(q).map(normalizeForSearch) : [];
  // 空白で区切った複数の検索語は、同じページ（エントリ）にすべて含まれるものだけを返す（AND検索）。
  const terms = q ? q.split(/[\s　]+/).filter(Boolean) : [];
  const termVariants = terms.length > 1 ? terms.map((t) => expandEraYearQuery(t).map(normalizeForSearch)) : [];
  const personIdsFromQuery = q ? resolvePersonIds(q, people) : [];
  const docById = new Map(registry.documents.map((d) => [d.documentId, d]));

  const hits: DocumentSearchHit[] = [];
  for (const entry of registry.entries) {
    const doc = docById.get(entry.documentId);
    if (!doc) continue;
    if (filters.category && doc.category !== filters.category) continue;
    if (filters.organizationId && doc.organizationId !== filters.organizationId) continue;
    if (filters.personId && !doc.personIds.includes(filters.personId)) continue;
    if (filters.year != null && !documentYears(doc).includes(filters.year)) continue;

    let highlight: DocumentSearchHit["highlight"] = null;
    let matchedPersonIds: string[] = [];
    if (q) {
      // 人物は名前の文字列ではなく人物IDで解決する（本文に名前が含まれてハイライトされる場合も、どの人物に当たるかを示す）。
      matchedPersonIds = doc.personIds.filter((id) => personIdsFromQuery.includes(id));
      if (termVariants.length > 1) {
        const normalizedText = normalizeForSearch(entry.text);
        const allTermsFound = termVariants.every((vs) => vs.some((v) => normalizedText.includes(v)));
        highlight = allTermsFound ? findHighlight(entry.text, termVariants[0]) : null;
      } else {
        highlight = findHighlight(entry.text, variants);
      }
      if (!highlight) {
        const titleMatch = variants.some((v) => normalizeForSearch(doc.title).includes(v));
        // 題名・人物で一致した資料は、その資料の代表エントリ（構造化データの見出し等）だけを返す。
        const isHeadEntry = entry.kind === "structured-item" ? entry.itemLabel === "団体・対象年" : false;
        if (!((titleMatch || matchedPersonIds.length > 0) && isHeadEntry)) continue;
      }
    }
    hits.push({ document: doc, entry, highlight, matchedPersonIds, pageUrl: buildPdfPageUrl(doc.sourceUrl, entry.page) });
  }

  const sortYear = (d: DocumentRecord) => Math.max(0, ...documentYears(d));
  return hits.sort(
    (a, b) =>
      sortYear(b.document) - sortYear(a.document) ||
      a.document.documentId.localeCompare(b.document.documentId) ||
      (a.entry.page ?? 0) - (b.entry.page ?? 0),
  );
}
