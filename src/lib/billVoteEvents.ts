/**
 * 再議を含む議案の「採決の経過」（billVoteEvents.json）。
 *
 * 当初の議決・再議・原案の採決など、結果や採決日・採決方法が異なる採決を1件の議案レコードへ混ぜず、
 * 採決ごとの別の記録として扱う。議案レコード（billVotes.json）の result は公式の議案等審議結果の表記のまま残し、
 * その後の経過と最終的な結果は outcomes で別に持つ。
 *
 * 確認の段階：取得済みの会議録原文を2つのAIが独立に照合し一致した段階（multi-ai-collated）。人による確認ではない（humanVerifiedAt は null）。
 * 起立採決・異議の有無による採決では、会議録に議員ごとの賛否が記録されていないため individualVotes は null。
 */
import data from "../data/billVoteEvents.json";
import type { BillMemberVoteStatus } from "../types";

export type BillVoteEventKind = "amendment" | "remainder" | "reconsideration" | "original";

export interface BillVoteEventMemberVote {
  memberId: string;
  memberName: string;
  vote: Extract<BillMemberVoteStatus, "approve" | "oppose">;
}

export interface BillVoteEvent {
  id: string;
  billId: string;
  billNumber: string;
  billTitle: string;
  session: string;
  relatedBillId?: string;
  order: number;
  date: string;
  meetingId: string;
  meetingLabel: string;
  kind: BillVoteEventKind;
  subject: string;
  method: "起立" | "異議の有無" | "記名投票";
  result: string;
  resultDetail: string;
  requirement?: string;
  voteMeaning?: string;
  tally?: { present: number; totalVotes: number; yes: number; no: number; required: number };
  individualVotes: BillVoteEventMemberVote[] | null;
  individualVotesNote?: string;
  individualVotesInBillRecord?: boolean;
  sourceSpeechId: string;
  sourceUrl: string;
  verificationStage: "multi-ai-collated";
  collatedBy: "ai";
  verificationMethod: string;
  independentCheckFile: string;
  collatedAt: string;
  humanVerifiedAt: string | null;
}

export interface BillVoteOutcome {
  finalResult: string;
  finalDate: string;
  note: string;
}

interface BillVoteEventsData {
  description: string;
  generatedAt: string;
  outcomes: Record<string, BillVoteOutcome>;
  events: BillVoteEvent[];
}

const typed = data as BillVoteEventsData;

export const BILL_VOTE_EVENT_KIND_LABEL: Record<BillVoteEventKind, string> = {
  amendment: "修正案の採決",
  remainder: "修正部分を除く原案の採決",
  reconsideration: "再議の採決",
  original: "原案の採決",
};

/** AIによる原文照合の段階であることを示す表示文（人による確認済みとは書かない）。 */
export const BILL_VOTE_EVENT_STAGE_NOTE =
  "公式の会議録原文を、2つのAIがそれぞれ独立に読み取り、採決の順序・方法・結果・票数・議員ごとの賛否が一致したことを確かめた記録です（複数AIによる独立照合）。人による確認はまだ行っていません。正式な内容は会議録をご確認ください。";

export function billVoteEvents(): BillVoteEvent[] {
  return typed.events;
}

/** 議案の採決の経過（この議案の採決と、関連する再議の記録の両方）。採決日・順の昇順。 */
export function voteEventsForBill(billId: string): BillVoteEvent[] {
  return typed.events
    .filter((e) => e.billId === billId || e.relatedBillId === billId)
    .sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
}

export function voteOutcomeForBill(billId: string): BillVoteOutcome | null {
  return typed.outcomes[billId] ?? null;
}

/** 議員ごとの記名投票の記録（記名投票で氏名と賛否が会議録に記録された採決だけ）。新しい順。 */
export interface MemberRollCallEntry {
  eventId: string;
  billId: string;
  billNumber: string;
  billTitle: string;
  date: string;
  meetingLabel: string;
  subject: string;
  result: string;
  resultDetail: string;
  voteMeaning: string | null;
  vote: BillVoteEventMemberVote["vote"];
  sourceUrl: string;
}

export function rollCallsForMember(memberId: string): MemberRollCallEntry[] {
  const out: MemberRollCallEntry[] = [];
  for (const e of typed.events) {
    const v = e.individualVotes?.find((x) => x.memberId === memberId);
    if (!v) continue;
    out.push({
      eventId: e.id,
      billId: e.billId,
      billNumber: e.billNumber,
      billTitle: e.billTitle,
      date: e.date,
      meetingLabel: e.meetingLabel,
      subject: e.subject,
      result: e.result,
      resultDetail: e.resultDetail,
      voteMeaning: e.voteMeaning ?? null,
      vote: v.vote,
      sourceUrl: e.sourceUrl,
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
