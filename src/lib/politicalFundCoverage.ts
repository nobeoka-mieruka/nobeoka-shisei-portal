/**
 * 政治資金収支報告書の明細（収支の個別明細）の収録状況を、実データから集計する純粋関数群（TASK-235）。
 *
 * このファイルはJSONを直接importしない（データは引数で受け取る）。
 * scripts/test-political-fund-coverage.mjs から node --experimental-strip-types で直接検証するため。
 *
 * 【方針】
 * ・件数はすべて politicalFundReports.json と politicalFundTransactions.json（coverage・transactions）から数える。
 *   固定値を書かない（令和3・4年分などの明細が追加されれば、そのまま表示が変わる）。
 * ・明細未抽出の報告書を「企業名検索の対象」のように表示しない（対象外であることを文字で示す）。
 * ・報告書の登録がない年分は「報告書の登録なし」とし、0円や明細なしとして扱わない。
 */
import type { PoliticalFundOrganization, PoliticalFundReport } from "../types";
import type { PoliticalFundTransaction, PoliticalFundTransactionsFile } from "../types/politicalFundTransactions";
import { counterpartyKeyOf, isConfirmed, reportYear } from "./politicalFundTransactions.ts";
import { toEraYearLabel } from "../config/site.ts";

/** 年分×政治団体の1マスの状態。 */
export type CoverageCellState =
  | "verified-items"
  | "no-itemized-entries"
  | "no-activity"
  | "summary-income-only"
  | "summary-totals-only"
  | "inter-year-mismatch"
  | "not-extracted"
  | "unavailable"
  | "checking"
  | "no-report";

/** 状態の正式な説明（凡例・読み上げ用）。 */
export const COVERAGE_CELL_LABELS: Record<CoverageCellState, string> = {
  "verified-items": "明細抽出済み・原本照合済み",
  "no-itemized-entries": "原本に個別明細の記載なし",
  "no-activity": "収支0円（収入・支出ともに0円）",
  "summary-income-only": "県公表の要旨から寄附のみ抽出（支出先は未抽出）",
  "summary-totals-only": "県公表の要旨から総額のみ収録（報告書本体は未取得・明細は未収録）",
  "inter-year-mismatch": "前後の年分の繰越額が資料間で一致しない（両方の記載値を保持）",
  "not-extracted": "明細未抽出（企業名検索の対象外）",
  unavailable: "公式資料取得不可",
  checking: "確認中",
  "no-report": "報告書の登録なし",
};

/** 表のマスに出す短い表記（色に頼らず文字で区別する）。 */
export const COVERAGE_CELL_SHORT_LABELS: Record<CoverageCellState, string> = {
  "verified-items": "照合済",
  "no-itemized-entries": "記載なし",
  "no-activity": "収支0円",
  "summary-income-only": "寄附のみ",
  "summary-totals-only": "要旨",
  "inter-year-mismatch": "不一致",
  "not-extracted": "未抽出",
  unavailable: "取得不可",
  checking: "確認中",
  "no-report": "－",
};

/** 明細未抽出の報告書に添える注記。 */
export const NOT_EXTRACTED_SEARCH_NOTE = "企業名検索の対象外（明細未抽出）";

/** 「PDF閲覧可能」の表記。 */
export const PDF_AVAILABLE_LABEL = "PDF閲覧可能";

export interface CoverageSummary {
  /** 登録報告書数（politicalFundReports.json の件数）。 */
  reportCount: number;
  /** 収支明細抽出済み（processed で、照合済みの明細が1件以上）。 */
  processedWithItems: number;
  /** 原本に個別明細の記載がない報告書（processed で明細0件）。 */
  processedWithoutItems: number;
  /** 収入・支出ともに0円。 */
  noActivity: number;
  /** 県公表の要旨から寄附の明細だけを抽出した報告書（支出先の明細は未抽出）。 */
  summaryIncomeOnly: number;
  /** 県公表の要旨から総額のみ収録した報告書（報告書本体は未取得）。 */
  summaryTotalsOnly: number;
  /** 前後の年分の繰越額が資料間で一致しない報告書。 */
  interYearMismatch: number;
  /** 報告書本体（原本）から収録した報告書の数（要旨からの収録を除く）。 */
  originalReportCount: number;
  /** 明細未抽出。 */
  notProcessed: number;
  /** 公式資料取得不可（coverage の status が unavailable）。 */
  unavailable: number;
  /** 状態を判定できない報告書（coverage が無い・想定外の status・未照合の明細だけ）。 */
  checking: number;
  /** 原本照合済み収支明細数（照合済みかつ置換済みでない明細）。 */
  verifiedItemCount: number;
  /** 照合待ちの明細数（未照合で置換済みでないもの。確定値に含めない）。 */
  unverifiedItemCount: number;
  /** 検索可能企業数（照合済み明細の相手先のうち法人。照合キーで数える）。 */
  searchableCorporationCount: number;
  /** 検索可能な取引相手の政治団体数。 */
  searchablePoliticalGroupCount: number;
  /** PDF閲覧可能な報告書数（出典URLがあり、リンク切れと確認されていないもの）。 */
  pdfAvailableCount: number;
  /** 明細を照合済みの報告書（記載なし・0円を含む）がある年分（西暦、昇順）。 */
  extractedYears: number[];
  /** 明細未抽出の報告書がある年分（西暦、昇順）。 */
  notExtractedYears: number[];
  /** 要旨から寄附のみ抽出した報告書がある年分（西暦、昇順）。 */
  summaryIncomeOnlyYears: number[];
}

