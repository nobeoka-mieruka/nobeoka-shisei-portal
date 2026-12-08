/**
 * テーマ一覧（/themes）の集計（TASK-272：大規模データの読み込みの軽量化）。
 * 一般質問の要約データ councilSpeechSummaries.json（約7MB）をテーマ一覧ページから読み込まないよう、
 * テーマごとの会期・議員・発言のID一覧だけをビルド時に計算し、仮想モジュール `virtual:theme-aggregates` として埋め込む
 * （vite.config.ts の themeAggregatesPlugin）。計算は従来と同じ aggregateSpeechesByTheme（表示は変わらない）。
 */
import councilSpeechSummariesData from "../data/councilSpeechSummaries.json";
import type { CouncilSpeechSummaryData } from "../types";
import { aggregateSpeechesByTheme } from "./councilSpeeches";

export function computeThemeAggregates() {
  return aggregateSpeechesByTheme((councilSpeechSummariesData as CouncilSpeechSummaryData).members);
}
