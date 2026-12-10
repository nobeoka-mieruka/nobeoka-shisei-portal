/**
 * /bids 入札結果（建設工事・測量・建設コンサルタント等）。
 * 初回表示は件数・集計と直近の案件（virtual:bid-results-summary）。年度ごとの全件は検索するときに読み込む。
 * 値は延岡市（契約管理課）が公表した入札結果表のPDFに書かれたものだけ。落札率は当サイトで計算。
 */
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useLocation } from "react-router-dom";
import summary from "virtual:bid-results-summary";
import loaders from "virtual:bid-results-loaders";
import type { BidRecord } from "../lib/bidResultsData";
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

const yen = (n: number | null) => (n === null ? "記載なし" : `${n.toLocaleString("ja-JP")}円`);
const fyLabel = (fy: number) => toEraFiscalYearLabel(fy);
const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();

type Row = Omit<BidRecord, "bidders"> & { bidders?: BidRecord["bidders"] };

function BidCard({ r }: { r: Row }) {
  return (
    <li className="rounded-lg border border-outline-variant p-3">
      <p className="text-xs text-on-surface-variant">
        {r.openDate ? formatJapaneseDate(r.openDate) : "開札日 記載なし"}開札・{r.procurementCategory}
        {r.department ? `・${r.department}` : ""}
      </p>
      <h3 className="mt-0.5 break-words text-sm font-semibold text-on-surface">{r.title}</h3>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
        <dt className="text-on-surface-variant">方法・結果</dt>
        <dd>
          {r.method}・{r.result}
        </dd>
        {r.winner && (
          <>
            <dt className="text-on-surface-variant">落札者</dt>
            <dd className="break-words">{r.winner}</dd>
          </>
        )}
        <dt className="text-on-surface-variant">入札金額（税抜）</dt>
        <dd>{yen(r.bidAmountExclTax)}</dd>
        <dt className="text-on-surface-variant">落札金額（税込）</dt>
        <dd>{yen(r.awardAmountInclTax)}</dd>
        <dt className="text-on-surface-variant">予定価格（税込）</dt>
        <dd>{yen(r.plannedPrice)}</dd>
        {r.awardRatePercent !== null && (
          <>
            <dt className="text-on-surface-variant">落札率</dt>
            <dd>{r.awardRatePercent}%（当サイトで計算）</dd>
          </>
        )}
        <dt className="text-on-surface-variant">入札者</dt>
        <dd>{r.bidderCount}者</dd>
      </dl>
      {r.bidders && r.bidders.length > 0 && (
        <details className="mt-1 text-sm">
          <summary className={`cursor-pointer py-1 ${linkClass}`}>入札者の一覧（{r.bidders.length}者）</summary>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-xs text-on-surface-variant">
            {r.bidders.map((b, i) => (
              <li key={i} className="break-words">
                {b.name}：{b.amountExclTax === null ? "金額の記載なし" : `${b.amountExclTax.toLocaleString("ja-JP")}円（税抜）`}
                {b.note ? `（${b.note}）` : ""}
              </li>
            ))}
          </ol>
        </details>
      )}
      <p className="mt-1 text-xs">
        出典：
        <a href={r.source.pdfUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
          延岡市「{r.source.label}」（PDF、{r.source.pages.join("・")}ページ）
        </a>
      </p>
    </li>
  );
}

export function BidResultsPage() {
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  usePageTitle(seo);
  const [params, setParams] = useHydratedSearchParams();
  const q = params.get("q") ?? "";
  // ?id=bid-2026-… はサイト内検索・生成AIの根拠からのリンク（その1件だけを表示する）
  const id = params.get("id") ?? "";
  const idYear = Number(id.match(/^bid-(\d{4})-/)?.[1]) || 0;
  const fy = idYear || Number(params.get("year")) || summary.byYear[0]?.fiscalYear || 0;
  const method = params.get("method") ?? "";
  const category = params.get("category") ?? "";
  const [rows, setRows] = useState<BidRecord[] | null>(null);
  const searching = Boolean(q || params.get("year") || method || category || idYear);

  // 検索するときだけ、その年度の全件を読み込む
  useEffect(() => {
    if (!searching) return;
    let cancelled = false;
    setRows(null);
    loaders[String(fy)]?.().then((m) => {
      if (!cancelled) setRows(m.default);
    });
    return () => {
      cancelled = true;
    };
  }, [searching, fy]);

  const filtered = useMemo(() => {
    if (!rows) return null;
    const words = q.split(/\s+/).map(norm).filter(Boolean);
    return rows.filter((r) => {
      if (idYear) return r.id === id;
      if (method && r.method !== method) return false;
      if (category && r.procurementCategory !== category) return false;
      const hay = norm([r.title, r.winner ?? "", r.department ?? "", r.businessType ?? "", r.procurementCategory, ...r.bidders.map((b) => b.name)].join(" "));
      return words.every((w) => hay.includes(w));
    });
  }, [rows, q, method, category, id, idYear]);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const next = new URLSearchParams();
    for (const k of ["q", "year", "method", "category"]) {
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
      <h1 className="text-xl font-semibold text-on-surface sm:text-2xl">入札結果（建設工事等・清掃等業務）</h1>
      <p className="text-sm leading-relaxed text-on-surface-variant">
        延岡市（総合政策部 契約管理課）が公表している
        <a href={summary.sourceIndexUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
          入札結果
        </a>
        の入札結果表（PDF）から、案件名・入札方法・落札者・金額などを整理しています。値は公式PDFに書かれたものだけで、書かれていない項目は「記載なし」としています。
      </p>
      <div className="rounded-xl bg-surface-container-low p-3 text-xs leading-relaxed text-on-surface-variant">
        <p>
          収録 {summary.total}件（
          {summary.byYear.map((y, i) => (
            <span key={y.fiscalYear}>
              {i > 0 ? "、" : ""}
              {fyLabel(y.fiscalYear)} {y.cases}件
            </span>
          ))}
          ）。市の公表は令和7年度・令和8年度分のみです（それ以前の年度は市のサイトに掲載がありません）。物品の入札結果は、単価契約が多く様式も異なるため、まだ収録していません。
        </p>
        <p className="mt-1">
          「落札金額」は入札時の金額（入札金額に消費税を加えた額）で、実際の契約金額（変更契約を含む）とは異なる場合があります。「落札率」は入札金額÷入札書比較価格（いずれも税抜）で当サイトが計算した値です。
          入札の結果は、企業と議員・政治団体との関係や、行政との関係の良し悪しを示すものではありません。
        </p>
        <p className="mt-1">最終確認日：{formatJapaneseDate(summary.checkedAt)}</p>
      </div>

      <SectionCard title="年度ごとの件数">
        <ul className="space-y-1 text-sm">
          {summary.byYear.map((y) => (
            <li key={y.fiscalYear}>
              {fyLabel(y.fiscalYear)}：{y.cases}件（落札 {y.awarded}件・不調などで落札なし {y.notAwarded}件、落札金額の合計 {y.awardTotalInclTax.toLocaleString("ja-JP")}円）
              {y.firstOpenDate && y.lastOpenDate ? `、開札日 ${formatJapaneseDate(y.firstOpenDate)}〜${formatJapaneseDate(y.lastOpenDate)}` : ""}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-on-surface-variant">
          入札方法：{summary.methods.map((m) => `${m.label} ${m.count}件`).join("、")}
        </p>
      </SectionCard>

      <SectionCard title="入札結果を探す">
        <form onSubmit={onSubmit} key={params.toString()} className="grid grid-cols-1 gap-2 sm:grid-cols-4" role="search" aria-label="入札結果の検索">
          <label className="text-sm sm:col-span-4">
            <span className="mb-1 block text-xs text-on-surface-variant">案件名・落札者・入札者・担当課・業種（空白区切りで複数語）</span>
            <input name="q" type="search" defaultValue={q} className={inputClass} />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-on-surface-variant">年度</span>
            <select name="year" defaultValue={params.get("year") ?? ""} className={inputClass}>
              {summary.byYear.map((y) => (
                <option key={y.fiscalYear} value={y.fiscalYear}>
                  {fyLabel(y.fiscalYear)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-on-surface-variant">調達区分</span>
            <select name="category" defaultValue={category} className={inputClass}>
              <option value="">すべて</option>
              {summary.categories.map((c) => (
                <option key={c.label} value={c.label}>
                  {c.label}（{c.count}件）
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-on-surface-variant">入札方法</span>
            <select name="method" defaultValue={method} className={inputClass}>
              <option value="">すべて</option>
              {summary.methods.map((m) => (
                <option key={m.label} value={m.label}>
                  {m.label}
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
        {searching && (
          <div className="mt-3" aria-live="polite">
            {filtered === null ? (
              <p className="text-sm text-on-surface-variant">読み込み中…</p>
            ) : (
              <>
                <p className="text-sm text-on-surface-variant">
                  {fyLabel(fy)}：{filtered.length}件{filtered.length > 50 ? "（新しい順に50件を表示）" : ""}
                </p>
                <ul className="mt-2 space-y-2">
                  {filtered.slice(0, 50).map((r) => (
                    <BidCard key={r.id} r={r} />
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </SectionCard>

      {!searching && (
        <SectionCard title="直近の入札結果">
          <ul className="space-y-2">
            {summary.latest.map((r) => (
              <BidCard key={r.id} r={r} />
            ))}
          </ul>
        </SectionCard>
      )}
    </div>
  );
}