export interface CoverageCell {
  year: number;
  state: CoverageCellState;
  reportId: string | null;
  /** 照合済みの明細数（verified-items のとき）。 */
  verifiedItemCount: number;
  /** 照合待ちの明細数。 */
  unverifiedItemCount: number;
  pdfAvailable: boolean;
  /** マスの内容を文章で表したもの（読み上げ・カード表示用）。 */
  description: string;
}

export interface CoverageRow {
  organizationId: string;
  organizationName: string;
  cells: CoverageCell[];
}

export interface CoverageYearTotal {
  year: number;
  counts: Record<CoverageCellState, number>;
  reportCount: number;
}

export interface CoverageMatrix {
  years: number[];
  rows: CoverageRow[];
  yearTotals: CoverageYearTotal[];
}

export interface CoverageInput {
  file: Pick<PoliticalFundTransactionsFile, "coverage" | "transactions">;
  reports: PoliticalFundReport[];
  organizations: PoliticalFundOrganization[];
  /** リンク切れと確認済みのURLか（画面側で外部リンク監査の結果を渡す。省略時はURLがあれば閲覧可能）。 */
  isBrokenUrl?: (url: string) => boolean;
}

function countBy<T>(items: T[], pred: (t: T) => boolean): number {
  let n = 0;
  for (const t of items) if (pred(t)) n++;
  return n;
}

function transactionsByReport(transactions: PoliticalFundTransaction[]): Map<string, PoliticalFundTransaction[]> {
  const map = new Map<string, PoliticalFundTransaction[]>();
  for (const t of transactions) {
    const list = map.get(t.reportId) ?? [];
    list.push(t);
    map.set(t.reportId, list);
  }
  return map;
}

