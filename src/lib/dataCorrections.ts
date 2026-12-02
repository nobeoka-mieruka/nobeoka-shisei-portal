import type { DataCorrection, DataCorrectionKind } from "../types/dataCorrection";

/** 画面に表示する誤りの所在の説明。政治団体・議員・行政の誤りと誤解されないよう、主語を明示する。 */
export const DATA_CORRECTION_KIND_DESCRIPTION: Record<DataCorrectionKind, string> = {
  当サイトの誤り: "当サイトが公式資料を転記・集計・説明する際に生じた誤りです。公式資料や、政治団体・議員・行政の誤りではありません。",
  "公式資料の訂正・差し替え": "行政・議会・政治団体が公式資料そのものを訂正・差し替えたため、当サイトの掲載内容をそれに合わせたものです。",
};

/** 訂正日の新しい順（同日はID順）に並べる。 */
export function sortDataCorrections(entries: DataCorrection[]): DataCorrection[] {
  return [...entries].sort((a, b) => {
    if (a.correctedDate !== b.correctedDate) return a.correctedDate < b.correctedDate ? 1 : -1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** 誤りの所在ごとの件数。 */
export function countDataCorrectionsByKind(entries: DataCorrection[]): Record<DataCorrectionKind, number> {
  const counts: Record<DataCorrectionKind, number> = { 当サイトの誤り: 0, "公式資料の訂正・差し替え": 0 };
  for (const e of entries) counts[e.correctionKind] += 1;
  return counts;
}

/** 誤りの所在の短い表示ラベル（当サイトの誤りは種類まで示す）。 */
export function dataCorrectionKindLabel(entry: DataCorrection): string {
  if (entry.correctionKind === "当サイトの誤り") {
    return entry.siteErrorType ? `当サイトの誤り（${entry.siteErrorType}）` : "当サイトの誤り";
  }
  return "公式資料の訂正・差し替え";
}

/** 更新履歴ID → その更新に対応する訂正記録IDの一覧。 */
export function groupDataCorrectionsByUpdateId(entries: DataCorrection[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const e of entries) {
    const list = map.get(e.updateHistoryId) ?? [];
    list.push(e.id);
    map.set(e.updateHistoryId, list);
  }
  return map;
}
