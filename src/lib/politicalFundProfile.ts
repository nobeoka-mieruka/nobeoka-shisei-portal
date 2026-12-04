/**
 * Phase309（TASK-231）：politicalFundProfileCore.ts の判定ロジックへ実データを結び付ける。
 * 収支報告書のJSONを読み込むため、このモジュールは政治資金のページと、
 * プロフィールページの政治資金セクションからだけ参照する（いずれもルート単位で遅延読み込みされ、初期ロードに含めない）。
 */
import surveyData from "../data/politicalFundSurveyStatus.json";
import { toEraYearLabel } from "../config/site";
import { politicalFundOrganizations, politicalFundReports } from "./politicalFunds";
import type { PoliticalFundDataset, PoliticalFundSurveyData } from "./politicalFundProfileCore";

export const politicalFundDataset: PoliticalFundDataset = {
  organizations: politicalFundOrganizations,
  reports: politicalFundReports,
  survey: surveyData as unknown as PoliticalFundSurveyData,
};

/** 西暦→「令和6年分」（元号換算は config/site.ts の toEraYearLabel に一本化）。 */
export function politicalFundYearLabel(year: number): string {
  return `${toEraYearLabel(year)}分`;
}
