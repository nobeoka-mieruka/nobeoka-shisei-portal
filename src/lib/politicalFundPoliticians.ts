/**
 * Phase309（TASK-231）：政治資金のページで使う「政治家」の一覧（ID→氏名・区分・プロフィールURL）。
 * 政治団体との結び付けはIDだけで行い、氏名はIDから引いた表示用の値としてだけ使う。
 */
import membersData from "../data/members.json";
import formerMembersData from "../data/formerMembers.json";
import archiveMemberProfilesData from "../data/archiveMemberProfiles.json";
import archiveMayorsData from "../data/archiveMayors.json";
import type { CouncilMember, FormerMember } from "../types";
import type { ArchiveMayor, ArchiveMemberProfile } from "../types/historicalArchive";

export type PoliticianRole = "current-member" | "former-member" | "current-mayor" | "former-mayor";

export const POLITICIAN_ROLE_LABELS: Record<PoliticianRole, string> = {
  "current-member": "現職市議",
  "former-member": "元市議",
  "current-mayor": "現職市長",
  "former-mayor": "元市長",
};

export interface PoliticianSummary {
  id: string;
  name: string;
  nameKana: string | null;
  role: PoliticianRole;
  isCurrent: boolean;
  isMayor: boolean;
  profileHref: string;
  /** 一般質問の一覧を議員で絞り込むURL（現職議員のみ）。 */
  questionsHref: string | null;
}

const members = membersData as CouncilMember[];
const formerMembers = formerMembersData as FormerMember[];
const archiveMemberProfiles = archiveMemberProfilesData as ArchiveMemberProfile[];
const archiveMayors = archiveMayorsData as ArchiveMayor[];

function buildPoliticians(): PoliticianSummary[] {
  const list: PoliticianSummary[] = [];
  for (const m of members) {
    list.push({
      id: m.id,
      name: m.name,
      nameKana: m.nameKana ?? null,
      role: "current-member",
      isCurrent: true,
      isMayor: false,
      profileHref: `/members/${m.id}`,
      questionsHref: `/questions?member=${m.id}`,
    });
  }
  for (const fm of formerMembers) {
    const profile = archiveMemberProfiles.find((p) => p.legacyFormerMemberId === fm.id);
    list.push({
      id: fm.id,
      name: fm.name,
      nameKana: fm.nameKana ?? null,
      role: "former-member",
      isCurrent: false,
      isMayor: false,
      profileHref: profile ? `/members/former/${profile.slug}` : "/members/former",
      questionsHref: null,
    });
  }
  for (const m of archiveMayors) {
    list.push({
      id: m.id,
      name: m.name,
      nameKana: m.nameKana ?? null,
      role: m.isCurrentMayor ? "current-mayor" : "former-mayor",
      isCurrent: m.isCurrentMayor,
      isMayor: true,
      profileHref: `/mayors/${m.slug}`,
      questionsHref: null,
    });
  }
  return list;
}

export const politicalFundPoliticians: PoliticianSummary[] = buildPoliticians();

export function getPolitician(id: string | null | undefined): PoliticianSummary | undefined {
  if (!id) return undefined;
  return politicalFundPoliticians.find((p) => p.id === id);
}
