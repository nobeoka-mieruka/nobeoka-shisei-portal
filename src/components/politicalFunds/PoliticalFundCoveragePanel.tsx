import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { PoliticalFundOrganization, PoliticalFundReport } from "../../types";
import type { PoliticalFundTransactionsFile } from "../../types/politicalFundTransactions";
import { loadPoliticalFundTransactionsFile } from "../../lib/politicalFundTransactionsData";
import { isKnownBrokenSourceLink } from "../../lib/brokenSourceLinks";
import {
  COVERAGE_CELL_LABELS,
  buildPersonCoverage,
  personYearsLabel,
  COVERAGE_CELL_SHORT_LABELS,
  NOT_EXTRACTED_SEARCH_NOTE,
  PDF_AVAILABLE_LABEL,
  buildCoverageMatrix,
  companySearchScopeNote,
  coverageYearLabel,
  summarizeTransactionCoverage,
  type CoverageCell,
  type CoverageCellState,
} from "../../lib/politicalFundCoverage";

/**
 * 政治資金収支報告書の明細（企業名・政治団体名で検索できる明細）の収録状況（TASK-235）。
 * 政治資金一覧（/political-funds）とデータ収録状況（/data-status）の両方で使う。
 *
 * ・件数はすべて実データから集計する（lib/politicalFundCoverage.ts）。固定値は書かない。
 * ・明細JSONは動的importで読み込む（ページの初期バンドルに含めない）。読み込み前は「読み込み中」と表示し、
 *   プリレンダリングのHTMLと初回描画を一致させる。
 * ・年分×政治団体の表は自分の枠内だけで横スクロールし、ページ全体は横スクロールさせない。
 */

const focusRing = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const STATE_ICON: Record<CoverageCellState, string> = {
  "verified-items": "✓",
  "no-itemized-entries": "○",
  "no-activity": "◇",
  "summary-income-only": "△",
  "summary-totals-only": "□",
  "inter-year-mismatch": "！",
  "not-extracted": "…",
  unavailable: "×",
  checking: "？",
  "no-report": "",
};

const STATE_CELL_CLASS: Record<CoverageCellState, string> = {
  "verified-items": "bg-primary-container/60 text-on-surface",
  "no-itemized-entries": "text-on-surface",
  "no-activity": "text-on-surface",
  "summary-income-only": "bg-surface-container-high text-on-surface",
  "summary-totals-only": "bg-surface-container-high text-on-surface",
  "inter-year-mismatch": "bg-error-container text-on-error-container",
  "not-extracted": "bg-surface-container-highest text-on-surface",
  unavailable: "bg-surface-container-highest text-on-surface",
  checking: "bg-surface-container-highest text-on-surface",
  "no-report": "text-on-surface-variant",
};

/** 凡例に出す状態の順序（データに現れない状態も凡例には出す）。 */
const LEGEND_ORDER: CoverageCellState[] = [
  "verified-items",
  "no-itemized-entries",
  "no-activity",
  "summary-income-only",
  "summary-totals-only",
  "inter-year-mismatch",
  "not-extracted",
  "unavailable",
  "checking",
  "no-report",
];

function MatrixCell({ cell }: { cell: CoverageCell }) {
  if (cell.state === "no-report") {
    return (
      <td className="px-2 py-2 text-center align-top text-on-surface-variant">
        <span aria-hidden>－</span>
        <span className="sr-only">{COVERAGE_CELL_LABELS["no-report"]}</span>
      </td>
    );
  }
  return (
    <td className={`px-2 py-2 align-top ${STATE_CELL_CLASS[cell.state]}`}>
      <span className="sr-only">{cell.description}</span>
      <span aria-hidden className="block whitespace-nowrap font-medium">
        {STATE_ICON[cell.state]} {COVERAGE_CELL_SHORT_LABELS[cell.state]}
        {cell.state === "verified-items" && <> {cell.verifiedItemCount}件</>}
      </span>
      {cell.state === "not-extracted" && (
        <span aria-hidden className="block whitespace-nowrap text-[11px] text-on-surface-variant">
          検索対象外
        </span>
      )}
      {cell.unverifiedItemCount > 0 && (
        <span aria-hidden className="block whitespace-nowrap text-[11px] text-on-surface-variant">
          照合待ち{cell.unverifiedItemCount}件
        </span>
      )}
      <span aria-hidden className="block whitespace-nowrap text-[11px] text-on-surface-variant">
        {cell.pdfAvailable ? "PDF可" : "PDFなし"}
      </span>
    </td>
  );
}

