import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { useHydratedSearchParams } from "../hooks/useHydratedSearchParams";
import { Breadcrumbs } from "../components/Breadcrumbs";
import companiesData from "../data/companies.json";
import { toEraYearLabel } from "../config/site";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { usePageTitle } from "../hooks/usePageTitle";
import { getSeoForPath } from "../lib/seo";
import { loadPoliticalFundUnifiedDataset, sourceLinkLabel } from "../lib/politicalFundTransactionsData";
import {
  COUNTERPARTY_KIND_LABELS,
  categoryOf,
  counterpartyDisplayName,
  counterpartyKeyOf,
  pageLink,
} from "../lib/politicalFundTransactions";
import type { ResultMeta } from "../lib/politicalFundTransactions";
import {
  PERSON_VIEW_NOTICE,
  QUERY_INTENT_LABELS,
  counterpartyView,
  emptyMessageWithScope,
  fundGraph,
  organizationView,
  personView,
  runUnifiedSearch,
} from "../lib/politicalFundUnifiedSearch";
import type { CounterpartyListRow, ReportYearFigures, UnifiedDataset } from "../lib/politicalFundUnifiedSearch";
import type { PoliticalFundTransaction } from "../types/politicalFundTransactions";
import type { TransactionFilters } from "../lib/politicalFundTransactions";

const FundFlowGraph = lazy(() => import("../components/politicalFunds/FundFlowGraph"));

const yen = (n: number | null | undefined) => (n == null ? "確認中" : `${n.toLocaleString("ja-JP")}円`);
const era = (y: number) => `${toEraYearLabel(y)}分`;

const EXAMPLES = [
  "長友幸子議員の関連政治団体は、どの企業にいくら支払っていますか？",
  "株式会社ブロスに支払いをした議員の関連政治団体を教えてください",
  "国民民主党宮崎県総支部連合会から寄附を受けた政治団体を教えてください",
  "甲斐忠篤議員と有限会社河野印刷の過去3年間の資金取引を教えてください",
  "複数の議員の関連政治団体に共通する支出先を教えてください",
  "0982株式会社への支出目的と支払日を教えてください",
  "河野印刷 10万円以上",
];

const buttonClass =
  "inline-flex min-h-11 items-center rounded-full border border-outline-variant px-4 py-2 text-sm text-on-surface hover:bg-surface-container-high focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const linkClass = "text-primary underline underline-offset-2 hover:no-underline";
/** 一覧の行内リンク（タップ領域44px以上）。 */
const rowLinkClass = `inline-flex min-h-11 items-center ${linkClass}`;

/** 相手先（法人）に対応する企業マスターの項目（TASK-265）。明細の正規化名で照合し、名称の似ている別企業とは結び付けない。 */
function companyForView(view: { kind: string; items: PoliticalFundTransaction[] }): { id: string; corporateNumber: string | null } | undefined {
  if (view.kind !== "corporation") return undefined;
  const names = new Set(view.items.map((t) => t.counterpartyNameNormalized).filter((n): n is string => !!n));
  return (companiesData as { companies: { id: string; corporateNumber: string | null; counterpartyNames: string[] }[] }).companies.find((c) =>
    c.counterpartyNames.some((n) => names.has(n)),
  );
}

function orgName(ds: UnifiedDataset, id: string): string {
  return ds.organizations.find((o) => o.id === id)?.name ?? id;
}

/**
 * 日付の表示。県の「収支報告書の要旨」から寄附だけを収録した報告書（coverage の status が summary-income-only）の明細は、
 * 要旨に寄附年月日の記載が無いため「記載なし」と示す。報告書本体の明細で日付が null のものは、訂正印等で判読できなかったもの。
 */
function transactionDateLabel(ds: UnifiedDataset, t: PoliticalFundTransaction): string {
  if (t.date) return t.date;
  const status = ds.file.coverage.find((c) => c.reportId === t.reportId)?.status as string | undefined;
  return status === "summary-income-only" ? "日付の記載なし（要旨）" : "日付判読不能";
}

