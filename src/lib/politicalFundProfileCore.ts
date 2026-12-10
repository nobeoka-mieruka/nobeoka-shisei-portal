/**
 * Phase309（TASK-231）：政治家のプロフィールページへ政治資金収支報告書を統合するための判定ロジック。
 *
 * このファイルはJSONを直接importしない（データは引数で受け取る）。
 * scripts/test-political-fund-profile.mjs から node --experimental-strip-types で直接検証するため。
 *
 * 【方針】
 * ・政治家と政治団体の結び付けは、ID（politicalFundOrganizations.json の relatedMemberId と、
 *   politicalFundSurveyStatus.json の organizationLinks の politicianId）だけで行う。
 *   氏名・団体名の文字列一致では結び付けない（同姓同名・名称の一部一致による誤った紐付けを防ぐ）。
 * ・未収録の年分は0ではなく null（「収録なし」）として扱う。グラフでも0点として描かない。
 * ・状態は「団体が存在しない」「報告書が未提出」とは表現しない。当サイトで確認・収録できた範囲を示す。
 */
import type { PoliticalFundOrganization, PoliticalFundReport } from "../types";

/** プロフィールに表示する政治資金の収録状況。 */
export type PoliticalFundProfileStatus =
  | "収支報告書確認済み"
  | "一部年度収録済み"
  | "関連団体確認済み・報告書未取得"
  | "関連団体調査中"
  | "関連団体未確認"
  | "解散済み"
  | "資料公開期間終了";

export const POLITICAL_FUND_PROFILE_STATUSES: readonly PoliticalFundProfileStatus[] = [
  "収支報告書確認済み",
  "一部年度収録済み",
  "関連団体確認済み・報告書未取得",
  "関連団体調査中",
  "関連団体未確認",
  "解散済み",
  "資料公開期間終了",
];

/** politicalFundSurveyStatus.json で人手により指定できる状態（団体が紐付いていない政治家向け）。 */
export type PoliticalFundSurveyStatusValue = "関連団体調査中" | "関連団体未確認" | "資料公開期間終了";

export const POLITICAL_FUND_SURVEY_STATUS_VALUES: readonly PoliticalFundSurveyStatusValue[] = [
  "関連団体調査中",
  "関連団体未確認",
  "資料公開期間終了",
];

export interface PoliticalFundSurveyEntry {
  status: PoliticalFundSurveyStatusValue;
  /** 調査で確認した年分（例："令和7年分"）。 */
  checkedYears: string[];
  /** 市民向けの説明。団体名（未確認の団体）や個人の住所等は書かない。 */
  note: string;
  /** ISO日付。 */
  checkedAt: string;
  /** 根拠となった調査記録（リポジトリ内の資料パス等）。 */
  sourceRef?: string;
}

/** relatedMemberId で表せない政治家（市長等）と政治団体の、IDによる明示的な紐付け。 */
export interface PoliticalFundOrganizationLink {
  politicianId: string;
  organizationId: string;
  /** 対象政治家との関係（例：「資金管理団体（届出者：本人）」）。 */
  relation: string;
  /** 関係の確認根拠（公式資料の記載）。 */
  basis: string;
  checkedAt: string;
}

/** 政治団体の解散等、politicalFundOrganizations.json に項目が無い事実の補足。 */
export interface PoliticalFundOrganizationFact {
  dissolved: boolean;
  /** ISO日付。公式資料に記載がある場合のみ。 */
  dissolvedOn: string | null;
  basis: string;
  checkedAt: string;
}

export interface PoliticalFundSurveyData {
  politicians: Record<string, PoliticalFundSurveyEntry>;
  organizationLinks: PoliticalFundOrganizationLink[];
  organizationFacts: Record<string, PoliticalFundOrganizationFact>;
}

export interface PoliticalFundDataset {
  organizations: PoliticalFundOrganization[];
  reports: PoliticalFundReport[];
  survey: PoliticalFundSurveyData;
  /**
   * 全件のデータで収録している年分（西暦）。本人分だけを切り出したデータ（TASK-272）でも、
   * 「全ての年分を収録しているか」の判定が全件のときと同じになるように持たせる。無ければ reports から数える。
   */
  allRecordedYears?: number[];
}

/** 団体と政治家の紐付け1件。sourceで、どのIDデータに基づくかを区別する。 */
export interface LinkedPoliticalFundOrganization {
  organization: PoliticalFundOrganization;
  source: "relatedMemberId" | "organizationLink";
  /** organizationLink の場合のみ。 */
  relation: string | null;
  basis: string | null;
}

