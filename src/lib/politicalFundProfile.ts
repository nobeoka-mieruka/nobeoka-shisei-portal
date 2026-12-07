/**
 * Phase309（TASK-231）：politicalFundProfileCore.ts の判定ロジックへ実データを結び付ける。
 * 収支報告書のJSONを読み込むため、このモジュールは政治資金のページと、
 * プロフィールページの政治資金セクションからだけ参照する（いずれもルート単位で遅延読み込みされ、初期ロードに含めない）。
 */
import surveyData from "../data/politicalFundSurveyStatus.json";
import surveyCoverageData from "../data/politicalFundSurveyCoverage.json";
import { toEraYearLabel } from "../config/site";
import { politicalFundOrganizations, politicalFundReports } from "./politicalFunds";
import type { PoliticalFundDataset, PoliticalFundSurveyCoverage, PoliticalFundSurveyData } from "./politicalFundProfileCore";

export const politicalFundDataset: PoliticalFundDataset = {
  organizations: politicalFundOrganizations,
  reports: politicalFundReports,
  survey: surveyData as unknown as PoliticalFundSurveyData,
};

/** 網羅調査の対象者（「公開資料が見つからない」と「調査未実施」の区別に使う）。 */
export const politicalFundSurveyCoverage = surveyCoverageData as unknown as PoliticalFundSurveyCoverage;

/**
 * 報告書の全文検索（文書検索）への導線。
 * 文書検索のページ（/documents/search）はこのブランチにはまだ無いため、false のままにしてボタンを出さない（リンク切れを作らない）。
 * 文書検索が統合されたら true にし、POLITICAL_FUND_FULL_TEXT_ORGANIZATION_IDS に全文検索対応済みの団体IDを渡す。
 */
export const POLITICAL_FUND_DOCUMENT_SEARCH_ENABLED = false;

/** 全文検索に対応済みの団体ID。台帳が未統合の間は null（画面では「確認中」と表示し、0件とは断定しない）。 */
export const POLITICAL_FUND_FULL_TEXT_ORGANIZATION_IDS: ReadonlySet<string> | null = null;

export function politicalFundDocumentSearchHref(organizationId: string): string {
  return `/documents/search?category=political-fund&org=${encodeURIComponent(organizationId)}`;
}

/** 西暦→「令和6年分」（元号換算は config/site.ts の toEraYearLabel に一本化）。 */
export function politicalFundYearLabel(year: number): string {
  return `${toEraYearLabel(year)}分`;
}
