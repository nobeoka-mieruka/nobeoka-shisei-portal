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
import archiveFiscalYearsData from "../data/archiveFiscalYears.json";
import politicalFundReportsData from "../data/politicalFundReports.json";
import { kohoOcrSearchIndex } from "./kohoSearch";
import politicalFundTransactionsData from "../data/politicalFundTransactions.json";
import type { PoliticalFundTransactionsFile } from "../types/politicalFundTransactions";
import { buildPoliticalFundMatrix } from "./politicalFundMatrix";
import { politicalFundDataset } from "./politicalFundProfile";
import { politicalFundPoliticians, POLITICIAN_ROLE_LABELS } from "./politicalFundPoliticians";
import { isKnownBrokenSourceLink } from "./brokenSourceLinks";
import type { ArchiveFiscalYear } from "../types/historicalArchive";
import {
  hasBudgetData,
  hasPopulationData,
  hasInitialBudgetAmount,
  hasOrdinaryAccountBondBalance,
  hasGeneralAccountBondBalance,
  hasAnyFinanceRatio,
  hasGeneralAccountSettlement,
  hasFinalBudgetAmount,
  hasSpecialAccountBudget,
  hasBondBalanceIncludingEnterprise,
  hasBondBalancePerCapita,
  hasAnyRevenueBreakdown,
  hasAnyBondBalance,
  hasSoundnessRatio,
  countFinanceConfirmations,
  confirmedFiscalYearSpans,
  fiscalYearGapNote,
} from "./archiveFinance";

/** /data-status の財政の項目（年度データ約656KBをページに含めないため、ビルド時に数える）。 */
function computeFiscalStatus() {
  const years = archiveFiscalYearsData as ArchiveFiscalYear[];
  const PRED = { hasBudgetData, hasPopulationData, hasInitialBudgetAmount, hasOrdinaryAccountBondBalance, hasGeneralAccountBondBalance, hasAnyFinanceRatio, hasGeneralAccountSettlement, hasFinalBudgetAmount, hasSpecialAccountBudget, hasBondBalanceIncludingEnterprise, hasBondBalancePerCapita, hasAnyRevenueBreakdown, hasAnyBondBalance, hasSoundnessRatio } as const;
  const counts = Object.fromEntries(Object.entries(PRED).map(([k, f]) => [k, years.filter(f).length])) as Record<keyof typeof PRED, number> & { totalRevenue: number };
  counts.totalRevenue = years.filter((y) => y.budget?.totalRevenueYen != null).length;
  const spans = Object.fromEntries(Object.entries(PRED).map(([k, f]) => [k, confirmedFiscalYearSpans(years, f)])) as Record<keyof typeof PRED, ReturnType<typeof confirmedFiscalYearSpans>>;
  return {
    length: years.length,
    range: years.length > 0 ? `${Math.min(...years.map((f) => f.fiscalYear))}年度〜${Math.max(...years.map((f) => f.fiscalYear))}年度` : "未登録",
    counts,
    spans,
    financeConfirmed: countFinanceConfirmations(years),
    gapNote: fiscalYearGapNote(years),
  };
}

export function computeDataStatusHeavy() {
  const billVotes = billVotesData as BillVoteItem[];
  const speechSummaryData = councilSpeechSummariesData as CouncilSpeechSummaryData;
  const activityEntries = getAllCurrentMemberActivity();
  const countWithCompleteMetric = (key: string) =>
    activityEntries.filter((e) => metricByKey(e.metrics, key)?.dataStatus === "complete").length;
  return {
    // TASK-263：人物×政治団体×年分の収録マトリクス（12区分）
    politicalFundMatrix: buildPoliticalFundMatrix({
      persons: politicalFundPoliticians.map((p) => ({ id: p.id, name: p.name, role: POLITICIAN_ROLE_LABELS[p.role], profileHref: p.profileHref })),
      ds: politicalFundDataset,
      file: politicalFundTransactionsData as unknown as PoliticalFundTransactionsFile,
      isBrokenUrl: (url) => isKnownBrokenSourceLink(url),
    }),
    // 政治資金の収録状況の表（src/lib/politicalFundCoverage.ts）が使う項目だけ
    politicalFundReportsSlim: (politicalFundReportsData as unknown as Record<string, unknown>[]).map((r) => ({
      id: r.id,
      organizationId: r.organizationId,
      fiscalYear: r.fiscalYear,
      sourceUrl: r.sourceUrl ?? null,
      ...(r.sourceDocumentKind ? { sourceDocumentKind: r.sourceDocumentKind } : {}),
      ...(r.interYearDiscrepancy ? { interYearDiscrepancy: true } : {}),
    })),
    koho: {
      indexCount: kohoOcrSearchIndex.length,
      verifiedCount: kohoOcrSearchIndex.filter((e) => e.verificationStatus === "verified").length,
    },
    fiscal: computeFiscalStatus(),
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
