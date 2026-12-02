/**
 * Phase302（一般質問ページ高速化）：/questions/ の「2. 確認済み一般質問アーカイブ」に必要な値を、
 * ビルド時に councilSpeechSummaries.json（全議員の質問・答弁要約、約4.7MB）から算出する。
 *
 * 【なぜ分けたか】
 * 以前は GeneralQuestionsPage がこのJSONを丸ごと読み込み、ブラウザ上で一覧・絞り込み候補・件数を
 * 算出していた。一覧カードに表示するのは日付・会期名・区分・テーマ・概要・質問項目数・会議録リンクだけで、
 * 答弁要約・やり取り（exchanges）・出典一覧の本文はこのページでは表示していない。
 *
 * このモジュールはブラウザへは送らない。vite.config.ts の questionsArchivePlugin がビルド時
 * （および開発サーバー起動時）にNode上で実行し、結果だけを仮想モジュールとして埋め込む。
 * - `virtual:questions-archive` …… 一覧の表示・絞り込み（議員・テーマ・年・会議・答弁者）・件数に必要な値
 * - `virtual:questions-archive-search` …… キーワード検索で照合する質問項目の件名・質問要旨
 *   （初回表示には不要なため、ハイドレーション後に遅延読み込みする）
 * 算出に使う関数・入力データは以前ページ内で実行していたものと同一のため、表示・件数・検索結果は変わらない。
 * クライアント用ビルドとプリレンダリング用SSRビルドの両方が同じ仮想モジュールを使うため、
 * プリレンダリング済みHTMLとハイドレーション時の値も一致する。
 */
import councilSpeechSummariesData from "../data/councilSpeechSummaries.json";
import councilSessionsData from "../data/councilSessions.json";
import membersData from "../data/members.json";
import formerMembersData from "../data/formerMembers.json";
import archiveMemberProfilesData from "../data/archiveMemberProfiles.json";
import type { CouncilMember, CouncilSession, CouncilSpeech, CouncilSpeechSummaryData, FormerMember } from "../types";
import type { ArchiveMemberProfile } from "../types/historicalArchive";
import {
  allPublicSpeeches,
  archiveCoverageRangeLabel,
  councilSpeechCoverage,
  findMemberOrFormerLink,
  questionLikeSpeeches,
  resolveMemberDisplayName,
} from "./councilSpeeches";
import { latestConfirmedCouncilSession } from "./councilSessions";

/** 一覧カード1件分（VerifiedSpeechCard）と、キーワード以外の絞り込みに使う値。 */
export interface VerifiedSpeechListItem {
  id: string;
  memberId: string;
  sessionId: string;
  date: CouncilSpeech["date"];
  speechType: CouncilSpeech["speechType"];
  summaryStatus: CouncilSpeech["summaryStatus"];
  topics: string[];
  shortSummary?: string;
  /** 質問項目の件数（questionItems.length）。 */
  questionItemCount: number;
  /** 出典の先頭（公式会議録）のURL。無い場合は null（リンクを出さない）。 */
  firstSourceUrl: string | null;
  /** キーワード検索で照合する議員名（resolveMemberDisplayName：現職→元議員→ID）。 */
  searchName: string;
  /** カードに表示する議員名と遷移先（findMemberOrFormerLink。見つからない場合は従来どおりID・/people）。 */
  memberName: string;
  memberHref: string;
  /** カードに表示する会期名（councilSessions.json に無い場合は sessionId）。 */
  sessionTitle: string;
  /** いずれかの質問項目で答弁した答弁者（重複なし）。答弁者での絞り込みに使う。 */
  answerers: string[];
}

export interface FilterOption {
  value: string;
  label: string;
}

export interface QuestionsArchiveSummary {
  /** 公開・収録対象期間内の一般質問等（日付の新しい順。以前のページ内の並びと同一）。 */
  speeches: VerifiedSpeechListItem[];
  memberOptions: FilterOption[];
  themeOptions: FilterOption[];
  yearOptions: FilterOption[];
  sessionOptions: FilterOption[];
  answererOptions: FilterOption[];
  /** 収録対象期間内の定例会の数。 */
  regularSessionCount: number;
  /** そのうち確認済み発言が1件以上ある会期の数。 */
  coveredRegularSessionCount: number;
  /** 確認済み発言がまだ無い定例会の会期名（councilSessions.json の並び順）。 */
  uncoveredRegularSessionTitles: string[];
  verifiedQuestionItemCount: number;
  earliestDate: string | null;
  latestDate: string | null;
  /** 旧任期以前アーカイブの収録範囲（例："平成12年9月定例会〜令和5年3月定例会"）。 */
  archiveRangeLabel: string | null;
  /** 議案等審議結果などの公式資料を確認できている直近の会期名。 */
  latestConfirmedSessionTitle: string | null;
}

const REGULAR_SESSION_TYPES = new Set(["定例会"]);

function loadVerifiedSpeeches(): CouncilSpeech[] {
  const speechSummaryData = councilSpeechSummariesData as CouncilSpeechSummaryData;
  return questionLikeSpeeches(allPublicSpeeches(speechSummaryData.members)).sort((a, b) =>
    (b.date ?? "").localeCompare(a.date ?? ""),
  );
}

