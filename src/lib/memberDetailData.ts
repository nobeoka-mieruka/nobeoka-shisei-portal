/**
 * Phase303（議員詳細ページ高速化）：/members/:id に表示する議員1名分のデータを、ビルド時に算出する。
 *
 * 【なぜ分けたか】
 * 以前の MemberDetailPage は、議員1名分を表示するために全議員分の councilSpeechSummaries.json（約4.7MB）・
 * billVotes.json（約2.9MB）・議会活動の算定用データ・SEO導出用データ（seoDetail）等、合計約10MBの
 * JavaScriptを読み込み、ブラウザ上で絞り込み・集計していた。
 *
 * このモジュールはブラウザへは送らない。vite.config.ts の memberDetailPlugin がビルド時
 * （および開発サーバー起動時）にNode上で buildMemberDetailData(id) を議員ごとに実行し、結果だけを
 * 議員別の仮想モジュール `virtual:member-detail:<id>` として埋め込む。ページは開いた議員の分だけを読み込む。
 * 算出に使う関数・入力データは以前ページ内で実行していたものと同一で、表示内容（件数・一覧・グラフ・
 * 活動プロフィール）は変わらない。表示しない項目（他議員の賛否、答弁要約の本文など）だけを省いている。
 * クライアント用ビルドとプリレンダリング用SSRビルドの両方が同じ仮想モジュールを使うため、
 * プリレンダリング済みHTMLとハイドレーション時の値も一致する。
 *
 * 注意：今日の日付に依存する表示（会期の開催予定／開催中など）はここで確定させない。
 * ページ側でハイドレーション後に算出する（従来どおり）。
 */
import membersData from "../data/members.json";
import formerMembersData from "../data/formerMembers.json";
import archiveMemberProfilesData from "../data/archiveMemberProfiles.json";
import archiveMemberTermsData from "../data/archiveMemberTerms.json";
import generalQuestionsData from "../data/generalQuestions.json";
import billVotesData from "../data/billVotes.json";
import billProposalRolesData from "../data/billProposalRoles.json";
import councilSpeechSummariesData from "../data/councilSpeechSummaries.json";
import memberSpeechAnalysisData from "../data/memberSpeechAnalysis.json";
import councilSessionsData from "../data/councilSessions.json";
import citySpecialPostsData from "../data/citySpecialPosts.json";
import type {
  BillVoteItem,
  BillVoteMemberEntry,
  CitySpecialPost,
  CouncilMember,
  CouncilMemberSpeechRecord,
  CouncilSession,
  CouncilSpeech,
  CouncilSpeechSummaryData,
  FormerMember,
  GeneralQuestionItem,
  MemberSpeechAnalysis,
  MemberSpeechAnalysisData,
} from "../types";
import type { ArchiveMemberProfile, ArchiveMemberTerm } from "../types/historicalArchive";
import { getCommitteeByName } from "./committees";
import {
  aggregateMemberTopics,
  aggregateYearlySpeechCounts,
  archiveCoverageRangeLabel,
  councilSpeechCoverage,
  findMemberSpeechAnalysis,
  findMemberSpeechRecord,
  isArchiveSpeech,
  publicSpeeches,
  type TopicAggregate,
  type YearlySpeechCount,
} from "./councilSpeeches";
import { scheduledQuestionSessions, type ScheduledQuestionSession } from "./generalQuestionStats";
import { buildCouncilActivityProfile } from "./councilActivityProfile";
import type { CouncilActivityAxis } from "./councilActivityProfileShared";
import {
  activityTargetPeriodLabel,
  debateTargetPeriodLabel,
  getMemberActivityRecord,
} from "./councilActivityBarometer";
import type { CouncilActivityRecord } from "./councilActivityRecord";
import { publicBills } from "./billVotes";
import { relatedRecordsIndex } from "./relatedRecords";
import { electionResultsForPerson, formatElectionDate } from "./elections";
import { formatJapaneseDate } from "../config/site";
import { getSeoForPath } from "./seoDetail";
import type { SeoResult } from "./seo";

/** 議員詳細に表示する発言（一般質問・質疑）1件分。一覧・年表・テーマ絞り込みに使う項目だけを持つ。 */
export type MemberDetailSpeech = Pick<
  CouncilSpeech,
  "id" | "sessionId" | "date" | "meetingType" | "speechType" | "summaryStatus" | "topics" | "shortSummary"
> & {
  /** 同じ質問の一般質問ページ（relatedRecordsIndex.speechToQuestion）。無い場合は null。 */
  relatedQuestionId: string | null;
};

/** 議案・表決履歴1件分。memberVotes はこの議員の分だけを持つ（他議員の賛否はこのページでは表示しない）。 */
export type MemberDetailBillVote = Pick<
  BillVoteItem,
  "id" | "fiscalYear" | "category" | "votingDate" | "session" | "billNumber" | "billTitle" | "result" | "memberVoteRecordedDate"
> & { memberVotes: BillVoteMemberEntry[] };