/** 「令和6年分」「平成30年分」「2024年分」を西暦に変換する。解釈できない場合はnull。 */
export function fiscalYearToWesternYear(label: string): number | null {
  const normalized = label.normalize("NFKC");
  const era = /^(令和|平成)(元|\d+)年/.exec(normalized);
  if (era) {
    const n = era[2] === "元" ? 1 : Number.parseInt(era[2], 10);
    return (era[1] === "令和" ? 2018 : 1988) + n;
  }
  const western = /^(\d{4})年/.exec(normalized);
  return western ? Number.parseInt(western[1], 10) : null;
}

/**
 * 西暦を「令和N年分」に変換する関数の型。元号換算は src/config/site.ts の toEraYearLabel に集約されているため、
 * このファイルでは計算せず、呼び出し側（politicalFundProfile.ts の politicalFundYearLabel）から受け取る。
 */
export type YearLabelFormatter = (year: number) => string;

/** 指定した政治家にIDで紐付いた政治団体（団体ID順）。氏名の文字列一致は使わない。 */
export function linkedOrganizationsFor(ds: PoliticalFundDataset, politicianId: string): LinkedPoliticalFundOrganization[] {
  if (!politicianId) return [];
  const result = new Map<string, LinkedPoliticalFundOrganization>();
  for (const organization of ds.organizations) {
    if (organization.relatedMemberId && organization.relatedMemberId === politicianId) {
      result.set(organization.id, { organization, source: "relatedMemberId", relation: null, basis: null });
    }
  }
  for (const link of ds.survey.organizationLinks) {
    if (link.politicianId !== politicianId || result.has(link.organizationId)) continue;
    const organization = ds.organizations.find((o) => o.id === link.organizationId);
    if (organization) {
      result.set(organization.id, { organization, source: "organizationLink", relation: link.relation, basis: link.basis });
    }
  }
  return [...result.values()].sort((a, b) => a.organization.id.localeCompare(b.organization.id));
}

/** 指定した政治団体にIDで紐付いた政治家のID（relatedMemberId と organizationLinks）。 */
export function linkedPoliticianIdsFor(ds: PoliticalFundDataset, organizationId: string): string[] {
  const ids = new Set<string>();
  const organization = ds.organizations.find((o) => o.id === organizationId);
  if (organization?.relatedMemberId) ids.add(organization.relatedMemberId);
  for (const link of ds.survey.organizationLinks) {
    if (link.organizationId === organizationId) ids.add(link.politicianId);
  }
  return [...ids];
}

export function organizationFact(ds: PoliticalFundDataset, organizationId: string): PoliticalFundOrganizationFact | undefined {
  return Object.prototype.hasOwnProperty.call(ds.survey.organizationFacts, organizationId)
    ? ds.survey.organizationFacts[organizationId]
    : undefined;
}

export function isOrganizationDissolved(ds: PoliticalFundDataset, organizationId: string): boolean {
  return organizationFact(ds, organizationId)?.dissolved === true;
}

/** 指定した政治団体の報告書（対象年の古い順）。 */
export function reportsOf(ds: PoliticalFundDataset, organizationId: string): PoliticalFundReport[] {
  return ds.reports
    .filter((r) => r.organizationId === organizationId)
    .sort((a, b) => (fiscalYearToWesternYear(a.fiscalYear) ?? 0) - (fiscalYearToWesternYear(b.fiscalYear) ?? 0));
}

/** 当サイトに収録されている報告書の対象年（西暦、昇順）。全団体共通の「収録対象の年分」として使う。 */
export function recordedYears(ds: PoliticalFundDataset): number[] {
  if (ds.allRecordedYears) return [...ds.allRecordedYears];
  const years = new Set<number>();
  for (const r of ds.reports) {
    const y = fiscalYearToWesternYear(r.fiscalYear);
    if (y !== null) years.add(y);
  }
  return [...years].sort((a, b) => a - b);
}

/**
 * 団体の収録状況。
 * - full：収録対象の年分（全団体で収録している年分）すべてに確認済みの報告書がある
 * - partial：一部の年分だけ
 * - none：報告書の収録なし
 */
