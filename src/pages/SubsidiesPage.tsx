/**
 * /subsidies 負担金・補助金・交付金（令和8年度当初予算）。
 * データは src/data/subsidies.json（予算編成概要PDFの明細を、会計ごとの合計と照合して整理）。予算額であり、交付の実績ではない。
 */
import { useMemo, type FormEvent } from "react";
import { useLocation } from "react-router-dom";
import data from "../data/subsidies.json";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { formatJapaneseDate, toEraFiscalYearLabel } from "../config/site";
import { usePageTitle } from "../hooks/usePageTitle";
import { useHydratedSearchParams } from "../hooks/useHydratedSearchParams";
import { getSeoForPath } from "../lib/seo";

const linkClass =
  "underline decoration-1 underline-offset-2 text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const inputClass =
  "min-h-11 w-full rounded-lg border border-outline bg-surface px-3 text-base text-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary";

interface Item { id: string; account: string; kan: string | null; moku: string | null; name: string; kind: string; amountThousandYen: number; pdfPage: number }
const file = data as unknown as {
  description: string; fiscalYear: number; checkedAt: string;
  source: { title: string; pdfUrl: string; pages: string; publishedDate: string };
  accountTotals: { account: string; amountThousandYen: number; itemsSumMatches: boolean }[];
  items: Item[];
};
const KINDS = ["補助金", "交付金", "負担金", "利子補給金", "その他"];
const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
const yen = (thousand: number) => `${thousand.toLocaleString("ja-JP")}千円`;

export function SubsidiesPage() {
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  usePageTitle(seo);
  const [params, setParams] = useHydratedSearchParams();
  const q = params.get("q") ?? "";
  const kind = params.get("kind") ?? "";
  const account = params.get("account") ?? "";
  const filtered = useMemo(() => {
    const words = q.split(/\s+/).map(norm).filter(Boolean);
    return file.items.filter((i) => (!kind || i.kind === kind) && (!account || i.account === account) && words.every((w) => norm(`${i.id}${i.name}${i.kan ?? ""}${i.moku ?? ""}`).includes(w)));
  }, [q, kind, account]);
  const sorted = [...filtered].sort((a, b) => b.amountThousandYen - a.amountThousandYen);
  const total = filtered.reduce((s, i) => s + i.amountThousandYen, 0);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const next = new URLSearchParams();
    for (const k of ["q", "kind", "account"]) {
      const v = String(fd.get(k) ?? "").trim();
      if (v) next.set(k, v);
    }
    setParams(next, { replace: true, preventScrollReset: true });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />
      <h1 className="text-xl font-semibold text-on-surface sm:text-2xl">負担金・補助金・交付金（{toEraFiscalYearLabel(file.fiscalYear)}当初予算）</h1>
      <p className="text-sm leading-relaxed text-on-surface-variant">
        延岡市が公表した
        <a href={file.source.pdfUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
          {file.source.title}
        </a>
        （{file.source.pages}、{formatJapaneseDate(file.source.publishedDate)}）の事項名と金額を整理しています。
      </p>
      <div className="rounded-xl bg-surface-container-low p-3 text-xs leading-relaxed text-on-surface-variant">
        <p>
          金額は当初予算の額（単位：千円）で、実際に交付された額（決算）ではありません。交付先の個別の団体・個人の一覧は、市のサイトで公表されていないため掲載していません（事項名に団体名が含まれるものはそのまま表示しています）。
        </p>
        <p className="mt-1">
          会計ごとの合計：
          {file.accountTotals.map((t, i) => (
            <span key={t.account}>
              {i > 0 ? "、" : ""}
              {t.account} {yen(t.amountThousandYen)}
            </span>
          ))}
          。明細の合計が各会計の合計と一致することを確認しています。分類（補助金・交付金・負担金など）は事項名から当サイトで分けたものです。最終確認日：{formatJapaneseDate(file.checkedAt)}
        </p>
      </div>

      <SectionCard title="事項を探す">
        <form onSubmit={onSubmit} key={params.toString()} className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="search" aria-label="負担金・補助金・交付金の検索">
          <label className="text-sm sm:col-span-3">
            <span className="mb-1 block text-xs text-on-surface-variant">事項名・款・目（空白区切りで複数語）</span>
            <input name="q" type="search" defaultValue={q} className={inputClass} />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-on-surface-variant">分類</span>
            <select name="kind" defaultValue={kind} className={inputClass}>
              <option value="">すべて</option>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-on-surface-variant">会計</span>
            <select name="account" defaultValue={account} className={inputClass}>
              <option value="">すべて</option>
              {file.accountTotals.map((t) => (
                <option key={t.account} value={t.account}>
                  {t.account}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            <button type="submit" className="min-h-11 w-full rounded-full bg-primary px-4 text-sm font-semibold text-on-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              検索
            </button>
          </div>
        </form>
        <p className="mt-3 text-sm text-on-surface-variant" aria-live="polite">
          {filtered.length}件・合計 {yen(total)}（金額の大きい順{sorted.length > 100 ? "に100件を表示" : ""}）
        </p>
        <ul className="mt-2 divide-y divide-outline-variant">
          {sorted.slice(0, 100).map((i) => (
            <li key={i.id} className="flex items-start justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 break-words">
                {i.name}
                <span className="block text-xs text-on-surface-variant">
                  {i.account}・{i.kan}
                  {i.moku ? `・${i.moku}` : ""}・{i.kind}（PDF {i.pdfPage}ページ）
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{yen(i.amountThousandYen)}</span>
            </li>
          ))}
        </ul>
      </SectionCard>
    </div>
  );
}