/** 会議録で提出者と確認できた議員提出議案（billProposalRoles.json、verifiedのみ）。 */
export interface MemberDetailBillProposalRole {
  recordId: string;
  billId: string;
  recordType: string;
  personId: string;
  role: string;
  date: string;
  verificationStatus: string;
}

export interface CurrentMemberDetailData {
  kind: "member";
  id: string;
  /** seoDetail の getSeoForPath(`/members/${id}`) の結果（プリレンダリングと同じ導出）。 */
  seo: SeoResult;
  /** 質問通告書ベースの一般質問（generalQuestions.json、この議員分を新しい順）。 */
  memberQuestions: GeneralQuestionItem[];
  /** 上記の質問が属する会期の集計（scheduledQuestionSessions。全議員分の質問から算出した値）。 */
  questionSessionsByName: Record<string, ScheduledQuestionSession>;
  memberSpecialPosts: CitySpecialPost[];
  speechRecord: Pick<
    CouncilMemberSpeechRecord,
    "analyzedSessionCount" | "sessionsWithSpeechCount" | "sessionsWithoutSpeechCount" | "unfetchedSessionCount" | "lastAnalyzedAt"
  > | null;
  publishedMemberSpeeches: MemberDetailSpeech[];
  /** 旧任期以前のアーカイブ発言を含むか（isArchiveSpeech）。 */
  hasArchiveSpeech: boolean;
  topicAggregates: TopicAggregate[];
  yearlyCounts: YearlySpeechCount[];
  memberAnalysis: MemberSpeechAnalysis | null;
  /** この議員の個人別表決が記録された議案（議決日の新しい順）。 */
  memberAllBillVotes: MemberDetailBillVote[];
  memberArchiveTerms: ArchiveMemberTerm[];
  /** 立候補した選挙。dateLabel は以前ページで表示していた式（年月精度なら formatElectionDate）で算出済み。 */
  memberElections: { id: string; dateLabel: string; electionName: string }[];
  submittedBills: { role: MemberDetailBillProposalRole; bill: { id: string; billTitle: string } }[];
  activityRecord: CouncilActivityRecord;
  activityProfile: CouncilActivityAxis[];
  activityTargetPeriodLabel: string;
  /** 所属委員会名 → 委員会ID（committees.json で一致したものだけ）。 */
  committeeIdsByName: Record<string, string>;
  /** 旧任期以前アーカイブの収録範囲（全議員分の発言から算出）。 */
  archiveRangeLabel: string | null;
}

export interface FormerMemberDetailData {
  kind: "former";
  id: string;
  seo: SeoResult;
  formerMember: FormerMember;
  formerSpeeches: (Pick<CouncilSpeech, "id" | "sessionId" | "date" | "speechType"> & { sessionTitle: string })[];
}

export type MemberDetailData = CurrentMemberDetailData | FormerMemberDetailData;

const members = membersData as CouncilMember[];
const formerMembers = formerMembersData as FormerMember[];

/** 議員別データを生成するID（現職議員と、/members/:id で表示する元議員）。 */
export function memberDetailIds(): string[] {
  const ids = [...members.map((m) => m.id), ...formerMembers.map((m) => m.id)];
  return [...new Set(ids)];
}

function toSpeech(s: CouncilSpeech): MemberDetailSpeech {
  const out: MemberDetailSpeech = {
    id: s.id,
    sessionId: s.sessionId,
    date: s.date,
    meetingType: s.meetingType,
    speechType: s.speechType,
    summaryStatus: s.summaryStatus,
    topics: s.topics,
    relatedQuestionId: relatedRecordsIndex.speechToQuestion[s.id]?.questionId ?? null,
  };
  if (s.shortSummary !== undefined) out.shortSummary = s.shortSummary;
  return out;
}

