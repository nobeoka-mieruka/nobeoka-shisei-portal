/**
 * 企業マスターの表示用ラベル（TASK-265・266）。データを読み込まない軽いモジュール
 * （画面から companyProfileData.ts＝明細JSONを読み込むビルド時専用モジュールを参照しないため）。
 */
export type CompanyVerificationStatus = "confirmed" | "unconfirmed" | "needs_review";

export const COMPANY_VERIFICATION_LABELS: Record<CompanyVerificationStatus, string> = {
  confirmed: "法人番号を確認済み",
  unconfirmed: "法人番号は未確認",
  needs_review: "法人番号の候補あり（要確認）",
};