function TransactionCard({ ds, t }: { ds: UnifiedDataset; t: PoliticalFundTransaction }) {
  const key = counterpartyKeyOf(t);
  return (
    <li className="rounded-lg border border-outline-variant bg-surface p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold text-on-surface">{yen(t.amount)}</span>
        <span className="text-xs text-on-surface-variant">
          {transactionDateLabel(ds, t)}（{era(t.fiscalYear)}）
        </span>
      </div>
      <p className="mt-1 text-on-surface">
        <span className="mr-1 rounded bg-surface-container-high px-1.5 py-0.5 text-xs">{t.direction === "income" ? "収入" : "支出"}</span>
        {categoryOf(t)}
        {t.expenditureSubcategory ? `（${t.expenditureSubcategory}）` : ""}
      </p>
      <p className="mt-1">
        政治団体：
        <Link className={linkClass} to={`/political-funds/${t.organizationId}`}>
          {orgName(ds, t.organizationId)}
        </Link>
        {" ／ "}
        <Link className={linkClass} to={`/political-funds/search?org=${t.organizationId}`}>
          明細
        </Link>
      </p>
      <p className="mt-1">
        {t.direction === "income" ? "寄附者等" : "支出先"}：
        {key ? (
          <Link className={linkClass} to={`/political-funds/search?cp=${encodeURIComponent(key)}`}>
            {counterpartyDisplayName(t)}
          </Link>
        ) : (
          <span className="text-on-surface-variant">{counterpartyDisplayName(t)}</span>
        )}
      </p>
      {t.purpose ? <p className="mt-1">支出の目的：{t.purpose}</p> : null}
      <p className="mt-1 text-xs text-on-surface-variant">
        {t.verificationStatus === "verified" ? "ページ画像と照合済み" : "未照合（確定値に含めない）"}
        {t.correctionStatus === "corrected" ? "／訂正後の記載" : ""}
        {t.correctionStatus === "superseded" ? "／訂正前の記載（確定値に含めない）" : ""}
      </p>
      {t.notes ? <p className="mt-1 text-xs text-on-surface-variant">備考：{t.notes}</p> : null}
      <a className={`mt-2 inline-flex min-h-11 items-center ${linkClass}`} href={pageLink(t)} target="_blank" rel="noopener noreferrer">
        {sourceLinkLabel(t.sourceUrl)} {t.pageNumber}ページ（新しいタブ）
      </a>
    </li>
  );
}

function TransactionList({ ds, items }: { ds: UnifiedDataset; items: PoliticalFundTransaction[] }) {
  if (!items.length) return null;
  return (
    <ul className="grid gap-2 md:grid-cols-2">
      {items.map((t) => (
        <TransactionCard key={t.id} ds={ds} t={t} />
      ))}
    </ul>
  );
}

function MetaNotice({ meta, items }: { meta: ResultMeta; items: PoliticalFundTransaction[] }) {
  const withheld = items.filter((t) => t.counterpartyKind === "individual" || t.counterpartyKind === "unclassified").length;
  const noCounterparty = items.filter((t) => t.counterpartyKind === "unknown").length;
  return (
    <div className="mt-3 space-y-1 rounded-lg bg-surface-container p-3 text-xs text-on-surface-variant">
      {meta.emptyMessage ? <p className="text-sm font-semibold text-on-surface">{meta.emptyMessage}</p> : null}
      <p>{meta.coverage.description}</p>
      <p>
        確定値に含めた明細：{meta.verification.confirmedCount}件。未照合（確定値から除外）：{meta.verification.unverifiedCount}件
        {meta.verification.unverifiedCount ? `（${yen(meta.verification.unverifiedAmount)}）` : ""}。訂正前の記載（除外）：
        {meta.verification.supersededCount}件。
      </p>
      <p>
        名称非掲載の相手先（個人・法人格を確認できない相手先）：{withheld}件。相手先の記載がない明細：{noCounterparty}件。
      </p>
      {meta.yearsCovered.length ? <p>該当明細の年分：{meta.yearsCovered.map(era).join("・")}</p> : null}
    </div>
  );
}

