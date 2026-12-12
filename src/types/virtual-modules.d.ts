/**
 * Phase294（TASK-216）：vite.config.ts の homeSummaryPlugin がビルド時に生成する仮想モジュール。
 * 中身は src/lib/homeSummary.ts の computeHomeSummary() の戻り値（JSON化したもの）。
 */
declare module "virtual:home-summary" {
  const summary: import("../lib/homeSummary").HomeSummary;
  export default summary;
}

/**
 * Phase302：vite.config.ts の questionsArchivePlugin がビルド時に生成する仮想モジュール。
 * 中身は src/lib/questionsArchive.ts の computeQuestionsArchive() の戻り値（JSON化したもの）。
 */
declare module "virtual:questions-archive" {
  const archive: import("../lib/questionsArchive").QuestionsArchiveSummary;
  export default archive;
}

/**
 * Phase302：キーワード検索用の本文（computeQuestionsArchiveSearchTexts()）。
 * i番目が virtual:questions-archive の speeches[i] に対応する。初回表示には使わず、遅延読み込みする。
 */
declare module "virtual:questions-archive-search" {
  const searchTexts: string[][];
  export default searchTexts;
}

/**
 * Phase303：vite.config.ts の memberDetailPlugin が生成する、議員ID → 議員別データの動的importの対応表。
 * 各議員のデータは src/lib/memberDetailData.ts の buildMemberDetailData(id) の戻り値（JSON化したもの）。
 */
/** TASK-272：vite.config.ts の politicalFundProfilePlugin が生成する、政治家ID → 本人分の政治資金データの動的importの対応表。 */
declare module "virtual:political-fund-profile-loaders" {
  const loaders: Record<string, () => Promise<{ default: import("../lib/politicalFundProfileCore").PoliticalFundDataset }>>;
  export default loaders;
}

/** TASK-272：vite.config.ts の councilActivityPagePlugin が生成する、議会活動の一覧の表示データ。 */
declare module "virtual:council-activity-page" {
  const data: import("../lib/councilActivityPageData").CouncilActivityPageData;
  export default data;
}

/** TASK-272：議員ID → 比較に使う活動記録の動的importの対応表。 */
declare module "virtual:council-activity-record-loaders" {
  const loaders: Record<string, () => Promise<{ default: import("../lib/councilActivityPageData").CouncilActivityRecordData }>>;
  export default loaders;
}

/** TASK-272：vite.config.ts の mayorSubmittedBillsPlugin が生成する、市長提出議案の件数と新しい順の5件。 */
declare module "virtual:mayor-submitted-bills" {
  const data: import("../lib/mayorSubmittedBillsSummary").MayorSubmittedBillsSummary;
  export default data;
}

declare module "virtual:member-detail-loaders" {
  const loaders: Record<string, () => Promise<{ default: import("../lib/memberDetailData").MemberDetailData }>>;
  export default loaders;
}

/** TASK-265・266：vite.config.ts の companyProfilePlugin が生成する、企業ID → 企業別データの動的importの対応表。 */
declare module "virtual:company-profile-loaders" {
  const loaders: Record<string, () => Promise<{ default: import("../lib/companyProfileData").CompanyProfileData }>>;
  export default loaders;
}

/** TASK-272：テーマ一覧（/themes）の集計（src/lib/themeAggregates.ts の computeThemeAggregates の戻り値）。 */
declare module "virtual:theme-aggregates" {
  const data: ReturnType<typeof import("../lib/councilSpeeches").aggregateSpeechesByTheme>;
  export default data;
}

/** TASK-272：元議員一覧の一般質問・発言の件数（プロフィールID → 件数）。 */
declare module "virtual:former-member-speech-counts" {
  const counts: Record<string, { questionCount: number; statementCount: number }>;
  export default counts;
}

/** TASK-272：執行部の答弁一覧（collectExecutiveAnswers の結果をビルド時に計算）。 */
declare module "virtual:executive-answers" {
  const entries: ReturnType<typeof import("../lib/councilSpeeches").collectExecutiveAnswers>;
  export default entries;
}

/** TASK-272：データ収録状況ページの、大きなデータを使う集計（ビルド時計算）。 */
declare module "virtual:data-status-heavy" {
  const data: import("../lib/dataStatusHeavy").DataStatusHeavy;
  export default data;
}

/** TASK-272：テーマ slug → テーマ別の一般質問（findSpeechesByThemeSlug の戻り値）の動的import。 */
declare module "virtual:theme-speeches-loaders" {
  const loaders: Record<string, () => Promise<{ default: import("../lib/councilSpeeches").ThemeSpeechMatch[] }>>;
  export default loaders;
}

/** 企業一覧（/companies）のデータ。 */
declare module "virtual:company-list" {
  const data: import("../lib/companyProfileData").CompanyListData;
  export default data;
}

/** TASK-272：議員ID → 一般質問・質疑の詳細ページ用の議員別データ（buildMemberSpeechDetail の戻り値）の動的import。 */
declare module "virtual:member-speech-detail-loaders" {
  const loaders: Record<string, () => Promise<{ default: import("../lib/memberSpeechDetailData").MemberSpeechDetailData }>>;
  export default loaders;
}

declare module "virtual:bill-detail-loaders" {
  import type { BillDetailSession } from "../lib/billDetailData";
  const loaders: Record<string, () => Promise<{ default: BillDetailSession }>>;
  export default loaders;
}

/** 入札結果（/bids）の初回表示用の集計。 */
declare module "virtual:bid-results-summary" {
  const data: ReturnType<typeof import("../lib/bidResultsData").buildBidResultsSummary>;
  export default data;
}

/** 入札結果の年度 → 年度ごとの全件の動的import。 */
declare module "virtual:bid-results-loaders" {
  const loaders: Record<string, () => Promise<{ default: import("../lib/bidResultsData").BidRecord[] }>>;
  export default loaders;
}

/** 監査結果（/audits）。 */
declare module "virtual:audit-reports" {
  const data: ReturnType<typeof import("../lib/auditReportsData").buildAuditReports>;
  export default data;
}

/** TASK-272：財政ページの年度データ（健全化判断比率の表示に使う項目だけ）。 */
declare module "virtual:finance-page-years" {
  const data: ReturnType<typeof import("../lib/financePageData").buildFinancePageYears>;
  export default data;
}
