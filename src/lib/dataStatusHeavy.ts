/**
 * データ収録状況ページ（/data-status）の集計のうち、大きなデータ（billVotes.json 約2.9MB・
 * councilSpeechSummaries.json 約5.2MB）を必要とするもの（TASK-272）。
 * ビルド時に計算して仮想モジュール `virtual:data-status-heavy` に埋め込む（vite.config.ts の dataStatusHeavyPlugin）。
 * 集計関数は従来と同じ共通関数を呼ぶだけで、値は変わらない。
 */
import billVotesData from "../data/billVotes.json";
import committeesData from "../data/committees.json";
import councilSessionsData from "../data/councilSessions.json";
import councilSpeechSummariesData from "../data/councilSpeechSummaries.json";
import generalQuestionsData from "../data/generalQuestions.json";
import type { BillVoteItem, Committee, CouncilSpeechSummaryData, GeneralQuestionItem } from "../types";
import { countBillsWithKnownProposerType, summarizeVoteClassification } from "./billVotes";
import { getBillExplanationLevel } from "./billSummaryQuality";
import { latestCommitteeRosterAsOf } from "./committees";
import { getAllCurrentMemberActivity, getEvidenceAvailabilitySummary, metricByKey } from "./councilActivityBarometer";
import { allPublicSpeeches, archiveCoverageRangeLabel, councilSpeechCoverage, questionLikeSpeeches } from "./councilSpeeches";
import { getAllFormerMembers } from "./formerMemberActivity";
import { calculateGeneralQuestionStats } from "./generalQuestionStats";
import { getPeopleDataStatus } from "./people";

export function computeDataStatusHeavy() {
  const billVotes = billVotesData as BillVoteItem[];
  const speechSummaryData = councilSpeechSummariesData as CouncilSpeechSummaryData;
  const activityEntries = getAllCurrentMemberActivity();
  const countWithCompleteMetric = (key: string) =>
    activityEntries.filter((e) => metricByKey(e.metrics, key)?.dataStatus === "complete").length;
  return {
    questionArchiveRangeLabel: archiveCoverageRangeLabel(
      councilSpeechCoverage(speechSummaryData.members, councilSessionsData as { id: string; title: string }[]),
    ),
    billCount: billVotes.length,
    // lib/committees.ts は billVotes.json を読み込むため、名簿の基準日もここで求める。
    committeeRosterAsOf: latestCommitteeRosterAsOf(committeesData as Committee[]),
    memberBillVoteMemberIds: [...new Set(billVotes.flatMap((b) => (b.memberVotes ?? []).map((v) => v.memberId)))],
    individualVoteConfirmedBillCount: billVotes.filter((b) => (b.memberVotes ?? []).length > 0).length,
    voteClassification: summarizeVoteClassification(billVotes),
    billVotesVoteMethodKnown: billVotes.filter((b) => b.voteMethod).length,
    billVotesCommitteeKnown: billVotes.filter((b) => b.committee).length,
    billVotesProposerTypeKnown: countBillsWithKnownProposerType(billVotes),
    billVotesDetailedExplanationCount: billVotes.filter((b) => getBillExplanationLevel(b) === 3).length,
    billVotesSourceLinkedCount: billVotes.filter((b) => Boolean(b.sourceFilePath || b.sourceDocumentId)).length,
    billVotesBodyVerifiedCount: billVotes.filter((b) => getBillExplanationLevel(b) >= 2).length,
    activityTargetCount: activityEntries.length,
    activityQuestionConfirmed: countWithCompleteMetric("question"),
    activitySpeechConfirmed: countWithCompleteMetric("speech"),
    activityVotingConfirmed: countWithCompleteMetric("voting"),
    activityCommitteeAffiliationConfirmed: activityEntries.filter((e) => e.member.committees.length > 0).length,
    activityAllMissingCount: activityEntries.filter((e) => e.metrics.every((m) => m.dataStatus !== "complete")).length,
    activityFullCompleteCount: activityEntries.filter((e) => e.metrics.every((m) => m.dataStatus === "complete")).length,
    activityMetricCount: activityEntries[0]?.metrics.length ?? 0,
    evidenceSummary: getEvidenceAvailabilitySummary(),
    formerMemberCount: getAllFormerMembers().length,
    peopleStatus: getPeopleDataStatus(),
    questionStats: calculateGeneralQuestionStats(speechSummaryData.members, generalQuestionsData as GeneralQuestionItem[]),
    confirmedQuestionMemberIds: [...new Set(questionLikeSpeeches(allPublicSpeeches(speechSummaryData.members)).map((s) => s.memberId))],
  };
}

export type DataStatusHeavy = ReturnType<typeof computeDataStatusHeavy>;