export function computeQuestionsArchive(): QuestionsArchiveSummary {
  const members = membersData as CouncilMember[];
  const formerMembers = formerMembersData as FormerMember[];
  const archiveMemberProfiles = archiveMemberProfilesData as ArchiveMemberProfile[];
  const councilSessions = councilSessionsData as CouncilSession[];
  const speechSummaryData = councilSpeechSummariesData as CouncilSpeechSummaryData;
  const verifiedSpeeches = loadVerifiedSpeeches();

  const speeches: VerifiedSpeechListItem[] = verifiedSpeeches.map((s) => {
    const memberLink = findMemberOrFormerLink(s.memberId, members, formerMembers, archiveMemberProfiles);
    const session = councilSessions.find((cs) => cs.id === s.sessionId);
    const first = s.summarySources.length > 0 ? s.summarySources[0] : undefined;
    const item: VerifiedSpeechListItem = {
      id: s.id,
      memberId: s.memberId,
      sessionId: s.sessionId,
      date: s.date,
      speechType: s.speechType,
      summaryStatus: s.summaryStatus,
      topics: s.topics,
      questionItemCount: s.questionItems.length,
      firstSourceUrl: first?.sourceUrl ? first.sourceUrl : null,
      searchName: resolveMemberDisplayName(s.memberId, members, formerMembers),
      memberName: memberLink?.name ?? s.memberId,
      memberHref: memberLink?.href ?? "/people",
      sessionTitle: session?.title ?? s.sessionId,
      answerers: [...new Set(s.questionItems.flatMap((qi) => qi.answerers ?? []))],
    };
    if (s.shortSummary !== undefined) item.shortSummary = s.shortSummary;
    return item;
  });

  const memberIds = new Set(verifiedSpeeches.map((s) => s.memberId));
  const memberOptions = [...memberIds]
    .map((id) => ({ value: id, label: resolveMemberDisplayName(id, members, formerMembers) }))
    .sort((a, b) => a.label.localeCompare(b.label, "ja"));
  const themeOptions = Array.from(new Set(verifiedSpeeches.flatMap((s) => s.topics)))
    .sort((a, b) => a.localeCompare(b, "ja"))
    .map((t) => ({ value: t, label: t }));
  const yearOptions = Array.from(new Set(verifiedSpeeches.map((s) => s.sessionId.slice(0, 4))))
    .sort((a, b) => b.localeCompare(a))
    .map((y) => ({ value: y, label: `${y}年` }));
  const sessionIds = new Set(verifiedSpeeches.map((s) => s.sessionId));
  const sessionOptions = councilSessions
    .filter((s) => sessionIds.has(s.id))
    .map((s) => ({ value: s.id, label: s.title }))
    .sort((a, b) => b.value.localeCompare(a.value));
  const answererOptions = Array.from(
    new Set(verifiedSpeeches.flatMap((s) => s.questionItems.flatMap((qi) => qi.answerers ?? []))),
  )
    .sort((a, b) => a.localeCompare(b, "ja"))
    .map((a) => ({ value: a, label: a }));

  const regularSessionsInPeriod = councilSessions.filter((s) => REGULAR_SESSION_TYPES.has(s.sessionType));
  const coveredSessionIds = new Set(verifiedSpeeches.map((s) => s.sessionId));
  const verifiedDates = verifiedSpeeches.map((s) => s.date).filter((d): d is string => !!d).sort();

  return {
    speeches,
    memberOptions,
    themeOptions,
    yearOptions,
    sessionOptions,
    answererOptions,
    regularSessionCount: regularSessionsInPeriod.length,
    coveredRegularSessionCount: regularSessionsInPeriod.filter((s) => coveredSessionIds.has(s.id)).length,
    uncoveredRegularSessionTitles: regularSessionsInPeriod.filter((s) => !coveredSessionIds.has(s.id)).map((s) => s.title),
    verifiedQuestionItemCount: verifiedSpeeches.reduce((sum, s) => sum + s.questionItems.length, 0),
    earliestDate: verifiedDates[0] ?? null,
    latestDate: verifiedDates[verifiedDates.length - 1] ?? null,
    archiveRangeLabel: archiveCoverageRangeLabel(councilSpeechCoverage(speechSummaryData.members, councilSessions)),
    latestConfirmedSessionTitle: latestConfirmedCouncilSession(councilSessions)?.title ?? null,
  };
}

/**
 * キーワード検索で照合する文字列（質問項目ごとの件名・質問要旨）。
 * computeQuestionsArchive().speeches と同じ順序・同じ件数の配列で、i番目が speeches[i] に対応する。
 * 以前のページ内の判定 `questionItems.some((qi) => qi.title.includes(q) || qi.questionSummary.includes(q))` と
 * 同じ結果になるよう、項目ごとの文字列を連結せずにそのまま並べる（項目の境目をまたいだ一致を作らない）。
 */
export function computeQuestionsArchiveSearchTexts(): string[][] {
  return loadVerifiedSpeeches().map((s) => s.questionItems.flatMap((qi) => [qi.title, qi.questionSummary]));
}
