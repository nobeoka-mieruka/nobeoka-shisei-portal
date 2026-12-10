/**
 * Phase309（TASK-231）：politicalFundProfileCore.ts の判定ロジックへ実データを結び付ける。
 * 収支報告書のJSONを全件読み込むため、このモジュールは政治資金のページとビルド時の処理からだけ参照する。
 * プロフィールページの政治資金セクションは、本人分だけを切り出したデータ（politicalFundProfileData.ts、ビルド時に分割）と
 * 軽い定数・関数（politicalFundProfileLight.ts）を使い、このモジュールを読み込まない（TASK-272）。
 */
import surveyData from "../data/politicalFundSurveyStatus.json" with { type: "json" };
import { politicalFundOrganizations, politicalFundReports } from "./politicalFunds.ts";
import type { PoliticalFundDataset, PoliticalFundSurveyData } from "./politicalFundProfileCore.ts";

export {
  POLITICAL_FUND_DOCUMENT_SEARCH_ENABLED,
  POLITICAL_FUND_FULL_TEXT_ORGANIZATION_IDS,
  politicalFundDocumentSearchHref,
  politicalFundSurveyCoverage,
  politicalFundYearLabel,
} from "./politicalFundProfileLight.ts";

export const politicalFundDataset: PoliticalFundDataset = {
  organizations: politicalFundOrganizations,
  reports: politicalFundReports,
  survey: surveyData as unknown as PoliticalFundSurveyData,
};