export function buildMemberDetailData(id: string): MemberDetailData {
  const archiveMemberProfiles = archiveMemberProfilesData as ArchiveMemberProfile[];
  const archiveMemberTerms = archiveMemberTermsData as ArchiveMemberTerm[];
  const councilSessions = councilSessionsData as CouncilSession[];
  const generalQuestions = generalQuestionsData as GeneralQuestionItem[];
  const speechSummaryData = councilSpeechSummariesData as CouncilSpeechSummaryData;
  const seo = getSeoForPath(`/members/${id}`);

  const member = members.find((m) => m.id === id);
  if (!member) {
    const formerMember = formerMembers.find((m) => m.id === id);
    if (!formerMember) throw new Error(`[memberDetailData] 議員ID ${id} が members.json・formerMembers.json にありません`);
    const formerSpeeches = publicSpeeches(findMemberSpeechRecord(speechSummaryData.members, formerMember.id)).map((s) => ({
      id: s.id,
      sessionId: s.sessionId,
      date: s.date,
      speechType: s.speechType,
      sessionTitle: councilSessions.find((cs) => cs.id === s.sessionId)?.title ?? s.sessionId,
    }));
    return { kind: "former", id, seo, formerMember, formerSpeeches };
  }

  // Phase221：会期の状態は、質問1件の予定日ではなく会期全体の日程から判定する
  // （一般質問一覧・質問詳細と同じ集計関数を、全議員分の質問に対して使う）。
  const scheduledSessionByName = new Map(scheduledQuestionSessions(generalQuestions).map((s) => [s.sessionName, s]));
  const memberQuestions = generalQuestions
    .filter((q) => q.memberId === member.id)
    .sort((a, b) => b.questionDate.localeCompare(a.questionDate));
  const questionSessionsByName: Record<string, ScheduledQuestionSession> = {};
  for (const q of memberQuestions) {
    const session = scheduledSessionByName.get(q.sessionName);
    if (session) questionSessionsByName[q.sessionName] = session;
  }

  const speechRecord = findMemberSpeechRecord(speechSummaryData.members, member.id);
  const published = publicSpeeches(speechRecord);
  // councilSessions.jsonは既に「現在の議員任期（令和5年5月〜）」の会期のみを収録しているため、
  // 収録対象期間（councilSpeechPeriod.from）より前の会期は構造上含まれていない。
  const allSessionIdsInPeriod = councilSessions.map((s) => s.id);

  const billVotes = publicBills(billVotesData as BillVoteItem[]);
  const publicBillVoteById = new Map(billVotes.map((b) => [b.id, b]));
  const memberAllBillVotes: MemberDetailBillVote[] = billVotes
    .filter((b) => b.memberVotes.some((v) => v.memberId === member.id))
    .sort((a, b) => (b.votingDate ?? "").localeCompare(a.votingDate ?? ""))
    .map((b) => {
      const out: MemberDetailBillVote = {
        id: b.id,
        fiscalYear: b.fiscalYear,
        votingDate: b.votingDate,
        session: b.session,
        billNumber: b.billNumber,
        billTitle: b.billTitle,
        result: b.result,
        memberVotes: b.memberVotes.filter((v) => v.memberId === member.id),
      };
      if (b.category !== undefined) out.category = b.category;
      if (b.memberVoteRecordedDate !== undefined) out.memberVoteRecordedDate = b.memberVoteRecordedDate;
      return out;
    });

  const billProposalRoles = (billProposalRolesData as { roles: MemberDetailBillProposalRole[] }).roles;
  const submittedBills = billProposalRoles
    .filter((r) => r.personId === member.id && r.role === "submitter" && r.verificationStatus === "verified")
    .flatMap((r) => {
      const bill = publicBillVoteById.get(r.billId);
      return bill ? [{ role: r, bill: { id: bill.id, billTitle: bill.billTitle } }] : [];
    });

  const memberArchiveProfile = archiveMemberProfiles.find((p) => p.legacyMemberId === member.id);
  const memberArchiveTerms = memberArchiveProfile
    ? archiveMemberTerms
        .filter((t) => t.memberProfileId === memberArchiveProfile.id)
        .sort((a, b) => b.termStart.localeCompare(a.termStart))
    : [];

  const memberElections = electionResultsForPerson(member.id).map((e) => ({
    id: e.id,
    dateLabel: e.electionDatePrecision === "month" ? formatElectionDate(e) : formatJapaneseDate(e.electionDate),
    electionName: e.electionName,
  }));

  // 公開記録による議会活動。値は councilActivityBarometer の getMemberActivityRecord を唯一の情報源とする。
  const activityRecord = getMemberActivityRecord(member);
  const activityProfile = buildCouncilActivityProfile(
    member,
    activityRecord,
    activityTargetPeriodLabel(),
    members.length,
    debateTargetPeriodLabel(),
  );

  const committeeIdsByName: Record<string, string> = {};
  for (const name of member.committees) {
    const matched = getCommitteeByName(name);
    if (matched) committeeIdsByName[name] = matched.id;
  }

  const speechRecordSummary = speechRecord
    ? {
        analyzedSessionCount: speechRecord.analyzedSessionCount,
        sessionsWithSpeechCount: speechRecord.sessionsWithSpeechCount,
        sessionsWithoutSpeechCount: speechRecord.sessionsWithoutSpeechCount,
        unfetchedSessionCount: speechRecord.unfetchedSessionCount,
        lastAnalyzedAt: speechRecord.lastAnalyzedAt,
      }
    : null;

  return {
    kind: "member",
    id,
    seo,
    memberQuestions,
    questionSessionsByName,
    memberSpecialPosts: (citySpecialPostsData as CitySpecialPost[]).filter((p) => p.relatedMemberId === member.id),
    speechRecord: speechRecordSummary,
    publishedMemberSpeeches: published.map(toSpeech),
    hasArchiveSpeech: published.some(isArchiveSpeech),
    topicAggregates: aggregateMemberTopics(published),
    yearlyCounts: aggregateYearlySpeechCounts(published, allSessionIdsInPeriod),
    memberAnalysis:
      findMemberSpeechAnalysis((memberSpeechAnalysisData as MemberSpeechAnalysisData).members, member.id) ?? null,
    memberAllBillVotes,
    memberArchiveTerms,
    memberElections,
    submittedBills,
    activityRecord,
    activityProfile,
    activityTargetPeriodLabel: activityTargetPeriodLabel(),
    committeeIdsByName,
    archiveRangeLabel: archiveCoverageRangeLabel(councilSpeechCoverage(speechSummaryData.members, councilSessions)),
  };
}
