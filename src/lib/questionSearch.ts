import { searchEntries, type SearchEntriesOptions, type SearchResult } from "./search.ts";
import type { SearchIndexEntry } from "../types";

/**
 * 質問文として読み取った検索（検索ページと生成AIの評価 scripts/eval-ai-answer.mjs で同じ手順を使う）。
 *
 * 1. 読み取ったキーワードと人物名をすべて含むもの（AND）を探す。
 * 2. 1件もないときだけ、条件をゆるめる：語ごとに探し、一致した語の数が多い順に並べる
 *    （同数なら、各語の検索結果での順位が高い順）。人物名を読み取った場合は、その人物名を含むものだけにする。
 *    長い語（例：「12月定例会の会期」）は助詞で区切った語も使う。
 *    例：「前田遼議員の所属会派は」は「所属会派」という語が資料にないため、人物名で一致したものを表示する。
 *    ゆるめたことは relaxed で返し、画面に表示する。新しさ・種類などによる独自の加点はしない。
 * 3. 読み取った年・期間で絞る（年の分からない記録は残す）。「令和8年3月定例会」のように暦年で書かれた質問もあるため、
 *    年度（fiscalYear）と日付の年のどちらかが範囲に入れば残す。
 */
export function searchUnderstoodQuery(
  entries: SearchIndexEntry[],
  u: { keywords: string; persons: { name: string }[]; billNumber: string | null; fromYear: number | null; toYear: number | null },
  rawQuery: string,
  options: SearchEntriesOptions = {},
): { results: SearchResult[]; relaxed: boolean } {
  const names = u.persons.map((p) => p.name);
  const words = u.keywords.split(/\s+/).filter(Boolean);
  const parts = [...words, ...names];
  if (u.billNumber && words.length === 0) parts.push(u.billNumber);
  let results = searchEntries(entries, parts.join(" ") || rawQuery, options);
  let relaxed = false;
  if (results.length === 0 && words.length > 0) {
    const pieces = words.flatMap((w) => w.split(/[のはをがとにでや]/)).filter((w) => w.length >= 2 && !words.includes(w));
    const terms = [...new Set([...words, ...pieces, ...(u.billNumber ? [u.billNumber] : [])])];
    const hits = new Map<string, { result: SearchResult; count: number; bestRank: number }>();
    const nameHit = new Set<string>();
    for (const name of names) for (const r of searchEntries(entries, name, options)) nameHit.add(r.entry.id);
    for (const term of terms) {
      searchEntries(entries, term, options).forEach((r, rank) => {
        const h = hits.get(r.entry.id);
        if (h) {
          h.count++;
          h.bestRank = Math.min(h.bestRank, rank);
        } else hits.set(r.entry.id, { result: r, count: 1, bestRank: rank });
      });
    }
    // 人物名だけで一致したもの（語は1つも一致しない）も候補にする
    if (names.length)
      searchEntries(entries, names.join(" "), options).forEach((r, rank) => {
        if (!hits.has(r.entry.id)) hits.set(r.entry.id, { result: r, count: 0, bestRank: rank });
      });
    let list = [...hits.values()];
    if (names.length) list = list.filter((h) => nameHit.has(h.result.entry.id));
    list.sort((a, b) => b.count - a.count || a.bestRank - b.bestRank || a.result.entry.id.localeCompare(b.result.entry.id));
    results = list.map((h) => h.result);
    relaxed = results.length > 0;
  }
  if (u.fromYear !== null || u.toYear !== null) {
    const inYear = results.filter((r) => {
      const years = [r.entry.fiscalYear, r.entry.date ? Number(r.entry.date.slice(0, 4)) : null].filter((y): y is number => typeof y === "number" && !Number.isNaN(y));
      if (years.length === 0) return true;
      return years.some((y) => (u.fromYear === null || y >= u.fromYear) && (u.toYear === null || y <= u.toYear));
    });
    // 年が件名の一部だった場合（例：「令和7年度〇〇工事」を令和8年度に入札）に0件にしない。年で絞らずに表示し、その旨を示す
    if (inYear.length === 0 && results.length > 0) relaxed = true;
    else results = inYear;
  }
  return { results, relaxed };
}
