import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { EmptyState } from "../components/EmptyState";
import { LastUpdated } from "../components/LastUpdated";
import { usePageTitle } from "../hooks/usePageTitle";
import { useInitialSearchParams } from "../hooks/useHydratedSearchParams";
import { getSeoForPath } from "../lib/seo";
import {
  archivedOriginalUrl,
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABEL,
  resolveDocumentCategory,
  searchDocumentRegistry,
  type DocumentSearchHit,
} from "../lib/documentRegistry";
import { loadDocumentRegistry, type LoadedDocumentRegistry } from "../lib/documentRegistryLoader";
import type { DocumentCategory } from "../types/documentRegistry";

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const selectClass = `min-h-[44px] min-w-0 max-w-full rounded-lg border border-outline-variant bg-surface-container-low px-2 py-1.5 text-sm text-on-surface ${linkClass}`;

const PAGE_SIZE = 50;
const EXAMPLE_KEYWORDS = ["意見書", "防災", "実質公債費比率", "政治団体からの寄附", "人件費"];

function formatYen(value: number): string {
  return `${value.toLocaleString("ja-JP")}円`;
}

function documentPeriodLabel(hit: DocumentSearchHit): string | null {
  const d = hit.document;
  if (d.calendarYear != null) return `${d.calendarYear}年分`;
  if (d.fiscalYear != null) return `${d.fiscalYear}年度`;
  if (d.publishedAt) {
    const [y, m] = d.publishedAt.split("-");
    return m ? `${y}年${Number(m)}月` : `${y}年`;
  }
  return null;
}

/** 抽出方法のバッジ。色だけに頼らず文字で区別する。 */
function ExtractionBadge({ hit }: { hit: DocumentSearchHit }) {
  const { entry } = hit;
  if (entry.extractionMethod === "ocr") {
    return (
      <span className="rounded-full border border-tertiary bg-tertiary-container px-2 py-0.5 text-xs font-semibold text-on-tertiary-container">
        OCR（文字認識）
      </span>
    );
  }
  if (entry.extractionMethod === "structured") {
    return (
      <span className="rounded-full bg-secondary-container px-2 py-0.5 text-xs text-on-secondary-container">
        構造化データ
      </span>
    );
  }
  return (
    <span className="rounded-full bg-surface-container-highest px-2 py-0.5 text-xs text-on-surface-variant">
      PDF内蔵テキスト
    </span>
  );
}

function VerificationBadge({ hit }: { hit: DocumentSearchHit }) {
  const v = hit.entry.verificationStatus;
  const label = v === "verified" ? "原資料と照合済み" : v === "spot-checked" ? "一部照合済み" : "未照合";
  return (
    <span className="rounded-full bg-surface-container-high px-2 py-0.5 text-xs text-on-surface-variant">{label}</span>
  );
}

