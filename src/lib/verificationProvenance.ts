/**
 * データの「確認の段階」の単一情報源（2026-12-08 夜間セッション2・優先2）。
 *
 * 機械的にPDFを読み取っただけのデータを「人が確認した」ように見せないため、次の8段階を区別する。
 * 日付も段階ごとに別の項目で持つ（取得日・抽出日・自動検証日・人による確認日を混同しない）。
 *
 * | 段階 | 意味 | 対応する日付 |
 * |---|---|---|
 * | source-awaited | 資料取得待ち（公式資料が未公表・未取得） | ― |
 * | source-retrieved | 原本取得済み（公式PDF等を取得しただけ） | 取得日（retrievedAt／自動取得の verifiedAt） |
 * | machine-extracted | 機械抽出済み（テキスト層から機械的に読み取り） | 抽出日（extractedAt） |
 * | ocr-processed | OCR処理済み（画像から文字認識） | OCR処理日 |
 * | auto-checked | 自動検証済み（形式・件数・既知の値との突き合わせを機械が通過） | 自動検証日（autoCheckedAt） |
 * | source-collated | 原本照合済み（原本の該当ページと値を1件ずつ照合した記録がある） | 照合日 |
 * | human-verified | 人による確認済み（人が内容を確認し、承認した記録がある） | 人による確認日（humanVerifiedAt） |
 * | unverified | 未確認（確認待ち・形式チェックを通らなかった等） | ― |
 *
 * 既存データの確認状態は根拠なく昇格・降格させない。この関数はデータを書き換えず、
 * 既に記録されている項目（extractionSource・verificationStatus・humanVerifiedAt 等）から段階を読み取るだけ。
 */
import type { BillVoteItem } from "../types";

export type VerificationStage =
  | "source-awaited"
  | "source-retrieved"
  | "machine-extracted"
  | "ocr-processed"
  | "auto-checked"
  | "source-collated"
  | "human-verified"
  | "unverified";

export const VERIFICATION_STAGE_LABEL: Record<VerificationStage, string> = {
  "source-awaited": "資料取得待ち",
  "source-retrieved": "原本取得済み",
  "machine-extracted": "機械抽出済み",
  "ocr-processed": "OCR処理済み",
  "auto-checked": "自動検証済み",
  "source-collated": "原本照合済み",
  "human-verified": "人による確認済み",
  unverified: "未確認",
};

export const VERIFICATION_STAGE_DESCRIPTION: Record<VerificationStage, string> = {
  "source-awaited": "公式資料がまだ公表されていないか、取得できていません。",
  "source-retrieved": "公式資料（原本）を取得しました。内容の読み取りはまだです。",
  "machine-extracted": "公式PDFの文字情報から機械的に読み取りました。人による原本照合はしていません。",
  "ocr-processed": "画像の公式資料を文字認識（OCR）で読み取りました。読み取り誤りの可能性があります。",
  "auto-checked":
    "公式PDFの文字情報から機械的に読み取り、議案番号・件名・議決結果・議決日の形式チェックを通過しました。人による原本照合はしていません。正式な内容は出典PDFをご確認ください。",
  "source-collated": "原本の該当ページと値を1件ずつ照合しました。",
  "human-verified": "人が公式資料と内容を確認しました。",
  unverified: "内容を確認中です。正式な内容は出典をご確認ください。",
};

/**
 * 議案データの確認の段階。
 * - humanVerifiedAt がある、または手入力（extractionSource が automatic 以外）→ 人による確認済み
 * - 自動抽出で verificationStatus が verified → 自動検証済み（形式チェックを通過しただけ）
 * - それ以外 → 未確認
 */
export function billVerificationStage(bill: Pick<BillVoteItem, "extractionSource" | "verificationStatus" | "humanVerifiedAt">): VerificationStage {
  if (bill.humanVerifiedAt) return "human-verified";
  const status = bill.verificationStatus ?? "verified";
  if (bill.extractionSource !== "automatic") return status === "verified" ? "human-verified" : "unverified";
  return status === "verified" ? "auto-checked" : "unverified";
}

/** 自動抽出のデータか（日付の見出しを「最終確認日」ではなく「最終処理日（自動）」にする）。 */
export function isMachineProcessedBill(bill: Pick<BillVoteItem, "extractionSource" | "humanVerifiedAt">): boolean {
  return bill.extractionSource === "automatic" && !bill.humanVerifiedAt;
}

/** 議案データの日付の見出し。自動抽出のデータでは lastVerified は人による確認日ではない。 */
export function billDateLabel(bill: Pick<BillVoteItem, "extractionSource" | "humanVerifiedAt">): string {
  return isMachineProcessedBill(bill) ? "最終処理日（自動）" : "最終確認日";
}

/** 議会資料（PDF）の日付の見出し。verificationStatus が「自動取得」の資料は、取得した日であって確認日ではない。 */
export function councilDocumentDateLabel(doc: { verificationStatus?: string }): string {
  return doc.verificationStatus === "自動取得" ? "公式サイトから自動取得した日" : "最終確認日";
}