export function organizationRecordingState(ds: PoliticalFundDataset, organizationId: string): "full" | "partial" | "none" {
  const confirmedYears = new Set(
    reportsOf(ds, organizationId)
      .filter((r) => r.reportStatus === "確認済み")
      .map((r) => fiscalYearToWesternYear(r.fiscalYear))
      .filter((y): y is number => y !== null),
  );
  if (reportsOf(ds, organizationId).length === 0) return "none";
  const all = recordedYears(ds);
  return all.every((y) => confirmedYears.has(y)) ? "full" : "partial";
}

export interface PoliticalFundProfileStatusResult {
  status: PoliticalFundProfileStatus;
  linked: LinkedPoliticalFundOrganization[];
  survey: PoliticalFundSurveyEntry | undefined;
}

/**
 * 政治家1人分の収録状況を、データだけから導く。
 * 1. IDで紐付いた団体がある場合：
 *    すべて解散済み → 解散済み／現存の団体に報告書が1件も無い → 関連団体確認済み・報告書未取得／
 *    現存の団体すべてが収録対象の全年分を収録 → 収支報告書確認済み／それ以外 → 一部年度収録済み
 * 2. 紐付いた団体が無い場合：politicalFundSurveyStatus.json の指定（調査中・資料公開期間終了等）、
 *    指定も無ければ「関連団体未確認」（団体が存在しないという意味ではない）。
 */
export function derivePoliticalFundProfileStatus(ds: PoliticalFundDataset, politicianId: string): PoliticalFundProfileStatusResult {
  const linked = linkedOrganizationsFor(ds, politicianId);
  const survey = Object.prototype.hasOwnProperty.call(ds.survey.politicians, politicianId)
    ? ds.survey.politicians[politicianId]
    : undefined;
  if (linked.length === 0) {
    return { status: survey?.status ?? "関連団体未確認", linked, survey };
  }
  const active = linked.filter((l) => !isOrganizationDissolved(ds, l.organization.id));
  if (active.length === 0) return { status: "解散済み", linked, survey };
  const states = active.map((l) => organizationRecordingState(ds, l.organization.id));
  if (states.every((s) => s === "none")) return { status: "関連団体確認済み・報告書未取得", linked, survey };
  if (states.every((s) => s === "full")) return { status: "収支報告書確認済み", linked, survey };
  return { status: "一部年度収録済み", linked, survey };
}

export const POLITICAL_FUND_PROFILE_STATUS_DESCRIPTIONS: Record<PoliticalFundProfileStatus, string> = {
  収支報告書確認済み: "関連する政治団体の収支報告書を、当サイトが収録している全ての年分で確認しています。",
  一部年度収録済み: "関連する政治団体の収支報告書を、一部の年分だけ収録しています（収録していない年分は、未提出という意味ではありません）。",
  "関連団体確認済み・報告書未取得": "関連する政治団体は公式資料で確認できましたが、収支報告書の内容はまだ収録していません。",
  関連団体調査中: "関連する可能性のある政治団体について、本人との関係を公式資料で確認している途中です（確認できるまで掲載しません）。",
  関連団体未確認: "当サイトでは、本人と関係する政治団体をまだ確認できていません（政治団体が存在しない、または報告書が未提出という意味ではありません）。",
  解散済み: "関連する政治団体は解散しています。解散前に公表された収支報告書のうち、当サイトで確認できた年分を掲載しています。",
  資料公開期間終了: "収支報告書の公表期間（公表日から3年間）が過ぎており、公式サイトで報告書を確認できない年分があります。",
};

/** グラフ・表に使う金額の指標。 */
export type PoliticalFundMetric =
  | "incomeTotal"
  | "totalIncome"
  | "totalExpenditure"
  | "carriedOverFromPreviousYear"
  | "carriedOverToNextYear";

export const POLITICAL_FUND_METRIC_LABELS: Record<PoliticalFundMetric, string> = {
  incomeTotal: "収入総額",
  totalIncome: "本年収入額",
  totalExpenditure: "支出総額",
  carriedOverFromPreviousYear: "前年繰越額",
  carriedOverToNextYear: "翌年繰越額",
};

/** 報告書の指標値。収入総額は「前年繰越額＋本年収入額」で、どちらかが未確認ならnull（0で補わない）。 */
export function metricValue(report: PoliticalFundReport | undefined, metric: PoliticalFundMetric): number | null {
  if (!report) return null;
  if (metric === "incomeTotal") {
    const a = report.carriedOverFromPreviousYear;
    const b = report.totalIncome;
    return a === null || a === undefined || b === null || b === undefined ? null : a + b;
  }
  const v = report[metric];
  return v === undefined ? null : v;
}

