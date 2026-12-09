/**
 * TASK-272：市長のページ（/mayor）の「市長提出議案」欄の表示データを、ビルド時に作る。
 * 議案の賛否の全件（billVotes.json、約3MB）をページへ送らず、件数と新しい順の5件だけを渡す（vite.config.ts の mayorSubmittedBillsPlugin）。
 */
import billVotesData from "../data/billVotes.json";
import { publicBills } from "./billVotes";
import type { BillVoteItem } from "../types";

export function buildMayorSubmittedBillsSummary() {
  const bills = publicBills(billVotesData as BillVoteItem[])
    .filter((b) => b.proposerType === "mayor")
    .sort((a, b) => (b.votingDate ?? b.submittedDate ?? "").localeCompare(a.votingDate ?? a.submittedDate ?? ""));
  return {
    count: bills.length,
    latest: bills.slice(0, 5).map((b) => ({ id: b.id, billNumber: b.billNumber, session: b.session, billTitle: b.billTitle, result: b.result })),
  };
}

export type MayorSubmittedBillsSummary = ReturnType<typeof buildMayorSubmittedBillsSummary>;
