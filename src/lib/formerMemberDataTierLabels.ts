/**
 * 元議員の「資料充足レベル」の表示用ラベル（データを読み込まない軽いモジュール）。
 * TASK-272：データ収録状況ページが formerMemberActivity.ts（billVotes.json・councilSpeechSummaries.json を読み込む）を
 * ラベルのためだけに読み込まないよう分離した。formerMemberActivity.ts からも同じものを再エクスポートする。
 */
export type FormerMemberDataTier = "A" | "B" | "C" | "D";

/** 市民向けの短いラベル。「評価ランク」と誤認されないよう「資料充足レベル」の語を用いる。 */
export const FORMER_MEMBER_DATA_TIER_LABELS: Record<FormerMemberDataTier, string> = {
  A: "資料充足レベルA",
  B: "資料充足レベルB",
  C: "資料充足レベルC",
  D: "資料充足レベルD",
};

/** 各レベルの意味を説明する市民向けの1文。 */
export const FORMER_MEMBER_DATA_TIER_DESCRIPTIONS: Record<FormerMemberDataTier, string> = {
  A: "選挙・任期・議会活動（一般質問・議会内発言・賛否・委員会所属・議案提出等）を複数領域の一次資料で確認できています。",
  B: "選挙に加え、正式な任期、または複数種別の議会活動のいずれかを一次資料で確認できています。",
  C: "選挙記録を中心に、議会活動の記録は一部（1種別のみ）確認できています。",
  D: "人物の存在・当選等のみ確認でき、任期・議会活動の資料はまだ収録できていません。",
};

/** 画面上に必ず表示する、評価ではない旨の注記文。 */
export const FORMER_MEMBER_DATA_TIER_DISCLAIMER =
  "この区分は人物への評価ではなく、当サイトで確認できている公開資料の充足状況を示します。年代が古い元議員ほど公開資料そのものが少ないため、レベルが低いことは議員活動が少なかったことを意味しません。";
