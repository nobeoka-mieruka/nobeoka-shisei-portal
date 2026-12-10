/** 本会議の討論（councilDebateSpeeches.json）を議員ページ・議案ページで使うための読み出し。 */
import debateData from "../data/councilDebateSpeeches.json";
import aiDebateData from "../data/councilDebatesAiVerified.json";

export interface DebateRecord {
  id: string;
  meetingFileName?: string;
  meetingDate: string | null;
  meetingTitle: string | null;
  agendaTitle: string;
  memberId: string | null;
  formerMemberId: string | null;
  speakerName: string;
  stance: "for" | "against" | "mixed" | "unclear";
  stanceBasis: string | null;
  stanceTarget: "bill" | "original" | "amendment" | "both" | "unspecified";
  sourceUrl: string;
  agendaBillId?: string | null;
  agendaIsGroup?: boolean;
}

const debates = (debateData as { speeches: DebateRecord[] }).speeches;

export const DEBATE_STANCE_LABEL: Record<DebateRecord["stance"], string> = {
  for: "賛成の立場",
  against: "反対の立場",
  mixed: "一部賛成・一部反対",
  unclear: "立場は本文から特定できず",
};
export const DEBATE_TARGET_LABEL: Record<DebateRecord["stanceTarget"], string> = {
  bill: "",
  original: "（原案に対して）",
  amendment: "（修正案に対して）",
  both: "（原案と修正案で立場が異なる）",
  unspecified: "（原案・修正案のどちらに対してかは本文から特定できず）",
};

/** 確認済みの討論すべて（会議日の新しい順）。 */
export function debatesForAll(): DebateRecord[] {
  return [...debates].sort((a, b) => (b.meetingDate ?? "").localeCompare(a.meetingDate ?? ""));
}

export function debatesForPerson(personId: string): DebateRecord[] {
  return debates
    .filter((d) => d.memberId === personId || d.formerMemberId === personId)
    .sort((a, b) => (b.meetingDate ?? "").localeCompare(a.meetingDate ?? ""));
}

export function debatesForBill(billId: string): DebateRecord[] {
  return debates.filter((d) => d.agendaBillId === billId).sort((a, b) => (a.meetingDate ?? "").localeCompare(b.meetingDate ?? ""));
}

export const DEBATE_SCOPE_NOTE =
  "討論は、採決の前に議員が賛成・反対の理由を述べる発言です。討論での立場は本人の発言から読み取れたものだけを載せており、実際の採決での賛否とは別のものです（討論をしたことから採決での賛否を推測していません）。件数は議員活動の評価ではありません。";

/** 複数AI独立照合で立場が一致した討論（既存の確認済み43件とは別。人による確認ではない）。 */

export interface AiVerifiedDebate {
  id: string;
  speechId: string;
  meetingFileName: string;
  meetingDate: string;
  speakerName: string;
  personId: string | null;
  stance: "for" | "against" | "mixed";
  targetBills: string[];
  targetKind: string | null;
  declarationQuote: string;
  sourceUrl: string;
  verificationStage: "multi-ai-collated";
  verificationMethod: string;
  collatedAt: string;
  humanVerifiedAt: null;
}

export const aiVerifiedDebates = (aiDebateData as unknown as { debates: AiVerifiedDebate[] }).debates;

export function aiDebatesForPerson(personId: string): AiVerifiedDebate[] {
  return aiVerifiedDebates.filter((d) => d.personId === personId).sort((a, b) => b.meetingDate.localeCompare(a.meetingDate));
}

export const AI_DEBATE_STAGE_NOTE =
  "この欄の討論は、公式の会議録原文を2つのAIがそれぞれ独立に読み取り、本人が述べた立場が一致したものです（複数AIによる独立照合。人による確認はまだです）。立場は本人の発言から読み取れた範囲で、実際の採決での賛否ではありません。";