export function PoliticalFundCoveragePanel({
  reports,
  organizations,
}: {
  reports: PoliticalFundReport[];
  organizations: PoliticalFundOrganization[];
}) {
  const [file, setFile] = useState<PoliticalFundTransactionsFile | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    loadPoliticalFundTransactionsFile()
      .then((f) => {
        if (alive) setFile(f);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const computed = useMemo(() => {
    if (!file) return null;
    const input = { file, reports, organizations, isBrokenUrl: (url: string) => isKnownBrokenSourceLink(url) };
    const summary = summarizeTransactionCoverage(input);
    return { summary, matrix: buildCoverageMatrix(input), scopeNote: companySearchScopeNote(summary), persons: buildPersonCoverage(input) };
  }, [file, reports, organizations]);

  if (!computed) {
    return (
      <p className="text-sm text-on-surface-variant" role="status">
        {failed ? "明細の収録状況を読み込めませんでした。ページを再読み込みしてください。" : "明細の収録状況を読み込み中です…"}
      </p>
    );
  }

  const { summary, matrix, scopeNote } = computed;
  const rows: Array<{ label: string; value: string; note?: string }> = [
    { label: "登録報告書数", value: `${summary.reportCount}件` },
    { label: "収支明細抽出済み（原本照合済みの明細あり）", value: `${summary.processedWithItems}件` },
    { label: "原本に個別明細の記載がない報告書", value: `${summary.processedWithoutItems}件`, note: "基準額以上の寄附・支出がなく、明細欄に記載がないもの" },
    { label: "収入・支出ともに0円の報告書", value: `${summary.noActivity}件` },
    { label: "要旨から寄附のみ抽出した報告書（支出先は未抽出）", value: `${summary.summaryIncomeOnly}件` },
    { label: "報告書本体（原本）から収録した報告書", value: `${summary.originalReportCount}件` },
    { label: "県の要旨から総額のみ収録した報告書（報告書本体は未取得）", value: `${summary.summaryTotalsOnly}件` },
    { label: "前後の年分で繰越額が資料間で一致しない報告書", value: `${summary.interYearMismatch}件` },
    { label: "明細未抽出の報告書", value: `${summary.notProcessed}件`, note: NOT_EXTRACTED_SEARCH_NOTE },
    { label: "公式資料取得不可の報告書", value: `${summary.unavailable}件` },
    ...(summary.checking > 0 ? [{ label: "状態を確認中の報告書", value: `${summary.checking}件` }] : []),
    { label: "原本照合済み収支明細数", value: `${summary.verifiedItemCount}件` },
    ...(summary.unverifiedItemCount > 0
      ? [{ label: "照合待ちの明細（確定値に含めない）", value: `${summary.unverifiedItemCount}件` }]
      : []),
    { label: "検索可能企業数", value: `${summary.searchableCorporationCount}社`, note: "照合済み明細の相手先の法人（表記ゆれは同じ会社として数える）" },
    { label: "検索可能な取引相手の政治団体数", value: `${summary.searchablePoliticalGroupCount}団体` },
    { label: "PDF閲覧可能な報告書", value: `${summary.pdfAvailableCount}件`, note: "出典PDF（県の公式PDFまたはインターネットアーカイブ保存版）へのリンクがあるもの" },
  ];

  return (
    <div className="space-y-3 text-sm">
      {/* dl の子の div には dt・dd だけを入れる（定義リストの構造。補足も dd として扱う） */}
      <dl className="divide-y divide-outline-variant">
        {rows.map((r) => (
          <div key={r.label} className="flex flex-wrap items-baseline justify-between gap-x-2 py-1.5">
            <dt className="text-on-surface-variant">{r.label}</dt>
            <dd className="font-semibold text-on-surface">{r.value}</dd>
            {r.note && <dd className="basis-full text-xs leading-relaxed text-on-surface-variant">{r.note}</dd>}
          </div>
        ))}
      </dl>
      <p className="rounded-lg border border-outline-variant p-3 text-xs leading-relaxed text-on-surface">
        <span className="font-semibold">企業名検索の範囲：</span>
        {scopeNote}
      </p>

      <h3 className="pt-1 text-sm font-semibold text-on-surface">年分別・政治団体別の明細の収録状況</h3>
      <ul className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs text-on-surface-variant sm:grid-cols-2" aria-label="表の記号の凡例">
        {LEGEND_ORDER.map((s) => (
          <li key={s}>
            <span aria-hidden className="font-medium text-on-surface">
              {s === "no-report" ? "－" : `${STATE_ICON[s]} ${COVERAGE_CELL_SHORT_LABELS[s]}`}
            </span>
            ＝{COVERAGE_CELL_LABELS[s]}
          </li>
        ))}
        <li>
          <span aria-hidden className="font-medium text-on-surface">PDF可</span>＝{PDF_AVAILABLE_LABEL}（出典PDFへのリンクあり）
        </li>
      </ul>
      <div
        className={`relative max-w-full overflow-x-auto rounded-lg border border-outline-variant ${focusRing}`}
        tabIndex={0}
        role="region"
        aria-label="年分別・政治団体別の明細の収録状況の表（横にスクロールできます）"
      >
        <table className="min-w-full border-collapse text-xs">
          <caption className="sr-only">
            年分別・政治団体別の明細の収録状況。各マスは明細の抽出・照合の状態、照合済みの明細数、出典PDFの有無を示します。
          </caption>
          <thead>
            <tr className="bg-surface-container-high">
              <th scope="col" className="sticky left-0 z-10 min-w-[8.5rem] bg-surface-container-high px-2 py-2 text-left font-medium text-on-surface">
                政治団体
              </th>
              {matrix.years.map((y) => (
                <th key={y} scope="col" className="whitespace-nowrap px-2 py-2 text-left font-medium text-on-surface">
                  {coverageYearLabel(y)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {matrix.rows.map((row) => (
              <tr key={row.organizationId}>
                <th scope="row" className="sticky left-0 z-10 min-w-[8.5rem] max-w-[10rem] bg-surface-container-low px-2 py-1 text-left align-top font-normal">
                  <Link
                    to={`/political-funds/${row.organizationId}`}
                    className={`inline-flex min-h-11 items-center text-primary underline ${focusRing}`}
                  >
                    {row.organizationName}
                  </Link>
                </th>
                {row.cells.map((cell) => (
                  <MatrixCell key={cell.year} cell={cell} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="pt-1 text-sm font-semibold text-on-surface">年分別の集計</h3>
      <ul className="space-y-1.5">
        {matrix.yearTotals.map((yt) => (
          <li key={yt.year} className="rounded-lg border border-outline-variant p-2.5 text-xs">
            <p className="font-semibold text-on-surface">
              {coverageYearLabel(yt.year)}（報告書{yt.reportCount}件）
            </p>
            <p className="mt-0.5 leading-relaxed text-on-surface-variant">
              {LEGEND_ORDER.filter((s) => s !== "no-report" && yt.counts[s] > 0)
                .map((s) => `${COVERAGE_CELL_LABELS[s]} ${yt.counts[s]}件`)
                .join("／")}
            </p>
          </li>
        ))}
      </ul>

      <details className="rounded-lg border border-outline-variant p-2.5">
        <summary className={`flex min-h-11 cursor-pointer items-center text-sm font-semibold text-on-surface ${focusRing}`}>
          人物別の収録状況（{computed.persons.length}人）
        </summary>
        <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
          公式資料で関連が確認できた政治団体を、人物ごとにまとめています。「要旨」は県が公表した収支報告書の要旨から総額だけを収録したもの、「本体」は報告書本体から収録したものです。収録していない年分は、報告がなかった・0円だったという意味ではありません。
        </p>
        <ul className="mt-2 space-y-1.5">
          {computed.persons.map((p) => (
            <li key={p.personId ?? p.personName} className="rounded-lg bg-surface-container-low p-2 text-xs leading-relaxed">
              <p className="font-semibold text-on-surface">{p.personName}</p>
              <p className="text-on-surface-variant">
                {p.organizations.map((o, i) => (
                  <span key={o.id}>
                    {i > 0 && "・"}
                    <Link to={`/political-funds/${o.id}`} className={`text-primary underline ${focusRing}`}>
                      {o.name}
                    </Link>
                  </span>
                ))}
              </p>
              <p className="text-on-surface">
                {personYearsLabel(p.years)}／本体{p.originalCount}件・要旨{p.summaryCount}件
                {p.mismatchCount > 0 && `／年度間不一致${p.mismatchCount}件`}
              </p>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
