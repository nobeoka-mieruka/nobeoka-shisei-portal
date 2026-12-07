import type { PoliticalFundExpenditureBreakdown, PoliticalFundIncomeBreakdown } from "../types";

/**
 * 政治資金収支報告書の収入・支出内訳の費目名（収支報告書様式の区分名）。
 * 公開資料検索（src/lib/documentRegistry.ts）で費目名を検索対象にするために使う。
 * 文言は src/pages/PoliticalFundOrganizationDetailPage.tsx の表示ラベルと同じ。
 */
export const POLITICAL_FUND_INCOME_LABELS: Record<keyof PoliticalFundIncomeBreakdown, string> = {
  membershipFees: "個人の負担する党費又は会費",
  donationsFromIndividuals: "個人からの寄附",
  donationsFromOrganizations: "法人その他の団体からの寄附",
  donationsFromPoliticalOrganizations: "政治団体からの寄附",
  businessIncome: "機関紙誌の発行その他の事業による収入",
  loans: "借入金",
  grantsFromHeadquartersOrBranches: "本部又は支部から供与された交付金",
  other: "その他の収入",
};

export const POLITICAL_FUND_EXPENDITURE_LABELS: Record<keyof PoliticalFundExpenditureBreakdown, string> = {
  personnelExpenses: "人件費",
  utilityExpenses: "光熱水費",
  equipmentExpenses: "備品・消耗品費",
  officeExpenses: "事務所費",
  organizationActivityExpenses: "組織活動費",
  electionExpenses: "選挙関係費",
  publicationExpenses: "機関紙誌の発行その他の事業費",
  researchExpenses: "調査研究費",
  donationsAndGrantsPaid: "寄附・交付金",
  other: "その他の経費",
};
