import { Link } from "react-router-dom";
import coverage from "../../data/searchCoverage.json";

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

interface Source {
  id: string;
  label: string;
  records: number;
  search: string | null;
  level: string;
}

/** 検索できる資料と収録件数（scripts/build-search-coverage.mjs が公開データから自動集計）。 */
export function SearchCoverageNote() {
  const c = coverage as { generatedAt: string; totals: { sources: number; searchableSources: number }; sources: Source[] };
  return (
    <details className="mt-4 rounded-xl border border-outline-variant p-3 text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center font-medium text-on-surface">
        検索できる資料と収録件数（{c.totals.searchableSources}/{c.totals.sources}種類が検索可能）
      </summary>
      <p className="mt-1 text-xs text-on-surface-variant">
        公開しているデータから自動で集計した件数です（{c.generatedAt}時点）。取得できる資料の総数が分からないものは、網羅率を示していません。
      </p>
      <ul className="mt-2 space-y-1">
        {c.sources.map((s) => (
          <li key={s.id} className="flex flex-wrap justify-between gap-x-3 border-b border-outline-variant py-1 last:border-0">
            <span className="text-on-surface">
              {s.search ? (
                <Link to={s.search} className={`text-primary underline ${linkClass}`}>
                  {s.label}
                </Link>
              ) : (
                s.label
              )}
            </span>
            <span className="text-xs text-on-surface-variant">
              {s.records > 0 ? `${s.records.toLocaleString()}件・` : ""}
              {s.level}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
