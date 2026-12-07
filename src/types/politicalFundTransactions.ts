/**
 * 政治資金収支報告書の明細（寄附の内訳・借入金・支出の内訳）1行分の型。
 * データ本体は src/data/politicalFundTransactions.json。
 *
 * 【個人情報の方針】個人の寄附者・支出先は氏名・住所・職業を保持しない（counterpartyKind=individual）。
 * 法人格や団体名から組織であると確認できない相手先（屋号等）も名称を保持しない（counterpartyKind=unclassified）。
 */

export type PoliticalFundTransactionDirection = "income" | "expenditure";

/** 収入の区分（収支報告書の様式の区分名）。 */
export type PoliticalFundIncomeCategory =
  | "寄附（個人）"
  | "寄附（法人その他の団体）"
  | "寄附（政治団体）"
  | "個人の負担する党費又は会費"
  | "政治資金パーティー"
  | "機関紙誌の発行その他の事業による収入"
  | "借入金"
  | "本部又は支部から供与された交付金"
  | "その他の収入";

/** 支出の費目（収支報告書の様式の費目名）。 */
export type PoliticalFundExpenditureCategory =
  | "人件費"
  | "光熱水費"
  | "備品・消耗品費"
  | "事務所費"
  | "組織活動費"
  | "選挙関係費"
  | "機関紙誌の発行その他の事業費"
  | "調査研究費"
  | "寄附・交付金"
  | "その他の経費";

export type PoliticalFundCounterpartyKind =
  | "corporation"
  | "political_group"
  | "public_body"
  | "organization"
  | "individual"
  | "unclassified"
  | "unknown";

export type PoliticalFundExtractionMethod = "text" | "ocr" | "visual";
export type PoliticalFundVerificationStatus = "verified" | "unverified";
export type PoliticalFundCorrectionStatus = "original" | "corrected" | "superseded";

export interface PoliticalFundTransaction {
  id: string;
  reportId: string;
  organizationId: string;
  /** relatedMemberId と politicalFundSurveyStatus.organizationLinks からIDだけで導いた政治家ID。 */
  relatedPoliticianIds: string[];
  /** 対象年（西暦）。 */
  fiscalYear: number;
  direction: PoliticalFundTransactionDirection;
  incomeCategory: PoliticalFundIncomeCategory | null;
  expenditureCategory: PoliticalFundExpenditureCategory | null;
  /** 費目の内訳区分（例：宣伝事業費、機関紙誌の発行事業費）。 */
  expenditureSubcategory: string | null;
  counterpartyKind: PoliticalFundCounterpartyKind;
  /** 名称を掲載しない相手先の表示用ラベル（「個人（氏名非掲載）」等）。名称がある場合はnull。 */
  counterpartyLabel: string | null;
  /** 報告書の記載どおりの名称。個人・unclassified・unknown は null。 */
  counterpartyNameOriginal: string | null;
  counterpartyNameNormalized: string | null;
  counterpartyAliases: string[];
  /** 法人番号。国税庁法人番号公表サイトで名称と所在地が一意に一致した場合のみ。 */
  corporateNumber: string | null;
  /** 金額（円、整数）。 */
  amount: number;
  /** ISO日付。判読できない場合はnull。 */
  date: string | null;
  /** 支出の目的。 */
  purpose: string | null;
  sourceUrl: string;
  /** PDFのページ番号（1始まり）。 */
  pageNumber: number;
  extractionMethod: PoliticalFundExtractionMethod;
  /** OCRの信頼度（0〜1）。WinRT OCRは信頼度を返さないため通常null。 */
  ocrConfidence: number | null;
  verificationStatus: PoliticalFundVerificationStatus;
  verifiedAt: string | null;
  correctionStatus: PoliticalFundCorrectionStatus;
  /** 当サイト収録の政治団体同士の資金移動の場合、相手の団体ID（重複計上防止用）。 */
  interGroupTransferWith: string | null;
  notes: string | null;
}

/**
 * processed：報告書PDFの明細を抽出済み。no-activity：収支0円。not-processed：未処理。
 * summary-income-only：報告書PDFは未処理だが、県の公式「収支報告書の要旨」の寄附者一覧から収入（寄附）だけを抽出済み
 * （支出の相手先は要旨に載らないため未抽出）。
 */
export type PoliticalFundTransactionCoverageStatus = "processed" | "no-activity" | "not-processed" | "summary-income-only";

export interface PoliticalFundTransactionCoverage {
  reportId: string;
  organizationId: string;
  fiscalYear: number | null;
  status: PoliticalFundTransactionCoverageStatus;
  pdfPageCount: number | null;
  itemizedLineCount: number | null;
  note: string | null;
}

export interface PoliticalFundTransactionsFile {
  _comment: string;
  schemaVersion: number;
  verifiedAt: string;
  targetFiscalYears: number[];
  itemizationThresholds: Record<string, string>;
  coverage: PoliticalFundTransactionCoverage[];
  transactions: PoliticalFundTransaction[];
}
