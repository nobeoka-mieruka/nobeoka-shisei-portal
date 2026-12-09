/**
 * TASK-272：政治資金のプロフィール表示で使う、軽い定数・関数（収支報告書のJSONを読み込まない）。
 * 収支報告書の全件（politicalFundReports.json）を読み込む politicalFundProfile.ts と分け、
 * プロフィールページでは本人の分のデータ（politicalFundProfileData.ts をビルド時に分割したもの）だけを読み込む。
 */
import surveyCoverageData from "../data/politicalFundSurveyCoverage.json" with { type: "json" };
import { toEraYearLabel } from "../config/site.ts";
import type { PoliticalFundSurveyCoverage } from "./politicalFundProfileCore.ts";

/** 網羅調査の対象者（「公開資料が見つからない」と「調査未実施」の区別に使う）。 */
export const politicalFundSurveyCoverage = surveyCoverageData as unknown as PoliticalFundSurveyCoverage;

/**
 * 報告書の全文検索（文書検索）への導線。
 * 文書検索のページ（/documents/search）を統合済み（2026-12-07）。政治資金の報告書は、PDF本文を公開用索引に入れず（個人情報を含むため）、
 * 原本と照合した構造化データ（団体名・対象年・総額・費目と金額）だけを検索できる。そのためボタンの文言は「全文」ではなく「項目」とする。
 */
export const POLITICAL_FUND_DOCUMENT_SEARCH_ENABLED = true;

/** 全文検索に対応済みの団体ID。台帳が未統合の間は null（画面では「確認中」と表示し、0件とは断定しない）。 */
export const POLITICAL_FUND_FULL_TEXT_ORGANIZATION_IDS: ReadonlySet<string> | null = null;

export function politicalFundDocumentSearchHref(organizationId: string): string {
  return `/documents/search?category=political-fund&org=${encodeURIComponent(organizationId)}`;
}

/** 西暦→「令和6年分」（元号換算は config/site.ts の toEraYearLabel に一本化）。 */
export function politicalFundYearLabel(year: number): string {
  return `${toEraYearLabel(year)}分`;
}
