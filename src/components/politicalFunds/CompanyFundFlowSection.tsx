/**
 * 企業プロフィールの「資金の流れ」（TASK-266、Phase94）。
 * 既存の FundFlowGraph（外部ライブラリなしのSVG）を再利用し、同じ内容を表でも示す。
 * 年分・費目の絞り込みは URL のクエリ（?year=2023&category=…）で共有できる。
 */
import { Suspense, lazy, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toEraYearLabel } from "../../config/site";
import { useHydratedSearchParams } from "../../hooks/useHydratedSearchParams";
import { companyFundGraph, filterCompanyItems, type CompanyGraphFilters } from "../../lib/companyGraph";
import type { CompanyProfileData, CompanyTransactionRow } from "../../lib/companyProfileData";
import { formatPoliticalFundYen } from "../../lib/politicalFunds";
import { SectionCard } from "../SectionCard";

const FundFlowGraph = lazy(() => import("./FundFlowGraph"));

const linkClass =
  "underline decoration-1 underline-offset-2 text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const selectClass =
  "min-h-11 w-full rounded-lg border border-outline bg-surface px-3 text-base text-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary";

const FLOW_TEXT: Record<CompanyTransactionRow["flow"], string> = {
  paid: "政治団体 → 企業（支払）",
  donation: "企業 → 政治団体（寄附）",
  otherIncome: "企業 → 政治団体（寄附以外）",
};

export function CompanyFundFlowSection({ data }: { data: CompanyProfileData }) {
  const [params, setParams] = useHydratedSearchParams();
  const years = useMemo(() => [...new Set(data.items.map((t) => t.fiscalYear))].sort((a, b) => b - a), [data]);
  const categories = useMemo(() => [...new Set(data.items.map((t) => t.category))].sort((a, b) => a.localeCompare(b, "ja")), [data]);
  const yearParam = Number(params.get("year"));
  const categoryParam = params.get("category") ?? "";
  const filters: CompanyGraphFilters = {
    fiscalYear: years.includes(yearParam) ? yearParam : undefined,
    category: categories.includes(categoryParam) ? categoryParam : undefined,
  };
  const items = filterCompanyItems(data.items, filters);
  const graph = useMemo(() => companyFundGraph(data, filters), [data, filters.fiscalYear, filters.category]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const edge = graph.edges.find((e) => e.id === selected);
  const selectedItems = edge ? items.filter((t) => edge.transactionIds.includes(t.id)) : [];

  const update = (key: "year" | "category", value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true, preventScrollReset: true });
    setSelected(null);
  };

  const rows = useMemo(() => {
    const m = new Map<string, { organizationId: string; organizationName: string; flow: CompanyTransactionRow["flow"]; amount: number; count: number; years: Set<number> }>();
    for (const t of items) {
      const k = `${t.organizationId}|${t.flow}`;
      const r = m.get(k) ?? { organizationId: t.organizationId, organizationName: t.organizationName, flow: t.flow, amount: 0, count: 0, years: new Set<number>() };
      r.amount += t.amount;
      r.count += 1;
      r.years.add(t.fiscalYear);
      m.set(k, r);
    }
    return [...m.values()].sort((a, b) => b.amount - a.amount);
  }, [items]);

  return (
    <SectionCard title="資金の流れ（企業を中心とした図と表）">
      <p className="mb-3 text-xs leading-relaxed text-on-surface-variant">
        矢印つきの実線は資金の流れ（向きで支払と寄附を区別）、破線は政治団体と、公式資料で関係を確認できた政治家のつながりです。
        図は確認済みの明細だけで描いており、取引の記録があることは関係の良し悪しを示すものではありません。
      </p>
      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="text-sm">
          <span className="mb-1 block text-xs text-on-surface-variant">年分</span>
          <select className={selectClass} value={filters.fiscalYear ?? ""} onChange={(e) => update("year", e.target.value)}>
            <option value="">すべての年分</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {toEraYearLabel(y)}分（{y}年）
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs text-on-surface-variant">費目</span>
          <select className={selectClass} value={filters.category ?? ""} onChange={(e) => update("category", e.target.value)}>
            <option value="">すべての費目</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-on-surface-variant">この条件に当てはまる明細は、収録範囲にはありません。</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[18rem] text-sm">
              <caption className="sr-only">企業と政治団体の間の資金の流れ（絞り込み後）</caption>
              <thead>
                <tr className="border-b border-outline-variant text-left text-xs text-on-surface-variant">
                  <th scope="col" className="py-2 pr-2 font-medium">政治団体</th>
                  <th scope="col" className="py-2 pr-2 font-medium">向き</th>
                  <th scope="col" className="py-2 text-right font-medium">金額（件数）</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.organizationId}-${r.flow}`} className="border-b border-outline-variant/50 align-top">
                    <th scope="row" className="py-2 pr-2 text-left font-normal">
                      <Link to={`/political-funds/${r.organizationId}`} className={`inline-flex min-h-11 items-center ${linkClass}`}>
                        {r.organizationName}
                      </Link>
                      <span className="block text-xs text-on-surface-variant">{[...r.years].sort().map((y) => `${toEraYearLabel(y)}分`).join("・")}</span>
                    </th>
                    <td className="py-2 pr-2 text-xs">{FLOW_TEXT[r.flow]}</td>
                    <td className="py-2 text-right">
                      {formatPoliticalFundYen(r.amount)}（{r.count}件）
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.donations.count === 0 && (
            <p className="mt-2 text-xs text-on-surface-variant">
              企業から政治団体への寄附は、収録範囲の明細には記載がありません（寄附が無かったという意味ではありません）。
            </p>
          )}

          <div className="mt-3">
            {open ? (
              <Suspense fallback={<p className="text-sm">図を読み込んでいます…</p>}>
                <FundFlowGraph graph={graph} selectedEdgeId={selected} onSelectEdge={setSelected} />
              </Suspense>
            ) : (
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="inline-flex min-h-11 items-center rounded-full border border-outline-variant px-4 py-2 text-sm text-on-surface hover:bg-surface-container-high focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                図を表示する
              </button>
            )}
          </div>

          {edge && selectedItems.length > 0 && (
            <div className="mt-3">
              <h3 className="mb-2 text-sm font-semibold">選択した線の明細（{selectedItems.length}件）</h3>
              <ul className="space-y-2 text-sm">
                {selectedItems.map((t) => (
                  <li key={t.id} className="rounded-xl border border-outline-variant p-3">
                    {formatPoliticalFundYen(t.amount)}・{toEraYearLabel(t.fiscalYear)}分・{t.organizationName}・{t.category}
                    {t.purpose ? `・${t.purpose}` : ""}
                    <a href={t.pageLink} target="_blank" rel="noopener noreferrer" className={`ml-1 inline-flex min-h-11 items-center text-xs ${linkClass}`}>
                      原本PDF {t.pageNumber}ページ（別タブ）
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </SectionCard>
  );
}