function isPdfAvailable(input: CoverageInput, report: PoliticalFundReport | undefined): boolean {
  const url = report?.sourceUrl;
  if (!url || !/^https:\/\//.test(url)) return false;
  return !(input.isBrokenUrl?.(url) ?? false);
}

/** 報告書1件の状態。coverage の status が増えても（例：unavailable）文字列で判定する。 */
export function reportCoverageState(
  status: string | null | undefined,
  items: PoliticalFundTransaction[],
): CoverageCellState {
  switch (status) {
    case "processed": {
      const active = items.filter((t) => t.correctionStatus !== "superseded");
      if (active.length === 0) return "no-itemized-entries";
      return active.some(isConfirmed) ? "verified-items" : "checking";
    }
    case "no-activity":
      return "no-activity";
    case "summary-income-only":
      return "summary-income-only";
    case "not-processed":
      return "not-extracted";
    case "unavailable":
      return "unavailable";
    default:
      return "checking";
  }
}

function yearLabel(year: number): string {
  return `${toEraYearLabel(year)}分`;
}

function cellDescription(cell: Omit<CoverageCell, "description">): string {
  const base =
    cell.state === "verified-items"
      ? `${COVERAGE_CELL_LABELS[cell.state]}（${cell.verifiedItemCount}件）`
      : cell.state === "not-extracted"
        ? `明細未抽出・${NOT_EXTRACTED_SEARCH_NOTE}`
        : COVERAGE_CELL_LABELS[cell.state];
  const unverified = cell.unverifiedItemCount > 0 ? `、照合待ち${cell.unverifiedItemCount}件` : "";
  const pdf = cell.state === "no-report" ? "" : cell.pdfAvailable ? `、${PDF_AVAILABLE_LABEL}` : "、PDFリンクなし";
  return `${yearLabel(cell.year)}：${base}${unverified}${pdf}`;
}

function emptyCounts(): Record<CoverageCellState, number> {
  return {
    "verified-items": 0,
    "no-itemized-entries": 0,
    "no-activity": 0,
    "summary-income-only": 0,
    "summary-totals-only": 0,
    "inter-year-mismatch": 0,
    "not-extracted": 0,
    unavailable: 0,
    checking: 0,
    "no-report": 0,
  };
}

/** 報告書ごとの状態（報告書ID→状態と明細数）。 */
function reportStates(input: CoverageInput) {
  const coverageByReport = new Map(input.file.coverage.map((c) => [c.reportId, c]));
  const byReport = transactionsByReport(input.file.transactions);
  return input.reports.map((r) => {
    const items = byReport.get(r.id) ?? [];
    const status = coverageByReport.get(r.id)?.status as string | undefined;
    const active = items.filter((t) => t.correctionStatus !== "superseded");
    return {
      report: r,
      year: coverageByReport.get(r.id)?.fiscalYear ?? reportYear(r),
      // 要旨から総額だけを収録した報告書は、明細の有無ではなく出典の種類で区別する（年度間不一致はさらに優先）
      state: (r as { interYearDiscrepancy?: unknown }).interYearDiscrepancy
        ? ("inter-year-mismatch" as CoverageCellState)
        : (r as { sourceDocumentKind?: string }).sourceDocumentKind === "要旨"
          ? ("summary-totals-only" as CoverageCellState)
          : reportCoverageState(status, items),
      verifiedItemCount: countBy(active, isConfirmed),
      unverifiedItemCount: countBy(active, (t) => t.verificationStatus !== "verified"),
      pdfAvailable: isPdfAvailable(input, r),
    };
  });
}

export function summarizeTransactionCoverage(input: CoverageInput): CoverageSummary {
  const states = reportStates(input);
  const confirmed = input.file.transactions.filter(isConfirmed);
  const distinctKeys = (kind: string) =>
    new Set(confirmed.filter((t) => t.counterpartyKind === kind).map(counterpartyKeyOf).filter((k): k is string => !!k)).size;
  const yearsWith = (pred: (s: CoverageCellState) => boolean) =>
    [...new Set(states.filter((s) => pred(s.state) && s.year != null).map((s) => s.year as number))].sort((a, b) => a - b);
  return {
    reportCount: input.reports.length,
    processedWithItems: countBy(states, (s) => s.state === "verified-items"),
    processedWithoutItems: countBy(states, (s) => s.state === "no-itemized-entries"),
    noActivity: countBy(states, (s) => s.state === "no-activity"),
    summaryIncomeOnly: countBy(states, (s) => s.state === "summary-income-only"),
    summaryTotalsOnly: countBy(states, (s) => s.state === "summary-totals-only"),
    interYearMismatch: countBy(states, (s) => s.state === "inter-year-mismatch"),
    originalReportCount: countBy(states, (s) => (s.report as { sourceDocumentKind?: string }).sourceDocumentKind !== "要旨"),
    notProcessed: countBy(states, (s) => s.state === "not-extracted"),
    unavailable: countBy(states, (s) => s.state === "unavailable"),
    checking: countBy(states, (s) => s.state === "checking"),
    verifiedItemCount: confirmed.length,
    unverifiedItemCount: countBy(input.file.transactions, (t) => t.verificationStatus !== "verified" && t.correctionStatus !== "superseded"),
    searchableCorporationCount: distinctKeys("corporation"),
    searchablePoliticalGroupCount: distinctKeys("political_group"),
    pdfAvailableCount: countBy(states, (s) => s.pdfAvailable),
    extractedYears: yearsWith((s) => s === "verified-items" || s === "no-itemized-entries" || s === "no-activity"),
    notExtractedYears: yearsWith((s) => s === "not-extracted"),
    summaryIncomeOnlyYears: yearsWith((s) => s === "summary-income-only"),
  };
}

export function buildCoverageMatrix(input: CoverageInput): CoverageMatrix {
  const states = reportStates(input);
  const years = [...new Set(states.map((s) => s.year).filter((y): y is number => y != null))].sort((a, b) => a - b);
  const orgIds = [...new Set(input.reports.map((r) => r.organizationId))];
  const orgName = new Map(input.organizations.map((o) => [o.id, o.name]));
  const rows: CoverageRow[] = orgIds
    .sort((a, b) => a.localeCompare(b))
    .map((organizationId) => ({
      organizationId,
      organizationName: orgName.get(organizationId) ?? organizationId,
      cells: years.map((year) => {
        const s = states.find((x) => x.report.organizationId === organizationId && x.year === year);
        const cell: Omit<CoverageCell, "description"> = s
          ? {
              year,
              state: s.state,
              reportId: s.report.id,
              verifiedItemCount: s.verifiedItemCount,
              unverifiedItemCount: s.unverifiedItemCount,
              pdfAvailable: s.pdfAvailable,
            }
          : { year, state: "no-report", reportId: null, verifiedItemCount: 0, unverifiedItemCount: 0, pdfAvailable: false };
        return { ...cell, description: cellDescription(cell) };
      }),
    }));
  const yearTotals = years.map((year) => {
    const counts = emptyCounts();
    for (const s of states) if (s.year === year) counts[s.state]++;
    return { year, counts, reportCount: countBy(states, (s) => s.year === year) };
  });
  return { years, rows, yearTotals };
}

function joinYears(years: number[]): string {
  return years.map(yearLabel).join("・");
}

/**
 * 企業名検索の範囲の説明文（データから作る）。明細未抽出の年分を検索対象のように書かない。
 */
export function companySearchScopeNote(summary: CoverageSummary): string {
  const covered = summary.extractedYears.length
    ? `企業名・政治団体名で検索できるのは、明細を原本と照合した報告書（${joinYears(summary.extractedYears)}のうち該当分）の明細だけです。`
    : "原本と照合した明細はまだありません。";
  const notCovered =
    summary.notProcessed > 0
      ? `${joinYears(summary.notExtractedYears)}を含む明細未抽出の報告書${summary.notProcessed}件は、${NOT_EXTRACTED_SEARCH_NOTE}です。検索で見つからなくても、取引がなかったという意味ではありません。`
      : "登録済みの報告書は、すべて明細の有無を確認済みです。";
  const summaryOnly =
    summary.summaryIncomeOnly > 0
      ? `${joinYears(summary.summaryIncomeOnlyYears)}の報告書${summary.summaryIncomeOnly}件は、宮崎県選挙管理委員会が公表した収支報告書の要旨から寄附の明細だけを登録しています（寄附の日付と支出先の明細は未抽出のため、支出先の企業名では検索できません）。`
      : "";
  const unavailable = summary.unavailable > 0 ? `公式資料を取得できなかった報告書${summary.unavailable}件も検索の対象外です。` : "";
  const checking = summary.checking > 0 ? `状態を確認中の報告書が${summary.checking}件あります。` : "";
  const threshold = "また、様式上の基準額未満で明細の記載がない寄附・支出は含みません。";
  return `${covered}${summaryOnly}${notCovered}${unavailable}${checking}${threshold}`;
}

export { yearLabel as coverageYearLabel };

/** 人物別の収録状況（関連する人物が公式資料で確認できた政治団体を、人物ごとにまとめる）。 */
export interface PersonCoverage {
  /** 議員IDまたは市長ID（未登録なら null）。 */
  personId: string | null;
  personName: string;
  organizations: { id: string; name: string }[];
  /** 報告書本体（原本）から収録した報告書の数。 */
  originalCount: number;
  /** 県の要旨から収録した報告書の数。 */
  summaryCount: number;
  /** 年度間不一致の報告書の数。 */
  mismatchCount: number;
  /** 収録した年分（西暦、昇順）。 */
  years: number[];
}

export function buildPersonCoverage(input: Pick<CoverageInput, "reports" | "organizations">): PersonCoverage[] {
  const byKey = new Map<string, PersonCoverage>();
  for (const o of input.organizations) {
    const org = o as { id: string; name: string; relatedMemberId?: string | null; relatedPersonName?: string | null };
    const name = org.relatedPersonName?.trim();
    if (!name) continue;
    const key = org.relatedMemberId ?? `name:${name}`;
    const p = byKey.get(key) ?? { personId: org.relatedMemberId ?? null, personName: name, organizations: [], originalCount: 0, summaryCount: 0, mismatchCount: 0, years: [] };
    p.organizations.push({ id: org.id, name: org.name });
    byKey.set(key, p);
  }
  const orgToKey = new Map<string, string>();
  for (const [key, p] of byKey) for (const o of p.organizations) orgToKey.set(o.id, key);
  for (const r of input.reports) {
    const key = orgToKey.get(r.organizationId);
    if (!key) continue;
    const p = byKey.get(key)!;
    const ext = r as { sourceDocumentKind?: string; interYearDiscrepancy?: unknown };
    if (ext.sourceDocumentKind === "要旨") p.summaryCount++;
    else p.originalCount++;
    if (ext.interYearDiscrepancy) p.mismatchCount++;
    const y = reportYear(r);
    if (y != null && !p.years.includes(y)) p.years.push(y);
  }
  for (const p of byKey.values()) p.years.sort((a, b) => a - b);
  return [...byKey.values()].sort((a, b) => a.personName.localeCompare(b.personName, "ja"));
}

/** 収録した年分を「平成26年分〜令和7年分（12年分）」のように短く表す。連続しない場合は欠けを注記する。 */
export function personYearsLabel(years: number[]): string {
  if (years.length === 0) return "収録なし";
  const first = years[0];
  const last = years[years.length - 1];
  const span = last - first + 1;
  const range = first === last ? yearLabel(first) : `${yearLabel(first)}〜${yearLabel(last)}`;
  return span === years.length ? `${range}（${years.length}年分）` : `${range}のうち${years.length}年分（途中に未収録の年分あり）`;
}
