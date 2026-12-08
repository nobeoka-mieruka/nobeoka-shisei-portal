/**
 * 執行部の答弁一覧（/executive-answers）の一覧データ（TASK-272：大規模データの読み込みの軽量化）。
 * ページが councilSpeechSummaries.json（約5.2MB）全体を読み込まないよう、従来と同じ collectExecutiveAnswers の結果だけを
 * ビルド時に計算して仮想モジュール `virtual:executive-answers` に埋め込む（vite.config.ts の executiveAnswersPlugin）。
 */
import councilSpeechSummariesData from "../data/councilSpeechSummaries.json";
import type { CouncilSpeechSummaryData } from "../types";
import { collectExecutiveAnswers } from "./councilSpeeches";

export function computeExecutiveAnswers() {
  return collectExecutiveAnswers((councilSpeechSummariesData as CouncilSpeechSummaryData).members);
}
