import { useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import policyProgressData from "../data/mayorPolicyProgress.json";
import mayorPromisesData from "../data/mayorPromises.json";
import mayorPromiseMeasuresData from "../data/mayorPromiseMeasures.json";
import type {
  MayorPolicyProgressData,
  MayorPromiseItem,
  MayorPromiseMeasureSnapshot,
  MayorPromiseStatusLabel,
  MayorPromisesData,
} from "../types";
import { BackLink } from "../components/BackLink";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { StatCard } from "../components/StatCard";
import { GlossaryNote } from "../components/GlossaryNote";
import { SearchBar } from "../components/SearchBar";
import { FilterSelect } from "../components/FilterSelect";
import { CorrectionRequestButton } from "../components/CorrectionRequestButton";
import { PromiseCard } from "../components/mayor/PromiseCard";
import { MayorPromiseStatusBadge } from "../components/mayor/MayorPromiseStatusBadge";
import { GlobeIcon } from "../components/icons";
import { usePageTitle } from "../hooks/usePageTitle";
import { formatJapaneseDate, toFiscalYearLabel } from "../config/site";
import { getSeoForPath } from "../lib/seo";
import {
  aggregateCategoryStatus,
  isPromiseBudgetConfirmed,
  isPromiseBillConfirmed,
  hasPromiseCompletedMeasure,
} from "../lib/mayorPromiseStatus";
import {
  groupPromisesByAwaitingBudgetSource,
  summarizeBillLinkage,
  summarizeBudgetLinkage,
} from "../lib/mayorPromiseLinkage";
import {
  MAYOR_PROMISE_GLOSSARY,
  MAYOR_PROMISE_LEVELS,
  MAYOR_PROMISE_SCALE_NOTE,
  mayorPromiseCounts,
} from "../lib/mayorPromiseTerms";

const data = policyProgressData as MayorPolicyProgressData;
const promisesData = mayorPromisesData as MayorPromisesData;
const promises = promisesData.promises;
const promiseMeasures = mayorPromiseMeasuresData as MayorPromiseMeasureSnapshot[];

const isBudgetConfirmed = isPromiseBudgetConfirmed;
const isBillConfirmed = isPromiseBillConfirmed;
/**
 * Phase208：議案側の状況の内訳。「対応する議案そのものを特定できた」件数（isBillConfirmed）だけでは、
 * 「事業費が当初予算の議案に含まれることを確認済み」と「まだ確認できていない」が同じ数に
 * 埋もれてしまうため、市民向けに3区分で併記する。判定は src/lib/mayorPromiseLinkage.ts に集約。
 */
const billLinkageSummary = summarizeBillLinkage(promises);
/**
 * Phase213：予算側の内訳。「予算額まで特定できた」件数だけを出すと、残りが「予算が無い」と
 * 読まれかねない。実際には多くが「事業ごとの予算額まで分かる公式資料をまだ確認できていない」
 * 資料待ちであるため、その件数を別に数えて併記する。判定は src/lib/mayorPromiseLinkage.ts に集約。
 */
const budgetLinkageSummary = summarizeBudgetLinkage(promises);
/**
 * Phase215：資料待ちは「1本の資料を全員で待っている」状態ではないため、待っている資料ごとの
 * 内訳も併せて出す。総数（budgetLinkageSummary.awaitingSource）と、その内訳で最も多い資料の
 * 件数は別の数であり、内訳を並べて示すことで片方だけを総数と読み違えないようにする。
 * 件数はいずれも src/lib/mayorPromiseLinkage.ts の判定から算出し、固定値は持たない。
 */
const awaitingBudgetSourceGroups = groupPromisesByAwaitingBudgetSource(promises);

function hasCompletedMeasure(promiseId: string): boolean {
  return hasPromiseCompletedMeasure(promiseId, promiseMeasures);
}

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** 「進捗が動いている」区分を優先し、確認中・未着手を後ろに置く表示順。 */
const STATUS_DISPLAY_ORDER: MayorPromiseStatusLabel[] = [
  "達成",
  "実施済み",
  "進行中",
  "一部実施",
  "方針変更",
  "検討中",
  "未着手",
  "確認中",
];

type PresenceFilterValue = "yes" | "no";

const presenceOptions: { value: PresenceFilterValue; label: string }[] = [
  { value: "yes", label: "あり" },
  { value: "no", label: "なし" },
];

/**
 * Phase208：議案の絞り込みだけは「なし」と表示しない。この絞り込みが見ているのは
 * relatedBillVoteIds（当サイトが個別の議案まで紐付けられたか）であり、
 * 「その公約に関係する議案が存在しない」という意味ではないため、
 * 「議案リンクあり／リンクは確認中」という表現にする。
 */
const billPresenceOptions: { value: PresenceFilterValue; label: string }[] = [
  { value: "yes", label: "議案リンクあり" },
  { value: "no", label: "リンクは確認中" },
];

const documentByKey = new Map(promisesData.documents.map((d) => [d.key, d]));

function evidenceLabelsFor(promise: MayorPromiseItem): string[] {
  return promise.evidenceItems
    .map((ev) => documentByKey.get(ev.documentKey)?.label)
    .filter((l): l is string => !!l);
}

export function MayorPolicyProgressPage() {
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  usePageTitle(seo);

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [categoryId, setCategoryId] = useState("all");
  const [evidence, setEvidence] = useState("all");
  const [hasBill, setHasBill] = useState("all");
  const [hasQuestion, setHasQuestion] = useState("all");
  const [fiscalYear, setFiscalYear] = useState("all");

  const statusOptions = useMemo(() => {
    const present = new Set(promises.map((p) => p.statusLabel));
    return STATUS_DISPLAY_ORDER.filter((s) => present.has(s)).map((s) => ({ value: s, label: s }));
  }, []);

  const categoryOptions = useMemo(
    () => promisesData.categories.map((c) => ({ value: c.id, label: c.title })),
    [],
  );

  const fiscalYearOptions = useMemo(
    () =>
      Array.from(new Set(promises.map((p) => toFiscalYearLabel(p.lastVerified))))
        .sort((a, b) => b.localeCompare(a, "ja"))
        .map((y) => ({ value: y, label: y })),
    [],
  );

  const hasActiveFilter =
    query !== "" ||
    status !== "all" ||
    categoryId !== "all" ||
    evidence !== "all" ||
    hasBill !== "all" ||
    hasQuestion !== "all" ||
    fiscalYear !== "all";

  const clearFilters = () => {
    setQuery("");
    setStatus("all");
    setCategoryId("all");
    setEvidence("all");
    setHasBill("all");
    setHasQuestion("all");
    setFiscalYear("all");
  };

  const matchesPromise = useMemo(() => {
    const q = query.trim();
    return (p: MayorPromiseItem): boolean => {
      const matchesQuery =
        q === "" ||
        p.promiseText.includes(q) ||
        (p.citizenSummary ?? "").includes(q) ||
        p.categoryTitle.includes(q) ||
        p.progressSummary.some((s) => s.includes(q)) ||
        (p.notes ?? "").includes(q) ||
        evidenceLabelsFor(p).some((l) => l.includes(q));
      const matchesStatus = status === "all" || p.statusLabel === status;
      const matchesCategory = categoryId === "all" || p.categoryId === categoryId;
      const matchesEvidence =
        evidence === "all" || (evidence === "yes" ? p.evidenceItems.length > 0 : p.evidenceItems.length === 0);
      const matchesBill =
        hasBill === "all" ||
        (hasBill === "yes" ? (p.relatedBillVoteIds?.length ?? 0) > 0 : (p.relatedBillVoteIds?.length ?? 0) === 0);
      const matchesQuestion =
        hasQuestion === "all" ||
        (hasQuestion === "yes"
          ? (p.relatedQuestionIds?.length ?? 0) > 0
          : (p.relatedQuestionIds?.length ?? 0) === 0);
      const matchesFiscalYear = fiscalYear === "all" || toFiscalYearLabel(p.lastVerified) === fiscalYear;
      return (
        matchesQuery &&
        matchesStatus &&
        matchesCategory &&
        matchesEvidence &&
        matchesBill &&
        matchesQuestion &&
        matchesFiscalYear
      );
    };
  }, [query, status, categoryId, evidence, hasBill, hasQuestion, fiscalYear]);

  const filteredPromises = useMemo(() => promises.filter(matchesPromise), [matchesPromise]);

  const statusCounts = useMemo(() => {
    const counts = new Map<MayorPromiseStatusLabel, number>();
    for (const p of promises) {
      counts.set(p.statusLabel, (counts.get(p.statusLabel) ?? 0) + 1);
    }
    return counts;
  }, []);

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />
      <BackLink to="/mayor" label="市長情報に戻る" />

      <div className="rounded-2xl bg-gradient-to-br from-primary-container to-surface-container-low p-5 shadow-e1 sm:p-6">
        <h1 className="text-xl font-semibold text-on-primary-container sm:text-2xl">市長公約の進捗状況</h1>
        <p className="mt-1 text-sm text-on-primary-container/80">
          市長の選挙公約、市長本人の進捗公表、延岡市の施政方針・予算書などの公開情報を整理しています。サイト独自の採点や達成率の算定は行っていません。
        </p>
      </div>

      {/* Phase140項目1・2：市民向け要約。専門的な集計表（下の「公式資料でどこまで追跡できて
          いるか」）を読む前に、まずここで全体像をつかめるようにする。数値はすべて既存データ
          からその場で計算しており、固定値のハードコードはしていない。 */}
      <div className="rounded-xl border border-primary/30 bg-primary-container/40 p-4 sm:p-5">
        <p className="text-sm font-semibold text-on-surface">まずここを見る</p>
        <p className="mt-1.5 text-sm leading-relaxed text-on-surface">
          市長公約は3つの階層で数えています。いちばん大きな区分が
          <strong className="font-semibold">{MAYOR_PROMISE_LEVELS.policyArea.label}{mayorPromiseCounts.policyArea}件</strong>
          、それを1件ずつに分けたものが
          <strong className="font-semibold">{MAYOR_PROMISE_LEVELS.promise.label}{mayorPromiseCounts.promise}件</strong>
          、さらに各{MAYOR_PROMISE_LEVELS.promise.label}に含まれる具体的な事業・取組みが
          <strong className="font-semibold">{MAYOR_PROMISE_LEVELS.measure.label}{mayorPromiseCounts.measure}件</strong>
          です。数え方が違うだけで、どれか1つが正しい「公約数」というわけではありません。
        </p>
        <p className="mt-2 text-sm leading-relaxed text-on-surface">
          {MAYOR_PROMISE_LEVELS.promise.label}{mayorPromiseCounts.promise}件のうち、具体的な取組の内容までは
          <strong className="font-semibold text-on-surface">{promises.filter((p) => promiseMeasures.some((m) => m.promiseId === p.id)).length}件すべて</strong>
          で確認できています。その先の「予算額」まで特定できたのは
          <strong className="font-semibold text-on-surface">{promises.filter(isBudgetConfirmed).length}件</strong>
          （このほか
          <strong className="font-semibold text-on-surface">{budgetLinkageSummary.awaitingSource}件</strong>
          は、事業ごとの予算額まで分かる公式資料を当サイトがまだ確認できていない「資料待ち」で、予算が無いという意味ではありません）
          、「対応する議案」まで特定できたのは
          <strong className="font-semibold text-on-surface">{promises.filter(isBillConfirmed).length}件</strong>
          （このほか
          <strong className="font-semibold text-on-surface">{billLinkageSummary.noSeparateBillConfirmed}件</strong>
          は、事業費が当初予算の議案に含まれており、事業ごとに単独で議決された議案は無いことを確認済みです）
          、「完了した成果」まで確認できたのは
          <strong className="font-semibold text-on-surface">{promises.filter((p) => hasCompletedMeasure(p.id)).length}件</strong>
          です。残りは「まだ実施の途中」「予算・議案が制度上発生しない措置」等の理由で、公式資料との直接のつながりを特定できていないだけであり、「達成していない」という意味ではありません。
        </p>
      </div>

      <GlossaryNote
        term="進捗状況の表示"
        definition="「未着手」は、市長本人の公表資料等で着手していないことが確認できた場合に使います。まだ確認できていない場合は「確認中」と表示し、「未着手」とは区別しています（「確認中」は0件・未達成を意味しません）。"
      />

      <GlossaryNote term={MAYOR_PROMISE_GLOSSARY.term} definition={MAYOR_PROMISE_GLOSSARY.definition} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard
          label={MAYOR_PROMISE_LEVELS.policyArea.statLabel}
          value={mayorPromiseCounts.policyArea}
          unit="件"
          hint={`${MAYOR_PROMISE_LEVELS.policyArea.definition}${MAYOR_PROMISE_SCALE_NOTE}`}
        />
        <StatCard
          label={MAYOR_PROMISE_LEVELS.promise.statLabel}
          value={mayorPromiseCounts.promise}
          unit="件"
          hint={`${MAYOR_PROMISE_LEVELS.promise.definition}${MAYOR_PROMISE_SCALE_NOTE}`}
        />
        <StatCard
          label={MAYOR_PROMISE_LEVELS.measure.statLabel}
          value={mayorPromiseCounts.measure}
          unit="件"
          hint={`${MAYOR_PROMISE_LEVELS.measure.definition}${MAYOR_PROMISE_SCALE_NOTE}`}
        />
        {[...statusCounts.entries()]
          .sort((a, b) => STATUS_DISPLAY_ORDER.indexOf(a[0]) - STATUS_DISPLAY_ORDER.indexOf(b[0]))
          .map(([label, count]) => (
            <StatCard key={label} label={label} value={count} unit="件" />
          ))}
      </div>

      {/* Phase135-R項目8：公約→施策→予算→議案→成果の追跡到達度。「議案1件」等が「他の公約に
          議案が存在しない」ことを意味しないよう、注記で明示する（誤読防止）。上の「まずここを
          見る」で要約済みのため、ここは詳細版（第2層）として位置づける。 */}
      <SectionCard title="公式資料でどこまで追跡できているか（詳細）">
        <p className="mb-3 text-xs leading-relaxed text-on-surface-variant">
          各{MAYOR_PROMISE_LEVELS.promise.label}について、公式資料で「具体的な施策」「予算」「議案」「成果（完了した施策）」のどこまで直接の対応関係を確認できたかを集計しています。件数が少ない項目（議案・成果）は「対応する議案・成果が存在しない」という意味ではなく、「現時点で当サイトが公式資料との直接の関連を確認できたのがこの件数」という意味です。多くの施策は市長の予算執行権限内の措置（要綱制定・人事配置等）であり、性質上、独立した議案を伴わない場合があります。
        </p>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg bg-surface-container-low p-3">
            <dt className="text-xs text-on-surface-variant">{MAYOR_PROMISE_LEVELS.measure.label}まで確認</dt>
            <dd className="mt-0.5 text-lg font-semibold text-on-surface">
              {promises.filter((p) => promiseMeasures.some((m) => m.promiseId === p.id)).length}
              <span className="text-xs font-normal text-on-surface-variant">／{mayorPromiseCounts.promise}件の{MAYOR_PROMISE_LEVELS.promise.label}</span>
            </dd>
          </div>
          <div className="rounded-lg bg-surface-container-low p-3">
            <dt className="text-xs text-on-surface-variant">予算まで確認</dt>
            <dd className="mt-0.5 text-lg font-semibold text-on-surface">
              {promises.filter(isBudgetConfirmed).length}
              <span className="text-xs font-normal text-on-surface-variant">／{mayorPromiseCounts.promise}件の{MAYOR_PROMISE_LEVELS.promise.label}</span>
              {/* Phase213：残りを「予算なし」と読ませないため、資料待ちの件数を分けて示す。 */}
              <p className="mt-1 text-xs font-normal leading-relaxed text-on-surface-variant">
                関連議案に金額の記載あり：{budgetLinkageSummary.amountInRelatedBills}件／予算資料の確認待ち：
                {budgetLinkageSummary.awaitingSource}件
              </p>
            </dd>
          </div>
          <div className="rounded-lg bg-surface-container-low p-3">
            <dt className="text-xs text-on-surface-variant">議案まで確認</dt>
            <dd className="mt-0.5 text-lg font-semibold text-on-surface">
              {promises.filter(isBillConfirmed).length}
              <span className="text-xs font-normal text-on-surface-variant">／{mayorPromiseCounts.promise}件の{MAYOR_PROMISE_LEVELS.promise.label}</span>
              {/* Phase208：内部コードは出さず、実態を市民向けの言葉で併記する。 */}
              <p className="mt-1 text-xs font-normal leading-relaxed text-on-surface-variant">
                予算議案に含まれることを確認：{billLinkageSummary.noSeparateBillConfirmed}件／追加確認中：
                {billLinkageSummary.underReview + billLinkageSummary.sourceNotFound}件
              </p>
            </dd>
          </div>
          <div className="rounded-lg bg-surface-container-low p-3">
            <dt className="text-xs text-on-surface-variant">成果（完了した{MAYOR_PROMISE_LEVELS.measure.label}）まで確認</dt>
            <dd className="mt-0.5 text-lg font-semibold text-on-surface">
              {promises.filter((p) => hasCompletedMeasure(p.id)).length}
              <span className="text-xs font-normal text-on-surface-variant">／{mayorPromiseCounts.promise}件の{MAYOR_PROMISE_LEVELS.promise.label}</span>
            </dd>
          </div>
        </dl>
        {/* Phase215：「予算資料の確認待ち」の合計と、待っている資料ごとの件数は別の数え方。
            片方だけを見て総数と読み違えないよう、合計と内訳を同じ場所に並べて示す。
            件数はすべて src/lib/mayorPromiseLinkage.ts の判定から算出しており、固定値ではない。 */}
        {awaitingBudgetSourceGroups.length > 0 && (
          <div className="mt-3 rounded-lg border border-outline-variant p-3">
            <p className="text-xs leading-relaxed text-on-surface">
              「予算資料の確認待ち」{budgetLinkageSummary.awaitingSource}件（
              {MAYOR_PROMISE_LEVELS.promise.label}
              {mayorPromiseCounts.promise}
              件のうち）が待っている資料の内訳です。1本の資料をすべてが待っているわけではないため、資料ごとの件数と合計は別の数です（資料ごとの件数を足すと
              {budgetLinkageSummary.awaitingSource}件になります）。
            </p>
            <ul className="mt-2 space-y-1 text-xs leading-relaxed text-on-surface-variant">
              {awaitingBudgetSourceGroups.map((group) => (
                <li key={group.source}>
                  {group.source}：{group.promiseIds.length}件
                </li>
              ))}
            </ul>
          </div>
        )}
      </SectionCard>

      <div className="space-y-3 rounded-xl bg-surface-container-low p-4 sm:p-5">
        <SearchBar
          value={query}
          onChange={setQuery}
          label={`${MAYOR_PROMISE_LEVELS.promise.label}をキーワードで検索`}
          placeholder="子育て、医療、交通など"
        />
        <div className="flex flex-wrap items-center gap-2">
          <FilterSelect label="進捗状況" value={status} onChange={setStatus} options={statusOptions} />
          <FilterSelect label="政策分野" value={categoryId} onChange={setCategoryId} options={categoryOptions} />
          <FilterSelect label="根拠資料の有無" value={evidence} onChange={setEvidence} options={presenceOptions} />
          <FilterSelect label="関連議案リンクの状況" value={hasBill} onChange={setHasBill} options={billPresenceOptions} />
          <FilterSelect
            label="関連一般質問の有無"
            value={hasQuestion}
            onChange={setHasQuestion}
            options={presenceOptions}
          />
          <FilterSelect label="確認年度" value={fiscalYear} onChange={setFiscalYear} options={fiscalYearOptions} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-on-surface-variant">
            {filteredPromises.length > 0
              ? `${filteredPromises.length}件の${MAYOR_PROMISE_LEVELS.promise.label}が見つかりました`
              : `条件に一致する${MAYOR_PROMISE_LEVELS.promise.label}は見つかりませんでした。`}
          </p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearFilters}
              className={`shrink-0 rounded-full border border-outline-variant px-4 py-2.5 text-sm font-medium text-on-surface-variant transition hover:bg-surface-container-high ${linkClass}`}
            >
              条件をリセット
            </button>
          )}
        </div>
      </div>

      <ul className="space-y-4">
        {data.policies.map((policy) => {
          const items = promises.filter((p) => p.categoryTitle === policy.title && matchesPromise(p));
          const anchor = promisesData.categories.find((c) => c.id === policy.id)?.anchor;
          const categoryStatus = aggregateCategoryStatus(promises, policy.id);
          if (hasActiveFilter && items.length === 0) return null;
          return (
            <li
              key={policy.id}
              id={anchor}
              className="scroll-mt-20 rounded-xl bg-surface-container-low p-4 shadow-e1 sm:p-5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-on-surface">{policy.title}</h2>
                {categoryStatus && <MayorPromiseStatusBadge status={categoryStatus} />}
              </div>

              <p className="mt-3 text-xs font-medium text-on-surface-variant">現在の状況</p>
              <p className="mt-1 text-sm text-on-surface">{policy.currentStatus}</p>

              <p className="mt-3 text-xs font-medium text-on-surface-variant">根拠資料</p>
              <p className="mt-1 text-sm text-on-surface-variant">{policy.evidenceLabel}</p>

              <div className="mt-3 flex flex-wrap gap-2">
                {data.documents.map((doc) => (
                  <a
                    key={doc.url}
                    href={doc.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${doc.label}のPDFを新しいタブで開く`}
                    className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border border-outline-variant px-3 py-1.5 text-xs font-medium text-on-surface-variant transition hover:bg-surface-container-high ${linkClass}`}
                  >
                    <GlobeIcon className="h-3.5 w-3.5" />
                    PDFを見る（{doc.label}）
                  </a>
                ))}
              </div>

              {items.length > 0 ? (
                <ul className="mt-4 space-y-3 border-t border-outline-variant pt-4">
                  {items.map((p) => (
                    <PromiseCard
                      key={p.id}
                      promise={p}
                      documents={promisesData.documents}
                      hasCompletedMeasure={hasCompletedMeasure(p.id)}
                    />
                  ))}
                </ul>
              ) : (
                hasActiveFilter && (
                  <p className="mt-4 border-t border-outline-variant pt-4 text-sm text-on-surface-variant">
                    条件に一致する{MAYOR_PROMISE_LEVELS.promise.label}はありません。
                  </p>
                )
              )}
            </li>
          );
        })}
      </ul>

      <SectionCard title="参考資料">
        <a
          href={data.referenceUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${data.referenceLabel}を新しいタブで開く`}
          className={`inline-flex min-h-11 items-center gap-1.5 text-sm text-primary underline ${linkClass}`}
        >
          <GlobeIcon className="h-4 w-4" />
          {data.referenceLabel}
        </a>
      </SectionCard>

      <p className="px-1 text-xs leading-relaxed text-on-surface-variant">
        このページは、市長の公約、市長本人が公表した進捗資料、延岡市の施政方針、予算書などを基に公開情報を整理したものです。市長本人の自己評価と、延岡市が公表した事実は区別して表示しています。掲載内容は、特定の政治家を支持、推薦、批判することを目的としたものではありません。
      </p>

      <p className="px-1 text-xs leading-relaxed text-on-surface-variant">
        資料の基準日：{formatJapaneseDate(data.referenceDate)}
        {data.lastVerified && <>／最終確認：{formatJapaneseDate(data.lastVerified)}</>}
      </p>

      <CorrectionRequestButton pageName="市長公約の進捗状況" />
    </div>
  );
}
