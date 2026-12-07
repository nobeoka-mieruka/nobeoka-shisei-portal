import kohoOcrSearchIndexData from "../data/kohoOcrSearchIndex.json";
import type { KohoOcrSearchEntry } from "../types/kohoSearch";
import { expandEraYearQuery, normalizeForSearch } from "./searchTextNormalize";

export const kohoOcrSearchIndex = kohoOcrSearchIndexData as KohoOcrSearchEntry[];

export const KOHO_SEARCH_CATEGORY_LABEL: Record<KohoOcrSearchEntry["category"], string> = {
  mayorPolitics: "市長・政治",
  councilElection: "議会・選挙",
  finance: "財政",
  cityAdmin: "市政（合併・新庁舎等）",
};

export { expandEraYearQuery };

export interface KohoSearchFilters {
  category?: KohoOcrSearchEntry["category"];
  verifiedOnly?: boolean;
  yearFrom?: number;
  yearTo?: number;
}

/** キーワードの部分一致（異体字・全角半角を正規化）で索引を検索し、フィルターを適用する。 */
export function searchKohoOcrIndex(query: string, filters: KohoSearchFilters = {}): KohoOcrSearchEntry[] {
  const q = query.trim();
  if (!q) return [];
  const queryVariants = expandEraYearQuery(q).map(normalizeForSearch);

  return kohoOcrSearchIndex.filter((e) => {
    const normKeyword = normalizeForSearch(e.keyword);
    const normContext = normalizeForSearch(e.context);
    const matches = queryVariants.some((v) => normKeyword.includes(v) || normContext.includes(v));
    if (!matches) return false;
    if (filters.category && e.category !== filters.category) return false;
    if (filters.verifiedOnly && e.verificationStatus !== "verified") return false;
    if (e.issueDate) {
      const year = Number(e.issueDate.slice(0, 4));
      if (filters.yearFrom != null && year < filters.yearFrom) return false;
      if (filters.yearTo != null && year > filters.yearTo) return false;
    }
    return true;
  });
}

/** 索引に含まれる発行年の一覧（新しい順）。年代フィルターの選択肢生成に使う。 */
export function kohoSearchAvailableYears(): number[] {
  const years = new Set<number>();
  for (const e of kohoOcrSearchIndex) {
    if (e.issueDate) years.add(Number(e.issueDate.slice(0, 4)));
  }
  return [...years].sort((a, b) => b - a);
}
