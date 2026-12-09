/**
 * Phase309（TASK-231）：政治家のプロフィールページに表示する「政治資金収支報告書」セクション。
 *
 * ・政治団体との結び付けはIDだけ（relatedMemberId と politicalFundSurveyStatus.json の organizationLinks）。
 * ・団体ごとに分けて表示し、複数団体の金額を合算しない。
 * ・未収録の年分は0ではなく「収録なし」。グラフでも点を打たない（FinanceLineChart の欠損表示を再利用）。
 * ・政治団体の収支であり、政治家本人の個人収入・資産ではないことを明記する。
 *
 * 【読み込みの方針】このコンポーネントと収支報告書のJSON（約130KB、gzip約17KB）は、
 * App.tsx でルート単位に遅延読み込みされるプロフィールページからだけ静的importされるため、
 * それらのページを開いたときだけ取得される共有チャンクに入り、初期ロードには含まれない。
 * React.lazy でさらに分割する案も検証したが、遅延チャンクが config/site 等の共通モジュールに
 * 依存することで Rollup のチャンク構成が変わり、初期ロードの最大チャンクが約20%大きくなった
 * （合計は同じ）ため採用していない。
 */
import { use, useId, useState } from "react";
import { Link } from "react-router-dom";
import { SectionCard } from "../SectionCard";
import { FinanceLineChart } from "../finance/FinanceLineChart";
import { FinanceTable } from "../finance/FinanceTable";
import { formatJapaneseDate } from "../../config/site";
import { humanizeDataNote } from "../../lib/citizenTermLabels";
import {
  POLITICAL_FUND_FULL_TEXT_ORGANIZATION_IDS,
  politicalFundSurveyCoverage,
  politicalFundYearLabel,
} from "../../lib/politicalFundProfileLight";
import politicalFundProfileLoaders from "virtual:political-fund-profile-loaders";
import { PoliticalFundPublicationFacts, PoliticalFundReportSource } from "./PoliticalFundReportSource";
import { PoliticalFundBreakdownCharts } from "./PoliticalFundBreakdownCharts";
import {
  POLITICAL_FUND_EXPENDITURE_LABELS,
  POLITICAL_FUND_INCOME_LABELS,
  POLITICAL_FUND_VERIFICATION_LABELS,
} from "../../lib/politicalFundLabels";
import {
  POLITICAL_FUND_COVERAGE_DESCRIPTIONS,
  POLITICAL_FUND_METRIC_LABELS,
  POLITICAL_FUND_PROFILE_STATUS_DESCRIPTIONS,
  derivePoliticalFundCoverageCategory,
  derivePoliticalFundProfileStatus,
  fiscalYearToWesternYear,
  formatManYenSupplement,
  formatYen,
  isOrganizationDissolved,
  metricValue,
  organizationAliasNames,
  organizationFact,
  organizationSeries,
  reportsOf,
  type LinkedPoliticalFundOrganization,
  type PoliticalFundDataset,
  type PoliticalFundMetric,
} from "../../lib/politicalFundProfileCore";
import type { PoliticalFundReport } from "../../types";

export interface PoliticalFundProfileSectionProps {
  /** members.json・formerMembers.json・archiveMayors.json のid。 */
  politicianId: string;
  politicianName: string;
}

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const formatDate = (d: string | null | undefined) => (d ? (ISO_DATE.test(d) ? formatJapaneseDate(d) : d) : "確認中");

const CHART_METRICS: PoliticalFundMetric[] = ["incomeTotal", "totalIncome", "totalExpenditure", "carriedOverToNextYear"];
const FIGURE_METRICS: PoliticalFundMetric[] = [
  "incomeTotal",
  "totalIncome",
  "totalExpenditure",
  "carriedOverFromPreviousYear",
  "carriedOverToNextYear",
];

function YenValue({ value }: { value: number | null }) {
  const supplement = formatManYenSupplement(value);
  return (
    <>
      <span className="tabular-nums">{formatYen(value)}</span>
      {supplement && <span className="ml-1 text-xs font-normal text-on-surface-variant">（{supplement}）</span>}
    </>
  );
}