function HitItem({ hit, personNames }: { hit: DocumentSearchHit; personNames: Map<string, string> }) {
  const { document: doc, entry, highlight } = hit;
  const period = documentPeriodLabel(hit);
  return (
    <li className="rounded-lg bg-surface-container-low p-3">
      <p className="text-sm font-medium text-on-surface [overflow-wrap:anywhere]">{doc.title}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-primary-container px-2 py-0.5 text-xs text-on-primary-container">
          {DOCUMENT_CATEGORY_LABEL[doc.category]}
        </span>
        {period && <span className="text-xs text-on-surface-variant">{period}</span>}
        <span className="text-xs text-on-surface-variant">{entry.page != null ? `p.${entry.page}` : "掲載ページ未登録"}</span>
        <ExtractionBadge hit={hit} />
        <VerificationBadge hit={hit} />
      </div>

      {entry.itemLabel && entry.amountYen != null ? (
        <p className="mt-1 text-sm text-on-surface">
          {highlight ? (
            <>
              {highlight.before}
              <mark className="rounded bg-tertiary-container px-0.5 text-on-tertiary-container">{highlight.match}</mark>
              {highlight.after}
            </>
          ) : (
            entry.itemLabel
          )}
          ：<span className="font-semibold">{formatYen(entry.amountYen)}</span>
          {entry.amountStatus === "confirmed" ? (
            <span className="ml-1 text-xs text-on-surface-variant">（原資料と照合済みの登録値）</span>
          ) : (
            <span className="ml-1 text-xs font-semibold text-on-surface">（未確認の値）</span>
          )}
        </p>
      ) : highlight ? (
        <p className="mt-1 text-sm leading-relaxed text-on-surface-variant [overflow-wrap:anywhere]">
          {highlight.before}
          <mark className="rounded bg-tertiary-container px-0.5 text-on-tertiary-container">{highlight.match}</mark>
          {highlight.after}
        </p>
      ) : (
        <p className="mt-1 text-sm leading-relaxed text-on-surface-variant [overflow-wrap:anywhere]">{entry.text}</p>
      )}

      {hit.matchedPersonIds.length > 0 && (
        <p className="mt-1 text-xs text-on-surface-variant">
          関連人物として一致：{hit.matchedPersonIds.map((id) => personNames.get(id) ?? id).join("、")}
        </p>
      )}
      {entry.extractionMethod === "ocr" && (
        <p className="mt-1 text-xs text-on-surface-variant">
          OCR（文字認識）による文字起こしのため、人名・数字等の誤認識を含む可能性があります。必ず原資料でご確認ください。
        </p>
      )}
      <p className="mt-1 text-xs">
        <a href={hit.pageUrl} target="_blank" rel="noopener noreferrer" className={`text-primary underline ${linkClass}`}>
          {entry.page != null ? `原資料（PDF）の${entry.page}ページを開く` : "原資料（PDF）を開く"}
        </a>
        {archivedOriginalUrl(doc.sourceUrl) && (
          <span className="ml-2 text-on-surface-variant">※公式サイトの原本を保存したインターネットアーカイブ版へのリンクです</span>
        )}
        {doc.sourceAvailability === "removed" && (
          <span className="ml-2 text-on-surface-variant">※公式サイトでの掲載は終了しています（リンク切れの可能性）</span>
        )}
      </p>
    </li>
  );
}

