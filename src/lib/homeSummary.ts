/**
 * Phase294（TASK-216）：トップページに表示する集計値（議案の公開件数・一般質問の集計・
 * 最新の更新履歴4件・データ整備状況）を1か所で算出する。
 *
 * 【なぜ分けたか】
 * トップページはエントリチャンクに含まれるため、ここで読み込むデータがそのまま全ページ共通の
 * 初期ロード量になる。以前はページのモジュール評価時に billVotesIndex.json・
 * councilSpeechIndex.json・generalQuestions.json・updateHistory.json・archiveFiscalYears.json・
 * archiveMayorTerms.json（合計約1.2MB）をブラウザへ送り、件数を数えるためだけに使っていた。
 *
 * このモジュールはブラウザへは送らない。vite.config.ts の homeSummaryPlugin がビルド時
 * （および開発サーバー起動時）にこの関数をNode上で実行し、結果だけを仮想モジュール
 * `virtual:home-summary` として埋め込む。関数・入力データは以前ページ内で実行していたものと
 * 同一のため、表示値は変わらない（クライアント・プリレンダリングとも同じ仮想モジュールを使うので
 * ハイドレーション時の値も一致する）。
 *
 * 注意：今日の日付に依存する表示（会期の開催予定／開催中など）はここで確定させない。
 * ページ側でハイドレーション後に useTodayJst() の値と組み合わせて算出する。
 */
import billVotesIndexData from "../data/billVotesIndex.json";
import generalQuestionsData from "../data/generalQuestions.json";
import councilSpeechIndexData from "../data/councilSpeechIndex.json";
import updateHistoryData from "../data/updateHistory.json";
import type { BillVoteIndexItem, CouncilSpeechSummaryData, GeneralQuestionItem, UpdateHistoryEntry } from "../types";
import { publicBills } from "./billVotes";
import { calculateGeneralQuestionStats, type GeneralQuestionStats } from "./generalQuestionStats";
import { sortUpdateHistoryByDateDesc } from "./updateHistory";
import { homeDataCoverageItems, type HomeDataCoverageItem } from "./dataCompletenessSummary";

export interface HomeSummary {
  /** 公開対象の議案件数（publicBills適用後のbillVotesIndex.jsonの件数）。 */
  publicBillCount: number;
  questionStats: GeneralQuestionStats;
  /** TASK-077：updateHistory.jsonを日付の新しい順に並べた先頭4件。 */
  recentUpdates: UpdateHistoryEntry[];
  /** TASK-078：/data-statusと同じ式・同じ入力データで算出したデータ整備状況。 */
  dataCoverageItems: HomeDataCoverageItem[];
}

export function computeHomeSummary(): HomeSummary {
  const billVotes = publicBills(billVotesIndexData as BillVoteIndexItem[]);
  const generalQuestions = generalQuestionsData as GeneralQuestionItem[];
  const speechSummaryData = councilSpeechIndexData as unknown as CouncilSpeechSummaryData;
  const questionStats = calculateGeneralQuestionStats(speechSummaryData.members, generalQuestions);
  return {
    publicBillCount: billVotes.length,
    questionStats,
    recentUpdates: sortUpdateHistoryByDateDesc(updateHistoryData as UpdateHistoryEntry[]).slice(0, 4),
    dataCoverageItems: homeDataCoverageItems(questionStats),
  };
}