export interface PoliticalFundSeriesPoint {
  label: string;
  year: number;
  value: number | null;
}

/**
 * 団体1つ分・指標1つ分の年分系列。最初の収録年分から最後の収録年分まで1年分ずつ並べ、
 * 収録していない年分は value=null とする（0は代入しない）。
 */
export function organizationSeries(
  ds: PoliticalFundDataset,
  organizationId: string,
  metric: PoliticalFundMetric,
  labelForYear: YearLabelFormatter,
): PoliticalFundSeriesPoint[] {
  const reports = reportsOf(ds, organizationId);
  const byYear = new Map<number, PoliticalFundReport>();
  for (const r of reports) {
    const y = fiscalYearToWesternYear(r.fiscalYear);
    if (y !== null) byYear.set(y, r);
  }
  const years = [...byYear.keys()].sort((a, b) => a - b);
  if (years.length === 0) return [];
  const points: PoliticalFundSeriesPoint[] = [];
  for (let y = years[0]; y <= years[years.length - 1]; y += 1) {
    const r = byYear.get(y);
    points.push({ label: r?.fiscalYear ?? labelForYear(y), year: y, value: metricValue(r, metric) });
  }
  return points;
}

/** 円の金額を「1,234,567円」形式にする。nullは「確認中」。 */
export function formatYen(value: number | null | undefined): string {
  if (value === null || value === undefined) return "確認中";
  return `${value.toLocaleString("ja-JP")}円`;
}

/** 補助表示用の万円表記（1万円未満は表示しない）。例：1,334,850 → 「約133.5万円」。 */
export function formatManYenSupplement(value: number | null | undefined): string | null {
  if (value === null || value === undefined || value < 10000) return null;
  const man = Math.round(value / 1000) / 10;
  return `約${man.toLocaleString("ja-JP", { maximumFractionDigits: 1 })}万円`;
}

// ---------------------------------------------------------------------------
// 2026-12-07（政治資金UI拡張 C・D・E・F・H）：報告書の公表区分・訂正・PDF・収録状況の判定。
// 公表区分・訂正報告書・内訳の記載ページ・団体の別表記は、このブランチの JSON には項目が無い。
// データ担当の作業で任意項目（reports：publicationType・correctionReport・breakdownSourcePages、
// organizations：aliases）が追加されるため、型を変えずに「あれば使う、無ければ確認中」として読む
// （項目が無いことを「なし」とは表示しない。型定義の統合は親側で行う）。
// ---------------------------------------------------------------------------

/** 収支報告書の公表区分（宮崎県選挙管理委員会の公表ページの区分に準拠）。 */
export type PoliticalFundPublicationType = "定期公表" | "追加公表" | "訂正" | "解散団体";

export const POLITICAL_FUND_PUBLICATION_TYPES: readonly PoliticalFundPublicationType[] = ["定期公表", "追加公表", "訂正", "解散団体"];

/** 訂正報告書の記録（データ担当の任意項目の形）。 */
export interface PoliticalFundCorrectionReportInfo {
  correctedOn: string | null;
  listingUrl: string | null;
  note: string | null;
}

/** 団体の別表記（データ担当の任意項目の形）。 */
export interface PoliticalFundOrganizationAlias {
  name: string;
  kind?: string;
  sourceUrl?: string | null;
  note?: string | null;
}

/** 報告書レコードの任意項目（データに無い場合は undefined）。 */
interface PoliticalFundReportOptionalFields {
  publicationType?: unknown;
  correctionReport?: unknown;
  breakdownSourcePages?: unknown;
  pdfPage?: unknown;
}

const optionalFields = (report: PoliticalFundReport): PoliticalFundReportOptionalFields =>
  report as unknown as PoliticalFundReportOptionalFields;

/** 訂正報告書の記録。データに無い・形が違う場合は null。 */
export function reportCorrectionInfo(report: PoliticalFundReport): PoliticalFundCorrectionReportInfo | null {
  const v = optionalFields(report).correctionReport;
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const str = (x: unknown) => (typeof x === "string" && x.trim() !== "" ? x : null);
  return { correctedOn: str(o.correctedOn), listingUrl: str(o.listingUrl), note: str(o.note) };
}

