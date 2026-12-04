/**
 * TASK-227：年度の予算ページ（budgetRevisions.json の listingPageUrl）の表示方法を決める。
 *
 * 方針：
 * - 最終確認で閲覧できなかったページ（listingPageStatus.code = "unavailable"）や、外部リンク監査で
 *   到達できないと確認済みのURLはリンクにせず、文字で状態と確認日を示す（色だけで伝えない）。
 * - 元のURL・予算データは削除しない。個々の予算書・概要書（PDF）へのリンクは別に表示し続ける。
 * - 文言は中立にする（公式サイト側の誤りを示唆しない。「現在閲覧できない状態」という事実だけを書く）。
 */
import { formatJapaneseDate } from "../config/site.ts";
import type { BudgetListingPageStatus } from "../types/budgetRevision";

export interface BudgetListingDisplay {
  /** リンクとして表示してよいか。 */
  linkable: boolean;
  /** リンクの後ろ（またはリンクの代わり）に表示する状態の説明。 */
  statusText: string;
}

export function budgetListingDisplay(status: BudgetListingPageStatus | undefined, knownBroken: boolean): BudgetListingDisplay {
  if (!status) {
    return knownBroken
      ? { linkable: false, statusText: "（公式サイト上で現在閲覧できない状態です。各段階の資料（PDF）は下記のリンクから確認できます）" }
      : { linkable: true, statusText: "" };
  }
  const checked = formatJapaneseDate(status.lastCheckedAt);
  if (status.code === "unavailable" || knownBroken) {
    return {
      linkable: false,
      statusText: `（${checked}の確認時点で、このページは公式サイト上で閲覧できない状態です。各段階の資料（PDF）は下記のリンクから確認できます）`,
    };
  }
  return { linkable: true, statusText: `（掲載ページの最終確認：${checked}）` };
}
