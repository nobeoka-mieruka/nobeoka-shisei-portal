/**
 * 一般質問・質疑の詳細ページ（/members/:memberId/questions/:speechId）のデータ（TASK-272：大規模データの読み込みの軽量化）。
 * councilSpeechSummaries.json（約7MB）をこのページから読み込まないよう、議員ごとに公開済みの質問・質疑だけを
 * ビルド時に抽出し、仮想モジュール `virtual:member-speech-detail:<memberId>` に分ける（vite.config.ts の memberSpeechDetailPlugin）。
 * 抽出は従来と同じ findMemberOrFormerLink・findPublishedSpeech（表示は変わらない）。
 */
import membersData from "../data/members.json";
import formerMembersData from "../data/formerMembers.json";
import archiveMemberProfilesData from "../data/archiveMemberProfiles.json";
import councilSessionsData from "../data/councilSessions.json";
import councilSpeechSummariesData from "../data/councilSpeechSummaries.json";
import type { CouncilMember, CouncilSession, CouncilSpeech, CouncilSpeechSummaryData, FormerMember } from "../types";
import type { ArchiveMemberProfile } from "../types/historicalArchive";
import {
  archiveCoverageRangeLabel,
  councilSpeechCoverage,
  findMemberOrFormerLink,
  findMemberSpeechRecord,
  findPublishedSpeech,
  isArchiveSpeech,
  type MemberOrFormerLink,
} from "./councilSpeeches";

export interface MemberSpeechDetailEntry {
  speech: CouncilSpeech;
  sessionTitle: string | null;
  isArchive: boolean;
}

export interface MemberSpeechDetailData {
  member: MemberOrFormerLink;
  /** 旧任期以前のアーカイブの収録範囲（全議員共通） */
  archiveRangeLabel: string | null;
  /** speechId → 公開済みの質問・質疑 */
  speeches: Record<string, MemberSpeechDetailEntry>;
}

const members = membersData as CouncilMember[];
const formerMembers = formerMembersData as FormerMember[];
const archiveMemberProfiles = archiveMemberProfilesData as ArchiveMemberProfile[];
const councilSessions = councilSessionsData as CouncilSession[];
const speechSummaryData = councilSpeechSummariesData as CouncilSpeechSummaryData;

/** 詳細ページを持ちうる議員ID（現職・元職。従来どおり findMemberOrFormerLink で解決できるもの）。 */
export function memberSpeechDetailIds(): string[] {
  const ids = [...members.map((m) => m.id), ...formerMembers.map((m) => m.id)];
  return [...new Set(ids)].filter((id) => findMemberOrFormerLink(id, members, formerMembers, archiveMemberProfiles));
}

export function buildMemberSpeechDetail(memberId: string): MemberSpeechDetailData {
  const member = findMemberOrFormerLink(memberId, members, formerMembers, archiveMemberProfiles);
  if (!member) throw new Error(`unknown member ${memberId}`);
  const record = findMemberSpeechRecord(speechSummaryData.members, member.id);
  const speeches: Record<string, MemberSpeechDetailEntry> = {};
  for (const s of record?.speeches ?? []) {
    const speech = findPublishedSpeech(speechSummaryData, member.id, s.id);
    if (!speech || speeches[speech.id]) continue;
    speeches[speech.id] = {
      speech,
      sessionTitle: councilSessions.find((c) => c.id === speech.sessionId)?.title ?? null,
      isArchive: isArchiveSpeech(speech),
    };
  }
  return {
    member,
    archiveRangeLabel: archiveCoverageRangeLabel(councilSpeechCoverage(speechSummaryData.members, councilSessions)),
    speeches,
  };
}