/** 内訳が記載されているPDFのページ（1以上の整数だけ）。無ければ空配列。 */
export function reportBreakdownSourcePages(report: PoliticalFundReport, kind: "income" | "expenditure"): number[] {
  const v = optionalFields(report).breakdownSourcePages;
  if (!v || typeof v !== "object") return [];
  const pages = (v as Record<string, unknown>)[kind];
  return Array.isArray(pages) ? pages.filter((p): p is number => typeof p === "number" && Number.isInteger(p) && p >= 1) : [];
}

/** 団体の別表記（名前だけ）。データに無ければ空配列。 */
export function organizationAliasNames(organization: PoliticalFundOrganization): string[] {
  const v = (organization as unknown as { aliases?: unknown }).aliases;
  if (!Array.isArray(v)) return [];
  return v
    .map((a) => (a && typeof a === "object" ? (a as { name?: unknown }).name : null))
    .filter((n): n is string => typeof n === "string" && n.trim() !== "");
}

/** PDFのURLにページ番号を付ける（ページが分かる場合のみ）。 */
export function pdfHrefWithPage(url: string, page: number | null): string {
  return page === null || url.includes("#") ? url : `${url}#page=${page}`;
}

/** 公表区分。データに無い・想定外の値なら null（画面では「確認中」）。 */
export function reportPublicationType(report: PoliticalFundReport): PoliticalFundPublicationType | null {
  const v = optionalFields(report).publicationType;
  return typeof v === "string" && (POLITICAL_FUND_PUBLICATION_TYPES as readonly string[]).includes(v)
    ? (v as PoliticalFundPublicationType)
    : null;
}

/** データに公表区分が1件でもあるか（無ければ絞り込みの選択肢を出さない）。 */
export function hasPublicationTypeData(reports: readonly PoliticalFundReport[]): boolean {
  return reports.some((r) => reportPublicationType(r) !== null);
}

/**
 * 訂正報告書の表示。訂正の記録（correctionReport）があるか公表区分が「訂正」なら「あり」。
 * 記録が無い場合は「確認中」（記録が無いことを「なし」とは表示しない）。
 */
export function reportCorrectionLabel(report: PoliticalFundReport): "あり" | "確認中" {
  if (reportCorrectionInfo(report) || reportPublicationType(report) === "訂正") return "あり";
  return "確認中";
}

/** 公式PDFの該当ページ（1以上の整数がデータにある場合のみ）。 */
export function reportPdfPage(report: PoliticalFundReport): number | null {
  const v = optionalFields(report).pdfPage;
  return typeof v === "number" && Number.isInteger(v) && v >= 1 ? v : null;
}

/** 公式PDFを開くURL。ページ番号が分かる場合だけ #page=N を付ける（推測でページを付けない）。 */
export function reportPdfHref(report: PoliticalFundReport): string | null {
  if (!report.sourceUrl) return null;
  return pdfHrefWithPage(report.sourceUrl, reportPdfPage(report));
}

/** インターネットアーカイブ（web.archive.org）の保存版URLか。 */
export function isArchivedSourceUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    return new URL(url).hostname === "web.archive.org";
  } catch {
    return false;
  }
}

/** 保存版の出典に付ける表示。現在も公表中の資料として扱わない。 */
export const POLITICAL_FUND_ARCHIVE_LABEL = "インターネットアーカイブ保存版（県の公表は終了）";

export interface PoliticalFundBreakdownItem {
  key: string;
  label: string;
  value: number;
}

/**
 * 内訳をグラフ用の項目にする。null（未記載・確認中）は含めず、0で補わない。
 * includeZero=false のときは0円の項目も除く（グラフでは金額のある項目だけを棒で示す）。
 */
export function breakdownItems(
  breakdown: Record<string, number | null | undefined> | null | undefined,
  labels: Record<string, string>,
  includeZero = false,
): PoliticalFundBreakdownItem[] {
  if (!breakdown) return [];
  const items: PoliticalFundBreakdownItem[] = [];
  for (const key of Object.keys(labels)) {
    const v = breakdown[key];
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    if (!includeZero && v === 0) continue;
    items.push({ key, label: labels[key], value: v });
  }
  return items;
}