function Breakdown({ breakdown, labels, title }: { breakdown: Record<string, number | null> | null; labels: Record<string, string>; title: string }) {
  if (!breakdown) return null;
  const rows = Object.keys(labels).filter((k) => breakdown[k] !== null && breakdown[k] !== undefined && breakdown[k] !== 0);
  return (
    <details className="mt-2">
      <summary className={`flex min-h-11 cursor-pointer items-center text-sm text-primary ${linkClass}`}>{title}</summary>
      {rows.length === 0 ? (
        <p className="mt-1 text-xs text-on-surface-variant">記載のある項目はありません（すべて0円または空欄）。</p>
      ) : (
        <dl className="mt-1 divide-y divide-outline-variant text-sm">
          {rows.map((k) => (
            <div key={k} className="flex flex-wrap items-center justify-between gap-x-2 py-1.5">
              <dt className="text-on-surface-variant">{labels[k]}</dt>
              <dd className="font-medium text-on-surface tabular-nums">{formatYen(breakdown[k])}</dd>
            </div>
          ))}
        </dl>
      )}
    </details>
  );
}

function ReportFactRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 py-1.5">
      <dt className="text-on-surface-variant">{label}</dt>
      <dd className="font-medium text-on-surface">{value}</dd>
    </div>
  );
}

