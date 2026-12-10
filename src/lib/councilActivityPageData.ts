/**
 * TASK-272：議会活動の一覧（/council-activity）の表示データを、ビルド時に計算する。
 * 計算には会議録の要約（councilSpeechSummaries.json、約5MB）と議案の賛否（billVotes.json、約3MB）を使うが、
 * それらをページへ送らず、計算結果だけを仮想モジュール（vite.config.ts の councilActivityPagePlugin）で渡す。
 * 議員を比較するときに使う活動記録は、議員ごとの仮想モジュールに分け、比較に追加した議員の分だけを読み込む。
 */
import {
  activityTargetPeriodLabel,
  decisionSubmitterCountFor,
  get156CellMatrix,
  getAllCurrentMemberActivity,
  getEvidenceAvailabilitySummary,
  getIndicatorCoverage,
  getIndicatorCoverageDetail,
  getMemberActivityRecord,
  informationChannelCount,
  metricByKey,
} from "./councilActivityBarometer";
import { committeesForMember, sortedCommittees } from "./committees";

export interface CouncilActivityRow {
  entry: ReturnType<typeof getAllCurrentMemberActivity>[number];
  /** rawValue が無いのは「会議録を取得できた会期が無い」状態で、0件ではない（null のまま）。 */
  speechCount: number | null;
  questionRate: number | null;
  questionNotApplicable: boolean;
  submitterCount: number;
  channelCount: number;
  /** 所属委員会のID（委員会での絞り込み用）。 */
  committeeIds: string[];
}

export function buildCouncilActivityPageData() {
  const entries = getAllCurrentMemberActivity();
  const rows: CouncilActivityRow[] = entries.map((entry) => ({
    entry,
    speechCount: metricByKey(entry.metrics, "speech")?.rawValue ?? null,
    questionRate: metricByKey(entry.metrics, "question")?.value ?? null,
    questionNotApplicable: metricByKey(entry.metrics, "question")?.dataStatus === "not-applicable",
    submitterCount: decisionSubmitterCountFor(entry.member.id),
    channelCount: informationChannelCount(entry.member),
    committeeIds: committeesForMember(entry.member.id).map((c) => c.id),
  }));
  return {
    rows,
    targetPeriod: activityTargetPeriodLabel(),
    coverage: getIndicatorCoverage(),
    coverageDetail: getIndicatorCoverageDetail(),
    evidenceSummary: getEvidenceAvailabilitySummary(),
    matrix: get156CellMatrix(),
    committeeOptions: sortedCommittees().map((c) => ({ value: c.id, label: c.name })),
  };
}

export type CouncilActivityPageData = ReturnType<typeof buildCouncilActivityPageData>;

/** 比較に使う活動記録を持つ議員ID（一覧の対象議員）。 */
export function councilActivityRecordIds(): string[] {
  return getAllCurrentMemberActivity().map((e) => e.member.id);
}

export function buildCouncilActivityRecord(memberId: string) {
  const entry = getAllCurrentMemberActivity().find((e) => e.member.id === memberId);
  if (!entry) throw new Error(`unknown member ${memberId}`);
  return getMemberActivityRecord(entry.member);
}

export type CouncilActivityRecordData = ReturnType<typeof buildCouncilActivityRecord>;