/**
 * 政治家ごとの収録状況（市民向けの6区分）。#19 の PoliticalFundProfileStatus を置き換えず、そこから対応付ける。
 * - 公式資料確認済み：IDで紐付いた団体の収支報告書を、公式資料（または保存版）で確認して収録している
 * - 関連団体確認中：関連する可能性のある団体について、本人との関係を公式資料で確認している途中
 * - 公開資料が見つからない：公表資料の一覧を照合したが、本人との関係を確認できる団体の資料が見つからない
 *   （政治団体や政治資金が無いという意味ではない）
 * - 公式資料公開待ち：団体は確認済みで、次の収支報告書の公表を待っている（調査記録で指定した人のみ）
 * - 全文抽出未完了：団体は確認済みだが、報告書の内容の取り込み（金額・全文）が終わっていない
 * - 調査未実施：網羅調査の対象に含まれておらず、まだ調べていない
 */
export type PoliticalFundCoverageCategory =
  | "公式資料確認済み"
  | "関連団体確認中"
  | "公開資料が見つからない"
  | "公式資料公開待ち"
  | "全文抽出未完了"
  | "調査未実施";

export const POLITICAL_FUND_COVERAGE_CATEGORIES: readonly PoliticalFundCoverageCategory[] = [
  "公式資料確認済み",
  "関連団体確認中",
  "公開資料が見つからない",
  "公式資料公開待ち",
  "全文抽出未完了",
  "調査未実施",
];

export const POLITICAL_FUND_COVERAGE_DESCRIPTIONS: Record<PoliticalFundCoverageCategory, string> = {
  公式資料確認済み: "関連する政治団体の収支報告書を、公表された公式資料で確認して収録しています（収録していない年分があります）。",
  関連団体確認中: "関連する可能性のある政治団体について、本人との関係を公式資料で確認している途中です（確認できるまで掲載しません）。",
  公開資料が見つからない:
    "公表資料の一覧を照合しましたが、本人との関係を公式資料で確認できる政治団体の資料は見つかっていません。政治団体や政治資金が無いという意味ではありません。",
  公式資料公開待ち: "関連する政治団体は確認済みで、次の収支報告書の公表を待っています。",
  全文抽出未完了: "関連する政治団体は確認済みですが、収支報告書の内容（金額・全文）の取り込みが終わっていません。",
  調査未実施: "当サイトの網羅調査の対象にまだ含まれておらず、調べていません。",
};

/** 網羅調査の記録（src/data/politicalFundSurveyCoverage.json）。 */
export interface PoliticalFundSurveyCoverage {
  /** 網羅調査の確認日（ISO日付）。 */
  surveyedAt: string;
  scope: string;
  sourceRef: string;
  /** 網羅調査で公表資料の一覧と照合した政治家のID。 */
  surveyedPoliticianIds: string[];
  /** 団体は確認済みで、次の収支報告書の公表を待っている政治家のID（調査記録で確認できた人だけ）。 */
  awaitingPublicationPoliticianIds: string[];
}

/**
 * 政治家1人分の6区分を導く。
 * fullTextOrganizationIds：全文検索に対応済みの団体ID。全文検索の台帳が未整備（null）の間は、
 * 全文抽出の有無で区分を変えない（「全文抽出未完了」は台帳が整ってから使う）。
 */
export function derivePoliticalFundCoverageCategory(
  ds: PoliticalFundDataset,
  coverage: PoliticalFundSurveyCoverage | null,
  politicianId: string,
  fullTextOrganizationIds: ReadonlySet<string> | null = null,
): PoliticalFundCoverageCategory {
  const { status, linked } = derivePoliticalFundProfileStatus(ds, politicianId);
  if (linked.length > 0) {
    const withReports = linked.filter((l) => reportsOf(ds, l.organization.id).length > 0);
    if (withReports.length === 0) {
      return coverage?.awaitingPublicationPoliticianIds.includes(politicianId) ? "公式資料公開待ち" : "全文抽出未完了";
    }
    if (status === "関連団体確認済み・報告書未取得") return "全文抽出未完了";
    if (fullTextOrganizationIds && withReports.some((l) => !fullTextOrganizationIds.has(l.organization.id))) {
      return "全文抽出未完了";
    }
    return "公式資料確認済み";
  }
  if (status === "関連団体調査中") return "関連団体確認中";
  if (status === "資料公開期間終了") return "公開資料が見つからない";
  const surveyed =
    Object.prototype.hasOwnProperty.call(ds.survey.politicians, politicianId) ||
    (coverage?.surveyedPoliticianIds.includes(politicianId) ?? false);
  return surveyed ? "公開資料が見つからない" : "調査未実施";
}
