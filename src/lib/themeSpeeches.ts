/**
 * テーマ詳細（/themes/:slug）の一般質問（TASK-272：大規模データの読み込みの軽量化）。
 * councilSpeechSummaries.json（約7MB）をテーマ詳細ページから読み込まないよう、テーマごとに該当する発言だけを
 * ビルド時に抽出し、仮想モジュール `virtual:theme-speeches:<slug>` に分ける（vite.config.ts の themeSpeechesPlugin）。
 * 抽出は従来と同じ findSpeechesByThemeSlug（表示は変わらない）。
 */
import councilSpeechSummariesData from "../data/councilSpeechSummaries.json";
import themesData from "../data/themes.json";
import type { CouncilSpeechSummaryData, Theme } from "../types";
import { findSpeechesByThemeSlug } from "./councilSpeeches";

export function themeSlugs(): string[] {
  return (themesData as Theme[]).map((t) => t.slug);
}

export function themeSpeechMatches(slug: string) {
  return findSpeechesByThemeSlug((councilSpeechSummariesData as CouncilSpeechSummaryData).members, slug);
}
