/**
 * 元議員一覧（/members/former）の一般質問・発言の件数（TASK-272：大規模データの読み込みの軽量化）。
 * 一覧は件数しか表示しないため、councilSpeechSummaries.json（約5.2MB）を読み込まず、従来と同じ speechesForProfile で
 * 数えた結果だけをビルド時に計算して仮想モジュール `virtual:former-member-speech-counts` に埋め込む。
 */
import archiveMemberProfilesData from "../data/archiveMemberProfiles.json";
import councilSpeechSummariesData from "../data/councilSpeechSummaries.json";
import type { CouncilSpeechSummaryData } from "../types";
import type { ArchiveMemberProfile } from "../types/historicalArchive";
import { speechesForProfile } from "./archiveMembers";

export function computeFormerMemberSpeechCounts(): Record<string, { questionCount: number; statementCount: number }> {
  const out: Record<string, { questionCount: number; statementCount: number }> = {};
  for (const profile of archiveMemberProfilesData as ArchiveMemberProfile[]) {
    const speeches = speechesForProfile(profile, councilSpeechSummariesData as CouncilSpeechSummaryData);
    out[profile.id] = { questionCount: speeches.length, statementCount: speeches.reduce((sum, s) => sum + s.questionItems.length, 0) };
  }
  return out;
}