function CounterpartyRows({ rows, title }: { rows: CounterpartyListRow[]; title: string }) {
  if (!rows.length) return <p className="text-sm text-on-surface-variant">{title}：収録資料内に該当明細なし</p>;
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold text-on-surface">{title}</h3>
      <ul className="space-y-1 text-sm">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-wrap justify-between gap-2 border-b border-outline-variant py-1">
            {r.named ? (
              <Link className={rowLinkClass} to={`/political-funds/search?cp=${encodeURIComponent(r.key)}`}>
                {r.label}
              </Link>
            ) : (
              <span className="text-on-surface-variant">{r.label}</span>
            )}
            <span>
              {yen(r.amount)}（{r.count}件、{r.years.map(era).join("・")}）
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FiguresCards({ figures }: { figures: ReportYearFigures[] }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {figures.map((f) => (
        <li key={f.reportId} className="rounded-lg border border-outline-variant p-3 text-sm">
          <p className="font-semibold">{era(f.fiscalYear)}（報告書の記載額）</p>
          <p>本年の収入額：{yen(f.totalIncome)}</p>
          <p className="text-xs text-on-surface-variant">うち寄附：{yen(f.donationIncome)}／寄附以外：{yen(f.nonDonationIncome)}</p>
          <p>支出総額：{yen(f.totalExpenditure)}</p>
          <p className="text-xs text-on-surface-variant">前年繰越（収入には含めない）：{yen(f.carriedOverFromPreviousYear)}</p>
          {f.sourceUrl ? (
            <a className={`inline-flex min-h-11 items-center text-xs ${linkClass}`} href={f.sourceUrl} target="_blank" rel="noopener noreferrer">
              {sourceLinkLabel(f.sourceUrl)}（新しいタブ）
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function GraphSection({ ds, filters }: { ds: UnifiedDataset; filters: TransactionFilters }) {
  const graph = useMemo(() => fundGraph(ds, filters), [ds, filters]);
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const edge = graph.edges.find((e) => e.id === selected);
  const items = edge ? ds.file.transactions.filter((t) => edge.transactionIds.includes(t.id)) : [];
  if (!graph.edges.length) return null;
  return (
    <SectionCard title="資金の流れの図">
      {open ? (
        <Suspense fallback={<p className="text-sm">図を読み込んでいます…</p>}>
          <FundFlowGraph graph={graph} selectedEdgeId={selected} onSelectEdge={setSelected} />
          {edge ? (
            <div className="mt-3">
              <h3 className="mb-2 text-sm font-semibold">選択した線の明細（{items.length}件）</h3>
              <TransactionList ds={ds} items={items} />
            </div>
          ) : null}
        </Suspense>
      ) : (
        <button type="button" className={buttonClass} onClick={() => setOpen(true)}>
          図を表示する
        </button>
      )}
    </SectionCard>
  );
}

export function PoliticalFundSearchPage() {
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  usePageTitle(seo);
  const [params, setParams] = useHydratedSearchParams();
  const q = params.get("q") ?? "";
  const personId = params.get("person");
  const cpKey = params.get("cp");
  const orgId = params.get("org");
  const [input, setInput] = useState("");
  const [ds, setDs] = useState<UnifiedDataset | null>(null);
  const [mode, setMode] = useState<"combined" | "per-organization">("per-organization");

  useEffect(() => {
    let alive = true;
    void loadPoliticalFundUnifiedDataset().then((d) => {
      if (alive) setDs(d);
    });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => setInput(q), [q]);

  const result = useMemo(() => (ds && q && !personId && !cpKey && !orgId ? runUnifiedSearch(ds, q) : null), [ds, q, personId, cpKey, orgId]);
  const pView = useMemo(() => (ds && personId ? personView(ds, personId) : null), [ds, personId]);
  const cView = useMemo(() => (ds && cpKey ? counterpartyView(ds, cpKey) : null), [ds, cpKey]);
  const oView = useMemo(() => (ds && orgId ? organizationView(ds, orgId) : null), [ds, orgId]);
  const graphFilters = useMemo<TransactionFilters | null>(() => {
    if (pView) return { organizationIds: pView.organizationIds };
    if (oView) return { organizationIds: [oView.organizationId] };
    if (cView) return { counterpartyKeys: [cView.key] };
    if (result?.items.length) return { organizationIds: result.organizations };
    return null;
  }, [pView, oView, cView, result]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setParams(input.trim() ? { q: input.trim() } : {});
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />
      <header>
        <h1 className="text-xl font-bold text-on-surface sm:text-2xl">政治資金の明細検索</h1>
        <p className="mt-2 text-sm text-on-surface-variant">
          宮崎県選挙管理委員会が公表した政治資金収支報告書（画像PDF）の明細を、ページ画像と照合して整理したものです。人物名・企業名・政治団体名・費目・年・金額で検索できます。
          {PERSON_VIEW_NOTICE}
        </p>
      </header>

      <SectionCard title="検索">
        <form onSubmit={submit} role="search" className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor="pf-search" className="sr-only">
            検索語
          </label>
          <input
            id="pf-search"
            type="search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="例：河野印刷　令和7年　／　〇〇議員 印刷費"
            className="min-h-11 w-full rounded-lg border border-outline bg-surface px-3 text-base text-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          />
          <button type="submit" className="min-h-11 shrink-0 rounded-lg bg-primary px-5 text-sm font-semibold text-on-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            検索
          </button>
        </form>
        <details className="mt-3 text-sm">
          <summary className="min-h-11 cursor-pointer py-2">質問の例（文章でも検索できます）</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {EXAMPLES.map((ex) => (
              <li key={ex}>
                <Link className={`${buttonClass} w-full`} to={`/political-funds/search?q=${encodeURIComponent(ex)}`}>
                  {ex}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      </SectionCard>

      {!ds ? <p className="text-sm">明細データを読み込んでいます…</p> : null}

      {ds && result ? (
        <SectionCard title={`検索結果：${QUERY_INTENT_LABELS[result.parsed.intent]}`}>
          {result.parsed.needsDisambiguation ? (
            <div>
              <p className="text-sm font-semibold">該当する人物が複数います。選んでください。</p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {result.parsed.entities.people
                  .filter((m) => m.needsDisambiguation)
                  .flatMap((m) => m.candidates)
                  .map((c) => (
                    <li key={c.id}>
                      <Link className={buttonClass} to={`/political-funds/search?person=${c.id}`}>
                        {c.name}
                        {c.hasLinkedOrganization ? "" : "（関連団体の収録なし）"}
                      </Link>
                    </li>
                  ))}
              </ul>
            </div>
          ) : null}
          {result.items.length ? (
            <>
              <p className="text-sm">
                確定値の合計（照合済みの明細のみ）：<strong>{yen(result.confirmedTotal)}</strong>（{result.items.length}件）。報告書の区分合計には、基準額未満で明細の記載がない分も含まれるため、この合計とは一致しません。
              </p>
              <ul className="mt-2 space-y-1 text-sm">
                {result.groups.slice(0, 30).map((g) => (
                  <li key={g.key} className="flex flex-wrap justify-between gap-2 border-b border-outline-variant py-1">
                    <span>{g.label.startsWith("pf-org-") ? orgName(ds, g.label) : g.label}</span>
                    <span>
                      {yen(g.amount)}（{g.count}件{g.organizationIds.length > 1 ? `、${g.organizationIds.length}団体` : ""}）
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-3">
                <TransactionList ds={ds} items={result.items} />
              </div>
            </>
          ) : null}
          <MetaNotice meta={result.meta} items={result.items} />
          {result.meta.emptyMessage && !result.parsed.needsDisambiguation ? (
            <p className="sr-only">{emptyMessageWithScope(result.meta)}</p>
          ) : null}
        </SectionCard>
      ) : null}

      {ds && pView ? (
        <SectionCard title={`人物：${pView.person?.name ?? personId}`}>
          <p className="rounded bg-surface-container p-2 text-sm">{pView.notice}</p>
          {pView.person ? (
            <p className="mt-2 text-sm">
              <Link className={linkClass} to={pView.person.profileHref}>
                プロフィール
              </Link>
            </p>
          ) : null}
          {pView.organizationIds.length === 0 ? (
            <p className="mt-2 text-sm">当サイトでIDにより紐付けた関連政治団体はありません（収録範囲内）。</p>
          ) : (
            <>
              <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="表示の切り替え">
                <button type="button" className={buttonClass} aria-pressed={mode === "per-organization"} onClick={() => setMode("per-organization")}>
                  団体別
                </button>
                <button type="button" className={buttonClass} aria-pressed={mode === "combined"} onClick={() => setMode("combined")}>
                  合算（団体間の資金移動を除く）
                </button>
              </div>
              {mode === "per-organization" ? (
                pView.perOrganization.map((o) => (
                  <div key={o.organizationId} className="mt-3">
                    <h3 className="mb-1 text-sm font-semibold">
                      <Link className={linkClass} to={`/political-funds/${o.organizationId}`}>
                        {orgName(ds, o.organizationId)}
                      </Link>
                    </h3>
                    <FiguresCards figures={o.figures} />
                  </div>
                ))
              ) : (
                <ul className="mt-3 grid gap-2 sm:grid-cols-3">
                  {pView.combined.map((c) => (
                    <li key={c.fiscalYear} className="rounded-lg border border-outline-variant p-3 text-sm">
                      <p className="font-semibold">{era(c.fiscalYear)}（{c.organizationCount}団体の合算）</p>
                      <p>本年の収入額：{yen(c.totalIncome)}</p>
                      <p>支出総額：{yen(c.totalExpenditure)}</p>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <CounterpartyRows rows={pView.donors} title="寄附元（明細）" />
                <CounterpartyRows rows={pView.payees} title="支出先（明細）" />
              </div>
              <h3 className="mt-4 text-sm font-semibold">明細（{pView.items.length}件）</h3>
              <TransactionList ds={ds} items={pView.items} />
              <MetaNotice meta={pView.meta} items={pView.items} />
            </>
          )}
        </SectionCard>
      ) : null}

      {ds && cView ? (
        <SectionCard title={`相手先：${cView.displayName}`}>
          <p className="text-sm text-on-surface-variant">
            区分：{COUNTERPARTY_KIND_LABELS[cView.kind]}／法人番号：{companyForView(cView)?.corporateNumber ?? cView.corporateNumber ?? "未確認"}
            {cView.originalNames.length > 1 ? `／報告書上の表記：${cView.originalNames.join("、")}` : ""}
          </p>
          {companyForView(cView) && (
            <Link to={`/companies/${companyForView(cView)!.id}`} className={`mt-1 inline-flex min-h-11 items-center text-sm text-primary underline ${linkClass}`}>
              この企業のプロフィール（年分別・費目別・原本の該当ページ）を見る
            </Link>
          )}
          <ul className="mt-2 grid gap-2 sm:grid-cols-3 text-sm">
            <li className="rounded-lg border border-outline-variant p-3">政治団体からの支払：{yen(cView.paidByGroups.amount)}（{cView.paidByGroups.count}件）</li>
            <li className="rounded-lg border border-outline-variant p-3">政治団体への寄附：{yen(cView.donationsReceived.amount)}（{cView.donationsReceived.count}件）</li>
            <li className="rounded-lg border border-outline-variant p-3">寄附以外の収入：{yen(cView.nonDonationIncome.amount)}（{cView.nonDonationIncome.count}件）</li>
          </ul>
          <h3 className="mt-3 text-sm font-semibold">政治団体別</h3>
          <ul className="text-sm">
            {Object.entries(cView.byOrganization).map(([id, b]) => (
              <li key={id} className="flex flex-wrap justify-between gap-2 border-b border-outline-variant py-1">
                <Link className={rowLinkClass} to={`/political-funds/${id}`}>
                  {orgName(ds, id)}
                </Link>
                <span>
                  {yen(b.amount)}（{b.count}件）
                </span>
              </li>
            ))}
          </ul>
          <h3 className="mt-3 text-sm font-semibold">関連する人物（参考・合算不可）</h3>
          <p className="text-xs text-on-surface-variant">1つの政治団体に複数の人物が関連する場合、同じ明細が複数の人物に表示されるため、人物別の金額は足し合わせないでください。</p>
          <ul className="flex flex-wrap gap-2 text-sm">
            {cView.politicianIds.map((id) => {
              const p = ds.people.find((x) => x.id === id);
              return (
                <li key={id}>
                  <Link className={buttonClass} to={`/political-funds/search?person=${id}`}>
                    {p?.name ?? id}
                  </Link>
                </li>
              );
            })}
          </ul>
          <h3 className="mt-3 text-sm font-semibold">明細（{cView.items.length}件）</h3>
          <TransactionList ds={ds} items={cView.items} />
          <MetaNotice meta={cView.meta} items={cView.items} />
        </SectionCard>
      ) : null}

      {ds && oView ? (
        <SectionCard title={`政治団体：${oView.name ?? orgId}`}>
          <p className="text-sm">
            <Link className={linkClass} to={`/political-funds/${oView.organizationId}`}>
              団体の詳細ページ
            </Link>
            {oView.dissolved ? "（解散済み）" : ""}
          </p>
          <p className="mt-1 text-sm">
            関連する人物：
            {oView.politicianIds.map((id) => (
              <Link key={id} className={`ml-2 ${linkClass}`} to={`/political-funds/search?person=${id}`}>
                {ds.people.find((p) => p.id === id)?.name ?? id}
              </Link>
            ))}
          </p>
          <div className="mt-3">
            <FiguresCards figures={oView.figures} />
          </div>
          <div className="mt-3">
            <CounterpartyRows rows={oView.counterparties} title="相手先（明細）" />
          </div>
          <p className="mt-2 text-xs text-on-surface-variant">
            当サイト収録の他の政治団体との資金移動：{oView.interGroupTransfers.length}件。訂正後の記載を含む明細：{oView.corrections.length}件。
          </p>
          <h3 className="mt-3 text-sm font-semibold">明細（{oView.items.length}件）</h3>
          <TransactionList ds={ds} items={oView.items} />
          <MetaNotice meta={oView.meta} items={oView.items} />
        </SectionCard>
      ) : null}

      {ds && graphFilters ? <GraphSection ds={ds} filters={graphFilters} /> : null}

      <p className="text-xs text-on-surface-variant">
        本ページは延岡市・宮崎県の公式サイトではありません。報告書の原本は宮崎県選挙管理委員会の公表PDFをご確認ください（PDFは当サイトに転載せず、リンクのみ掲載しています）。
        <Link className={`ml-1 ${linkClass}`} to="/political-funds">
          政治資金収支報告書の一覧へ
        </Link>
      </p>
    </div>
  );
}
