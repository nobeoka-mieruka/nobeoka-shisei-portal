/**
 * 議案と、公式の会議録で議長が採決の結果を宣告した箇所との対応付け（billMinutesVoteLinks.json）。
 * 議案番号と議決日で機械的に対応付け、議決結果と採決方法の両方が既存の議案データと一致したものだけを収録している。
 * 人による確認ではない。起立採決・異議なしの採決から議員ごとの賛否は分からない（作らない）。
 */
import data from "../data/billMinutesVoteLinks.json";

interface LinksData {
  methods: string[];
  urlTemplate: string;
  links: Record<string, [string, number, number, 0 | 1]>;
}
const typed = data as unknown as LinksData;

export interface BillMinutesVoteLink {
  url: string;
  /** 会議録での採決方法（例：異議の有無（異議なし）、起立（多数））。 */
  method: string;
  /** 宣告の文に議案番号がある（true）／議事日程の議案番号と一括採決の件数で対応付け（false）。 */
  numberInStatement: boolean;
}

export function minutesVoteLinkForBill(billId: string): BillMinutesVoteLink | null {
  const v = typed.links[billId];
  if (!v) return null;
  const [meetingId, pos, methodIndex, basis] = v;
  return {
    url: typed.urlTemplate.replace("{meetingId}", meetingId).replace("{pos}", String(pos)),
    method: typed.methods[methodIndex],
    numberInStatement: basis === 1,
  };
}

export function minutesVoteLinkCount(): number {
  return Object.keys(typed.links).length;
}