export function DocumentSearchPage() {
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  usePageTitle(seo);
  const [, setSearchParams] = useSearchParams();

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<DocumentCategory | "">("");
  const [org, setOrg] = useState("");
  const [person, setPerson] = useState("");
  const [year, setYear] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [data, setData] = useState<LoadedDocumentRegistry | null>(null);
  const [loadError, setLoadError] = useState(false);

  const applied = useInitialSearchParams((params) => {
    setQuery(params.get("q") ?? "");
    setCategory(resolveDocumentCategory(params.get("category")) ?? "");
    setOrg(params.get("org") ?? "");
    setPerson(params.get("person") ?? "");
    setYear(/^\d{4}$/.test(params.get("year") ?? "") ? (params.get("year") as string) : "");
  });

  // 索引はページ表示後に読み込む（初期表示のJavaScriptに含めない）。
  useEffect(() => {
    let cancelled = false;
    loadDocumentRegistry()
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 条件をURLへ反映する（共有・戻る操作用）。アクセス時のURLを反映する前には書き戻さない。
  useEffect(() => {
    if (!applied) return;
    const timer = setTimeout(() => {
      const next = new URLSearchParams();
      if (query.trim()) next.set("q", query.trim());
      if (category) next.set("category", category === "political-fund-report" ? "political-fund" : category);
      if (org) next.set("org", org);
      if (person) next.set("person", person);
      if (year) next.set("year", year);
      setSearchParams(next, { replace: true });
    }, 400);
    return () => clearTimeout(timer);
  }, [applied, query, category, org, person, year, setSearchParams]);

  useEffect(() => setVisibleCount(PAGE_SIZE), [query, category, org, person, year]);

  const personNames = useMemo(() => new Map((data?.people ?? []).map((p) => [p.id, p.name])), [data]);

  const results = useMemo(() => {
    if (!data) return [];
    return searchDocumentRegistry(
      data.registry,
      query,
      {
        category: category || undefined,
        organizationId: org || undefined,
        personId: person || undefined,
        year: year ? Number(year) : undefined,
      },
      data.people,
    );
  }, [data, query, category, org, person, year]);

  const counts = useMemo(() => {
    if (!data) return null;
    const docs = data.registry.documents;
    return {
      documents: docs.length,
      pageText: docs.filter((d) => d.indexScope === "page-text").length,
      snippets: docs.filter((d) => d.indexScope === "keyword-snippets").length,
      structured: docs.filter((d) => d.indexScope === "structured-items").length,
      // 資料の種類別の内訳（登録データから集計。対象資料の総数が分からない分類の「収録率」は出さない）。
      byCategory: [...new Set(docs.map((d) => d.category))].map((c) => {
        const inCat = docs.filter((d) => d.category === c);
        const pageText = inCat.filter((d) => d.indexScope === "page-text").length;
        const snippets = inCat.filter((d) => d.indexScope === "keyword-snippets").length;
        const structured = inCat.filter((d) => d.indexScope === "structured-items").length;
        return { category: c, total: inCat.length, pageText, snippets, structured, metadataOnly: inCat.length - pageText - snippets - structured };
      }),
    };
  }, [data]);

  const years = useMemo(() => {
    const ys = new Set<number>();
    for (const d of data?.registry.documents ?? []) {
      if (d.calendarYear != null) ys.add(d.calendarYear);
      else if (d.fiscalYear != null) ys.add(d.fiscalYear);
      else if (d.publishedAt) ys.add(Number(d.publishedAt.slice(0, 4)));
    }
    return [...ys].sort((a, b) => b - a);
  }, [data]);

  const hasCondition = query.trim() !== "" || org !== "" || person !== "";
  const visible = results.slice(0, visibleCount);

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />

      <div className="rounded-2xl bg-gradient-to-br from-primary-container to-surface-container-low p-5 shadow-e1 sm:p-6">
        <h1 className="text-xl font-semibold text-on-primary-container sm:text-2xl">公開資料検索（試験版）</h1>
        <p className="mt-2 text-sm leading-relaxed text-on-primary-container/80">
          延岡市・延岡市議会・宮崎県選挙管理委員会が公開している資料（PDF）を、当サイトが整理した範囲で検索し、原資料の該当ページを開けます。
          {counts && (
            <>
              {" "}
              登録資料{counts.documents.toLocaleString("ja-JP")}件（本文検索{counts.pageText}件、キーワード抜粋{counts.snippets}件、照合済みデータ{counts.structured}件）。
            </>
          )}
        </p>
      </div>

      {counts && (
        <details id="document-search-coverage" className="rounded-xl border border-outline-variant bg-surface-container-low p-4 text-sm">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-on-surface">資料の種類別の収録状況</summary>
          <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
            当サイトに登録した資料の件数です（登録データから集計）。公式に公開されている資料の総数ではないため、収録率は示していません。「資料名等のみ」は、市のサイトで公開が終わった資料などで、本文は検索できません。
          </p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[28rem] border-collapse text-left text-xs">
              <caption className="sr-only">資料の種類別の登録件数と、本文検索などの対応件数</caption>
              <thead>
                <tr className="border-b border-outline-variant">
                  <th scope="col" className="py-1 pr-2">資料の種類</th>
                  <th scope="col" className="py-1 pr-2 text-right">登録</th>
                  <th scope="col" className="py-1 pr-2 text-right">本文検索</th>
                  <th scope="col" className="py-1 pr-2 text-right">抜粋のみ</th>
                  <th scope="col" className="py-1 pr-2 text-right">照合済みデータ</th>
                  <th scope="col" className="py-1 text-right">資料名等のみ</th>
                </tr>
              </thead>
              <tbody>
                {counts.byCategory.map((c) => (
                  <tr key={c.category} className="border-b border-outline-variant/50">
                    <th scope="row" className="py-1 pr-2 font-normal">{DOCUMENT_CATEGORY_LABEL[c.category]}</th>
                    <td className="py-1 pr-2 text-right">{c.total}</td>
                    <td className="py-1 pr-2 text-right">{c.pageText}</td>
                    <td className="py-1 pr-2 text-right">{c.snippets}</td>
                    <td className="py-1 pr-2 text-right">{c.structured}</td>
                    <td className="py-1 text-right">{c.metadataOnly}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      <div className="rounded-xl border-2 border-tertiary/60 bg-tertiary-container/30 p-4 text-sm leading-relaxed text-on-surface">
        <p className="font-semibold">検索結果は原資料そのものではありません。重要な内容は必ず原資料（PDF）でご確認ください。</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>「OCR（文字認識）」の結果は、画像から機械的に文字を読み取ったもので、誤認識を含む可能性があります。</li>
          <li>「PDF内蔵テキスト」は、PDFに埋め込まれた文字をそのまま取り出したもので、文字認識はしていません。</li>
          <li>
            政治資金収支報告書は、寄附者の氏名・住所等を含むため本文は検索対象にしていません。団体名・代表者・対象年と、原資料と照合済みの収支の費目・金額のみを検索できます。
          </li>
        </ul>
      </div>

      <SectionCard title="検索条件">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="例：意見書、防災、人件費、令和6年"
          aria-label="公開資料検索のキーワード"
          className={`min-h-11 w-full rounded-full border border-outline-variant bg-surface-container-low px-4 py-2 text-sm text-on-surface placeholder:text-on-surface-variant ${linkClass}`}
        />
        <div className="mt-3 flex flex-wrap gap-2">
          {EXAMPLE_KEYWORDS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setQuery(k)}
              className={`inline-flex min-h-11 items-center rounded-full bg-surface-container-high px-3 py-1 text-xs text-on-surface-variant transition hover:bg-surface-container ${linkClass}`}
            >
              {k}
            </button>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1 text-xs text-on-surface-variant">
            資料の種類
            <select value={category} onChange={(e) => setCategory(e.target.value as DocumentCategory | "")} className={selectClass}>
              <option value="">すべて</option>
              {DOCUMENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {DOCUMENT_CATEGORY_LABEL[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-on-surface-variant">
            年（対象年度・対象年、無い資料は発行年）
            <select value={year} onChange={(e) => setYear(e.target.value)} className={selectClass}>
              <option value="">すべて</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}年
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-on-surface-variant">
            政治団体
            <select value={org} onChange={(e) => setOrg(e.target.value)} className={selectClass}>
              <option value="">指定しない</option>
              {(data?.organizations ?? []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-on-surface-variant">
            関連する議員
            <select value={person} onChange={(e) => setPerson(e.target.value)} className={selectClass}>
              <option value="">指定しない</option>
              {(data?.people ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </SectionCard>

      {loadError ? (
        <EmptyState message="検索用データを読み込めませんでした。時間をおいて再度お試しください。" />
      ) : !data ? (
        <p className="text-sm text-on-surface-variant" role="status">
          検索用データを読み込んでいます…
        </p>
      ) : !hasCondition ? (
        <EmptyState message="キーワードを入力するか、政治団体・関連する議員を選んでください。" />
      ) : results.length === 0 ? (
        <EmptyState message="条件に一致する結果は見つかりませんでした。" />
      ) : (
        <SectionCard title={`検索結果（${results.length.toLocaleString("ja-JP")}件）`}>
          <p className="sr-only" role="status">
            {results.length}件見つかりました
          </p>
          <ul className="space-y-3">
            {visible.map((hit, i) => (
              <HitItem key={`${hit.document.documentId}-${hit.entry.page ?? "x"}-${i}`} hit={hit} personNames={personNames} />
            ))}
          </ul>
          {results.length > visible.length && (
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
              className={`mt-3 inline-flex min-h-11 items-center rounded-full bg-surface-container-high px-4 py-2 text-sm text-on-surface ${linkClass}`}
            >
              さらに表示（残り{results.length - visible.length}件）
            </button>
          )}
        </SectionCard>
      )}

      <p className="rounded-xl bg-surface-container-low p-4 text-xs leading-relaxed text-on-surface-variant">
        本文を検索できる資料は試験的に一部のみです。広報のべおかは、あらかじめ定めたキーワード周辺の抜粋のみを対象にしています（詳しくは
        <Link to="/koho-search" className={`text-primary underline ${linkClass}`}>
          広報のべおか文字起こし検索
        </Link>
        ）。収録状況は
        <Link to="/data-status" className={`text-primary underline ${linkClass}`}>
          データ収録状況
        </Link>
        をご覧ください。
      </p>

      <LastUpdated className="mt-4" />
    </div>
  );
}