/** 年分ごとの表示：同じ年分の報告書を団体ごとに並べる（団体をまたいで合算しない）。 */
function YearView({ linked, politicalFundDataset }: { linked: LinkedPoliticalFundOrganization[]; politicalFundDataset: PoliticalFundDataset }) {
  const rows = linked.flatMap((l) => reportsOf(politicalFundDataset, l.organization.id).map((report) => ({ org: l.organization, report })));
  const years = [...new Set(rows.map((r) => r.report.fiscalYear))].sort(
    (a, b) => (fiscalYearToWesternYear(b) ?? 0) - (fiscalYearToWesternYear(a) ?? 0),
  );
  if (years.length === 0) {
    return <p className="mt-3 text-xs text-on-surface-variant">収録している報告書はありません（未提出という意味ではありません）。</p>;
  }
  return (
    <div className="mt-3 space-y-3">
      {years.map((year) => (
        <section key={year} aria-label={`${year}の報告書`} className="rounded-lg border border-outline-variant p-3">
          <h3 className="text-base font-semibold text-on-surface">{year}</h3>
          <ul className="mt-2 space-y-3">
            {rows
              .filter((r) => r.report.fiscalYear === year)
              .map(({ org, report }) => (
                <li key={report.id} className="rounded-lg bg-surface-container-high/50 p-3">
                  <p className="break-words text-sm font-semibold text-on-surface">
                    {org.name}
                    <span className="ml-2 text-xs font-normal text-on-surface-variant">（{org.organizationType}）</span>
                  </p>
                  <dl className="mt-1 divide-y divide-outline-variant text-sm">
                    <PoliticalFundPublicationFacts report={report} rowClassName="flex flex-wrap items-baseline justify-between gap-x-2 py-1.5" />
                    {FIGURE_METRICS.filter((m) => m !== "totalIncome").map((m) => (
                      <div key={m} className="flex flex-wrap items-baseline justify-between gap-x-2 py-1.5">
                        <dt className="text-on-surface-variant">{POLITICAL_FUND_METRIC_LABELS[m]}</dt>
                        <dd className="font-medium text-on-surface">
                          <YenValue value={metricValue(report, m)} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <PoliticalFundReportSource
                    report={report}
                    organizationId={org.id}
                    organizationName={org.name}
                    disclosureAuthority={org.disclosureAuthority}
                  />
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function OrganizationCard({
  linked,
  politicianName,
  politicalFundDataset,
}: {
  linked: LinkedPoliticalFundOrganization;
  politicianName: string;
  politicalFundDataset: PoliticalFundDataset;
}) {
  const { organization: org } = linked;
  const reports = reportsOf(politicalFundDataset, org.id);
  const latest = reports.at(-1);
  const [selectedId, setSelectedId] = useState<string | undefined>(latest?.id);
  const [metric, setMetric] = useState<PoliticalFundMetric>("incomeTotal");
  const selected: PoliticalFundReport | undefined = reports.find((r) => r.id === selectedId) ?? latest;
  const dissolved = isOrganizationDissolved(politicalFundDataset, org.id);
  const fact = organizationFact(politicalFundDataset, org.id);
  const headingId = useId();
  const series = organizationSeries(politicalFundDataset, org.id, metric, politicalFundYearLabel);

  const relation =
    linked.relation ??
    (org.organizationType === "資金管理団体"
      ? `${politicianName}氏の資金管理団体`
      : `${politicianName}氏の${org.organizationType === "後援会" ? "後援会" : "関連する政治団体"}`);
  const fundManagement =
    org.organizationType === "資金管理団体"
      ? "有（宮崎県選挙管理委員会の資金管理団体の一覧に掲載）"
      : linked.relation?.includes("資金管理団体")
        ? "有"
        : "当サイトでは未登録（収支報告書PDFの1ページ目に記載があります）";

  return (
    <article aria-labelledby={headingId} className="rounded-lg border border-outline-variant p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 id={headingId} className="min-w-0 break-words text-base font-semibold text-on-surface">
          {org.name}
        </h3>
        <span className="shrink-0 rounded-full border border-outline-variant px-2.5 py-0.5 text-xs font-semibold text-on-surface">
          {dissolved ? "解散済み" : "解散の記録なし"}
        </span>
      </div>

      <dl className="mt-2 divide-y divide-outline-variant text-sm">
        <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 py-1.5">
          <dt className="text-on-surface-variant">団体の正式名称</dt>
          <dd className="break-words text-on-surface">
            {org.name}（収支報告書の記載どおり）
            {organizationAliasNames(org).length > 0 && (
              <span className="mt-0.5 block text-xs text-on-surface-variant">別の表記：{organizationAliasNames(org).join("、")}</span>
            )}
          </dd>
        </div>
        <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 py-1.5">
          <dt className="text-on-surface-variant">区分</dt>
          <dd className="text-on-surface">{org.organizationType}</dd>
        </div>
        <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 py-1.5">
          <dt className="text-on-surface-variant">対象政治家との関係</dt>
          <dd className="text-on-surface">{relation}</dd>
        </div>
        <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 py-1.5">
          <dt className="text-on-surface-variant">関係の確認根拠</dt>
          <dd className="text-on-surface">
            {linked.basis ?? `${POLITICAL_FUND_VERIFICATION_LABELS[org.verificationStatus]}（公式資料で本人の団体と確認できた団体だけを掲載しています）`}
            {org.notes && (
              <details className="mt-1">
                <summary className={`flex min-h-11 cursor-pointer items-center text-xs text-primary ${linkClass}`}>確認の記録（備考）を見る</summary>
                <p className="mt-1 break-words text-xs leading-relaxed text-on-surface-variant">{humanizeDataNote(org.notes)}</p>
              </details>
            )}
          </dd>
        </div>
        <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 py-1.5">
          <dt className="text-on-surface-variant">資金管理団体の指定</dt>
          <dd className="text-on-surface">{fundManagement}</dd>
        </div>
        <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 py-1.5">
          <dt className="text-on-surface-variant">現存／解散</dt>
          <dd className="text-on-surface">
            {dissolved
              ? `解散済み${fact?.dissolvedOn ? `（${formatDate(fact.dissolvedOn)}）` : ""}`
              : "解散の記録は当サイトに登録されていません"}
            {fact?.basis && <span className="mt-0.5 block text-xs text-on-surface-variant">根拠：{fact.basis}</span>}
          </dd>
        </div>
        <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 py-1.5">
          <dt className="text-on-surface-variant">収録年分</dt>
          <dd className="text-on-surface">{reports.length > 0 ? reports.map((r) => r.fiscalYear).join("・") : "収録なし"}</dd>
        </div>
        <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 py-1.5">
          <dt className="text-on-surface-variant">最新報告書の対象年</dt>
          <dd className="text-on-surface">{latest?.fiscalYear ?? "収録なし"}</dd>
        </div>
      </dl>

      {reports.length === 0 ? (
        <p className="mt-3 rounded-lg bg-surface-container-high/70 px-3 py-2.5 text-xs leading-relaxed text-on-surface-variant">
          この団体の収支報告書の内容は、当サイトではまだ収録していません（未提出という意味ではありません）。
        </p>
      ) : (
        <>
          {reports.length > 1 && (
            <div className="mt-3">
              <p className="text-xs font-semibold text-on-surface-variant" id={`${headingId}-years`}>
                表示する年分
              </p>
              <div role="group" aria-labelledby={`${headingId}-years`} className="mt-1 flex flex-wrap gap-2">
                {reports.map((r) => {
                  const active = r.id === selected?.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedId(r.id)}
                      className={`min-h-11 rounded-full border px-4 text-sm font-medium transition ${linkClass} ${
                        active
                          ? "border-primary bg-primary text-on-primary"
                          : "border-outline-variant bg-surface-container-high text-on-surface hover:bg-surface-container-highest"
                      }`}
                    >
                      {active && <span aria-hidden>✓ </span>}
                      {r.fiscalYear}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {selected && (
            <div className="mt-3 rounded-lg bg-surface-container-high/50 p-3" aria-live="polite">
              <p className="text-sm font-semibold text-on-surface">
                {selected.fiscalYear}の収支（{selected.reportStatus}）
              </p>
              <dl className="mt-1 divide-y divide-outline-variant text-sm">
                <ReportFactRow label="報告対象年" value={selected.fiscalYear} />
                <PoliticalFundPublicationFacts report={selected} rowClassName="flex flex-wrap items-baseline justify-between gap-x-2 py-1.5" />
                {FIGURE_METRICS.map((m) => (
                  <div key={m} className="flex flex-wrap items-baseline justify-between gap-x-2 py-1.5">
                    <dt className="text-on-surface-variant">
                      {POLITICAL_FUND_METRIC_LABELS[m]}
                      {m === "incomeTotal" && <span className="block text-[11px]">（前年繰越額＋本年収入額）</span>}
                    </dt>
                    <dd className="font-medium text-on-surface">
                      <YenValue value={metricValue(selected, m)} />
                    </dd>
                  </div>
                ))}
              </dl>
              <Breakdown
                breakdown={selected.incomeBreakdown as Record<string, number | null> | null}
                labels={POLITICAL_FUND_INCOME_LABELS}
                title="収入の内訳を見る"
              />
              <Breakdown
                breakdown={selected.expenditureBreakdown as Record<string, number | null> | null}
                labels={POLITICAL_FUND_EXPENDITURE_LABELS}
                title="支出の内訳を見る"
              />
              <PoliticalFundBreakdownCharts report={selected} organizationName={org.name} />
              <PoliticalFundReportSource
                report={selected}
                organizationId={org.id}
                organizationName={org.name}
                disclosureAuthority={org.disclosureAuthority}
              />
            </div>
          )}

          {reports.length >= 2 && (
            <div className="mt-4">
              <p className="text-sm font-semibold text-on-surface">年分ごとの推移</p>
              <div role="group" aria-label="グラフに表示する項目" className="mt-2 flex flex-wrap gap-2">
                {CHART_METRICS.map((m) => {
                  const active = m === metric;
                  return (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setMetric(m)}
                      className={`min-h-11 rounded-full border px-3 text-xs font-medium transition ${linkClass} ${
                        active
                          ? "border-primary bg-primary text-on-primary"
                          : "border-outline-variant bg-surface-container-high text-on-surface hover:bg-surface-container-highest"
                      }`}
                    >
                      {active && <span aria-hidden>✓ </span>}
                      {POLITICAL_FUND_METRIC_LABELS[m]}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2">
                <FinanceLineChart
                  points={series.map((p) => ({ label: p.label, value: p.value }))}
                  formatValue={(v) => formatYen(v)}
                  ariaLabel={`${org.name}の${POLITICAL_FUND_METRIC_LABELS[metric]}の推移（円）。収録していない年分は点を打っていません。`}
                />
              </div>
              <FinanceTable
                caption={`${org.name}の収支（年分別、単位：円）`}
                columns={[
                  { header: "年分", render: (r: PoliticalFundReport) => r.fiscalYear, sticky: true },
                  ...FIGURE_METRICS.map((m) => ({
                    header: POLITICAL_FUND_METRIC_LABELS[m],
                    align: "right" as const,
                    render: (r: PoliticalFundReport) => formatYen(metricValue(r, m)),
                  })),
                ]}
                rows={reports}
                rowKey={(r) => r.id}
              />
            </div>
          )}
        </>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <Link
          to={`/political-funds/${org.id}`}
          className={`inline-flex min-h-11 items-center rounded-full bg-primary-container px-4 py-2 text-sm font-medium text-on-primary-container transition hover:opacity-90 ${linkClass}`}
        >
          団体の詳細を見る
        </Link>
        {selected && (
          <Link
            to={`/political-funds/${org.id}#${selected.id}`}
            className={`inline-flex min-h-11 items-center rounded-full bg-surface-container-high px-4 py-2 text-sm font-medium text-on-surface transition hover:bg-surface-container-highest ${linkClass}`}
          >
            {selected.fiscalYear}の報告書（団体ページ）
          </Link>
        )}
      </div>
      <p className="mt-2 text-xs text-on-surface-variant">団体情報の最終確認日：{formatDate(org.verifiedAt)}</p>
    </article>
  );
}

// TASK-272：本人分の政治資金データだけを読み込む（ビルド時に政治家ごとに分割）。React の use() に同じPromiseを渡し続けるために保持する。
const EMPTY_DATASET: PoliticalFundDataset = { organizations: [], reports: [], survey: { politicians: {}, organizationLinks: [], organizationFacts: {} } };
const profileDatasetCache = new Map<string, Promise<PoliticalFundDataset>>();
function loadProfileDataset(politicianId: string): Promise<PoliticalFundDataset> {
  let promise = profileDatasetCache.get(politicianId);
  if (!promise) {
    const loader = Object.prototype.hasOwnProperty.call(politicalFundProfileLoaders, politicianId)
      ? politicalFundProfileLoaders[politicianId]
      : undefined;
    promise = loader ? loader().then((m) => m.default) : Promise.resolve(EMPTY_DATASET);
    profileDatasetCache.set(politicianId, promise);
  }
  return promise;
}

export function PoliticalFundProfileSection({ politicianId, politicianName }: PoliticalFundProfileSectionProps) {
  const politicalFundDataset = use(loadProfileDataset(politicianId));
  const { status, linked, survey } = derivePoliticalFundProfileStatus(politicalFundDataset, politicianId);
  const coverage = derivePoliticalFundCoverageCategory(
    politicalFundDataset,
    politicalFundSurveyCoverage,
    politicianId,
    POLITICAL_FUND_FULL_TEXT_ORGANIZATION_IDS,
  );
  const [view, setView] = useState<"organization" | "year">("organization");
  const hasReports = linked.some((l) => reportsOf(politicalFundDataset, l.organization.id).length > 0);
  return (
    <SectionCard title="政治資金収支報告書" id="political-funds">
      <p className="rounded-lg bg-surface-container-high/70 px-3 py-2.5 text-xs leading-relaxed text-on-surface-variant">
        ここに掲載する金額は、<strong className="font-semibold text-on-surface">政治団体の収支</strong>
        です。政治家本人の個人的な収入・所得・資産ではありません。政治資金規正法に基づき公表された収支報告書のうち、当サイトで確認できた範囲を、団体ごとに分けて掲載しています（複数の団体の金額は合算していません。金額の評価や順位付けは行っていません）。
      </p>

      <div className="mt-3 rounded-lg border border-outline-variant p-3">
        <p className="text-sm text-on-surface">
          <span className="text-on-surface-variant">収録状況：</span>
          <strong className="font-semibold">{status}</strong>
        </p>
        <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">{POLITICAL_FUND_PROFILE_STATUS_DESCRIPTIONS[status]}</p>
        <p className="mt-2 text-sm text-on-surface">
          <span className="text-on-surface-variant">調査の状況：</span>
          <strong className="font-semibold">{coverage}</strong>
        </p>
        <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">{POLITICAL_FUND_COVERAGE_DESCRIPTIONS[coverage]}</p>
        {linked.length === 0 && survey && (
          <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
            {survey.note}
            {survey.checkedYears.length > 0 && `（確認した年分：${survey.checkedYears.join("・")}）`}
            確認日：{formatDate(survey.checkedAt)}
          </p>
        )}
      </div>

      {hasReports && (
        <div role="group" aria-label="政治資金の表示の切り替え" className="mt-3 flex flex-wrap gap-2">
          {(
            [
              ["organization", "団体ごと"],
              ["year", "年分ごと"],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              aria-pressed={view === mode}
              onClick={() => setView(mode)}
              className={`min-h-11 rounded-full border px-4 text-sm font-medium transition ${linkClass} ${
                view === mode
                  ? "border-primary bg-primary text-on-primary"
                  : "border-outline-variant bg-surface-container-high text-on-surface hover:bg-surface-container-highest"
              }`}
            >
              {view === mode && <span aria-hidden>✓ </span>}
              {label}
            </button>
          ))}
        </div>
      )}

      {hasReports && view === "year" && <YearView linked={linked} politicalFundDataset={politicalFundDataset} />}

      {linked.length > 0 && (!hasReports || view === "organization") && (
        <div className="mt-3 space-y-3">
          {linked.length > 1 && (
            <p className="text-xs text-on-surface-variant">関連する政治団体が{linked.length}団体あります。団体ごとに表示しています。</p>
          )}
          {linked.map((l) => (
            <OrganizationCard key={l.organization.id} linked={l} politicianName={politicianName} politicalFundDataset={politicalFundDataset} />
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <Link
          to="/political-funds"
          className={`inline-flex min-h-11 items-center rounded-full bg-surface-container-high px-4 py-2 text-sm font-medium text-on-surface transition hover:bg-surface-container-highest ${linkClass}`}
        >
          政治資金収支報告書の一覧を見る
        </Link>
        <Link
          to={`/political-funds/search?person=${politicianId}`}
          className={`inline-flex min-h-11 items-center rounded-full bg-surface-container-high px-4 py-2 text-sm font-medium text-on-surface transition hover:bg-surface-container-highest ${linkClass}`}
        >
          関連政治団体の明細（寄附元・支出先）を見る
        </Link>
      </div>
    </SectionCard>
  );
}
