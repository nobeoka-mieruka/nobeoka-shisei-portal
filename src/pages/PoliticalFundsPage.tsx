import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { sortedPoliticalFundOrganizations, latestReportForOrganization, reportsForOrganization } from "../lib/politicalFunds";
import { politicalFundDataset, politicalFundYearLabel } from "../lib/politicalFundProfile";
import {
  derivePoliticalFundProfileStatus,
  fiscalYearToWesternYear,
  isOrganizationDissolved,
  linkedPoliticianIdsFor,
  metricValue,
  recordedYears,
  type PoliticalFundProfileStatus,
} from "../lib/politicalFundProfileCore";
import {
  POLITICIAN_ROLE_LABELS,
  getPolitician,
  politicalFundPoliticians,
  type PoliticianSummary,
} from "../lib/politicalFundPoliticians";
import type { PoliticalFundOrganization, PoliticalFundReport } from "../types";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { StatCard } from "../components/StatCard";
import { EmptyState } from "../components/EmptyState";
import { GlossaryNote } from "../components/GlossaryNote";
import { CorrectionRequestButton } from "../components/CorrectionRequestButton";
import { LastUpdated } from "../components/LastUpdated";
import { FilterSelect } from "../components/FilterSelect";
import { CsvDownloadButton } from "../components/CsvDownloadButton";
import { usePageTitle } from "../hooks/usePageTitle";
import { formatJapaneseDate } from "../config/site";
import { getSeoForPath } from "../lib/seo";
import type { CsvColumn } from "../lib/csv";

const linkClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** verifiedAtがISO日付形式ならformatJapaneseDateで整形し、そうでなければ「確認中」を返す。 */
function formatVerifiedAt(verifiedAt: string | null): string {
  if (!verifiedAt) return "確認中";
  return ISO_DATE.test(verifiedAt) ? formatJapaneseDate(verifiedAt) : verifiedAt;
}

/** 検索語の正規化（全角半角・大文字小文字・カタカナ／ひらがな・空白の差を無視する）。 */
function normalizeForSearch(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s・]/g, "");
}

interface OrganizationRow {
  organization: PoliticalFundOrganization;
  politicians: PoliticianSummary[];
  dissolved: boolean;
  reports: PoliticalFundReport[];
}

interface CsvRow {
  organization: PoliticalFundOrganization;
  politicians: PoliticianSummary[];
  report: PoliticalFundReport;
}

const CSV_COLUMNS: CsvColumn<CsvRow>[] = [
  { header: "団体ID", value: (r) => r.organization.id },
  { header: "団体名", value: (r) => r.organization.name },
  { header: "団体区分", value: (r) => r.organization.organizationType },
  { header: "関連政治家ID", value: (r) => r.politicians.map((p) => p.id) },
  { header: "関連政治家", value: (r) => r.politicians.map((p) => p.name) },
  { header: "政治家の区分", value: (r) => r.politicians.map((p) => POLITICIAN_ROLE_LABELS[p.role]) },
  { header: "対象年", value: (r) => r.report.fiscalYear },
  { header: "確認状況", value: (r) => r.report.reportStatus },
  { header: "収入総額（円）", value: (r) => metricValue(r.report, "incomeTotal") },
  { header: "前年繰越額（円）", value: (r) => r.report.carriedOverFromPreviousYear },
  { header: "本年収入額（円）", value: (r) => r.report.totalIncome },
  { header: "支出総額（円）", value: (r) => r.report.totalExpenditure },
  { header: "翌年繰越額（円）", value: (r) => r.report.carriedOverToNextYear },
  { header: "公式PDF", value: (r) => r.report.sourceUrl },
  { header: "提出先", value: (r) => r.organization.disclosureAuthority },
  { header: "最終確認日", value: (r) => r.report.verifiedAt },
];

const CURRENT_STATUS_ORDER: PoliticalFundProfileStatus[] = [
  "収支報告書確認済み",
  "一部年度収録済み",
  "関連団体確認済み・報告書未取得",
  "解散済み",
  "関連団体調査中",
  "資料公開期間終了",
  "関連団体未確認",
];

type ViewMode = "organization" | "politician";

export function PoliticalFundsPage() {
  const organizations = sortedPoliticalFundOrganizations();
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  const latestVerifiedAt = organizations
    .map((o) => o.verifiedAt)
    .filter((d): d is string => !!d && ISO_DATE.test(d))
    .sort()
    .at(-1);

  usePageTitle(seo);

  const [view, setView] = useState<ViewMode>("organization");
  const [keyword, setKeyword] = useState("");
  const [year, setYear] = useState("all");
  const [tenure, setTenure] = useState("all");
  const [office, setOffice] = useState("all");
  const [orgType, setOrgType] = useState("all");
  const [existence, setExistence] = useState("all");

  const organizationRows = useMemo<OrganizationRow[]>(
    () =>
      organizations.map((organization) => ({
        organization,
        politicians: linkedPoliticianIdsFor(politicalFundDataset, organization.id)
          .map((id) => getPolitician(id))
          .filter((p): p is PoliticianSummary => !!p),
        dissolved: isOrganizationDissolved(politicalFundDataset, organization.id),
        reports: reportsForOrganization(organization.id),
      })),
    // データは静的なため初回のみ計算する
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // 政治家別の表示対象：現職（市長・市議）全員と、団体が紐付いている／調査状況が登録されている元職。
  const politicianRows = useMemo(
    () =>
      politicalFundPoliticians
        .filter(
          (p) =>
            p.isCurrent ||
            derivePoliticalFundProfileStatus(politicalFundDataset, p.id).linked.length > 0 ||
            Object.prototype.hasOwnProperty.call(politicalFundDataset.survey.politicians, p.id),
        )
        .map((p) => ({ politician: p, ...derivePoliticalFundProfileStatus(politicalFundDataset, p.id) })),
    [],
  );

  const years = recordedYears(politicalFundDataset);
  const yearOptions = [...years].reverse().map((y) => ({ value: String(y), label: politicalFundYearLabel(y) }));
  const orgTypeOptions = [...new Set(organizations.map((o) => o.organizationType))].map((t) => ({ value: t, label: t }));

  const normalizedKeyword = normalizeForSearch(keyword);
  const matchesPolitician = (p: PoliticianSummary) =>
    (tenure === "all" || (tenure === "current" ? p.isCurrent : !p.isCurrent)) &&
    (office === "all" || (office === "mayor" ? p.isMayor : !p.isMayor));
  const politicianKeywordHit = (p: PoliticianSummary) =>
    normalizeForSearch(p.name).includes(normalizedKeyword) || (!!p.nameKana && normalizeForSearch(p.nameKana).includes(normalizedKeyword));

  const filteredOrganizations = organizationRows.filter((row) => {
    if (orgType !== "all" && row.organization.organizationType !== orgType) return false;
    if (existence !== "all" && (existence === "dissolved") !== row.dissolved) return false;
    if (year !== "all" && !row.reports.some((r) => String(fiscalYearToWesternYear(r.fiscalYear)) === year)) return false;
    if ((tenure !== "all" || office !== "all") && !row.politicians.some(matchesPolitician)) return false;
    if (normalizedKeyword) {
      const hit =
        normalizeForSearch(row.organization.name).includes(normalizedKeyword) ||
        row.politicians.some(politicianKeywordHit) ||
        row.reports.some((r) => normalizeForSearch(r.fiscalYear).includes(normalizedKeyword));
      if (!hit) return false;
    }
    return true;
  });

  const filteredPoliticians = politicianRows.filter((row) => {
    if (!matchesPolitician(row.politician)) return false;
    if (normalizedKeyword) {
      const hit =
        politicianKeywordHit(row.politician) ||
        row.linked.some((l) => normalizeForSearch(l.organization.name).includes(normalizedKeyword));
      if (!hit) return false;
    }
    if (orgType !== "all" && !row.linked.some((l) => l.organization.organizationType === orgType)) return false;
    if (existence !== "all" && !row.linked.some((l) => isOrganizationDissolved(politicalFundDataset, l.organization.id) === (existence === "dissolved")))
      return false;
    return true;
  });

  const csvRows: CsvRow[] = filteredOrganizations.flatMap((row) =>
    row.reports
      .filter((r) => year === "all" || String(fiscalYearToWesternYear(r.fiscalYear)) === year)
      .map((report) => ({ organization: row.organization, politicians: row.politicians, report })),
  );

  // 収録状況の集計（データから算出。分母が定まらない割合は表示しない）。
  const currentOfficials = politicianRows.filter((r) => r.politician.isCurrent);
  const politiciansWithOrganizations = politicianRows.filter((r) => r.linked.length > 0);
  const surveyingCount = politicianRows.filter((r) => r.status === "関連団体調査中").length;
  const currentUnconfirmedCount = currentOfficials.filter((r) => r.status === "関連団体未確認").length;
  const reportsByYear = years.map((y) => ({
    year: y,
    count: politicalFundDataset.reports.filter((r) => fiscalYearToWesternYear(r.fiscalYear) === y).length,
  }));
  const currentStatusCounts = CURRENT_STATUS_ORDER.map((status) => ({
    status,
    count: currentOfficials.filter((r) => r.status === status).length,
  })).filter((s) => s.count > 0);

  const hasOrganizationsWithoutReports = organizations.some((o) => reportsForOrganization(o.id).length === 0);
  const filtersActive =
    keyword !== "" || year !== "all" || tenure !== "all" || office !== "all" || orgType !== "all" || existence !== "all";
  const resetFilters = () => {
    setKeyword("");
    setYear("all");
    setTenure("all");
    setOffice("all");
    setOrgType("all");
    setExistence("all");
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />

      <div className="rounded-2xl bg-gradient-to-br from-primary-container to-surface-container-low p-5 shadow-e1 sm:p-6">
        <h1 className="text-xl font-semibold text-on-primary-container sm:text-2xl">政治資金収支報告書</h1>
        <p className="mt-2 text-sm leading-relaxed text-on-primary-container/80">
          政治資金規正法に基づき、政治団体が総務省または都道府県選挙管理委員会へ提出し、公表された収支報告書の内容を、確認できた範囲で整理しています。当サイトは公式サイトではありません。金額の多い・少ないについての評価や、団体・個人ごとの順位付けは行っていません。
        </p>
        <p className="mt-2 text-sm leading-relaxed text-on-primary-container/80">
          掲載している金額は政治団体の収支であり、政治家本人の個人的な収入・資産ではありません。
        </p>
        <p className="mt-3">
          <Link
            to="/political-funds/search"
            className="inline-flex min-h-11 items-center rounded-full bg-surface px-4 py-2 text-sm font-medium text-on-surface hover:bg-surface-container-high focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            明細検索（企業名・人物名・費目で探す）
          </Link>
        </p>
      </div>

      <GlossaryNote
        term="政治資金収支報告書"
        definition="政治団体が、政治資金規正法に基づき毎年届け出る、1年間の収入・支出をまとめた報告書です。都道府県選挙管理委員会または総務省へ提出され、その後公表されます。"
      />

      <section aria-labelledby="pf-summary-heading" className="space-y-3">
        <h2 id="pf-summary-heading" className="text-base font-semibold text-on-surface">
          収録状況
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <StatCard label="調査対象の政治家（現職市長・現職市議）" value={currentOfficials.length} unit="人" />
          <StatCard label="関連団体を確認済みの政治家（元職を含む）" value={politiciansWithOrganizations.length} unit="人" />
          <StatCard label="関連団体を調査中の政治家" value={surveyingCount} unit="人" />
          <StatCard label="関連団体が未確認の現職" value={currentUnconfirmedCount} unit="人" />
          <StatCard label="登録済み政治団体数" value={organizations.length} unit="団体" />
          <StatCard label="収録している報告書" value={politicalFundDataset.reports.length} unit="件" />
        </div>
        <div className="rounded-xl bg-surface-container-low p-4 text-sm shadow-e1">
          <p className="font-medium text-on-surface">年分別の報告書の件数</p>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-on-surface-variant">
            {reportsByYear.map((r) => (
              <li key={r.year}>
                {politicalFundYearLabel(r.year)}：<span className="font-semibold text-on-surface">{r.count}件</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 font-medium text-on-surface">現職（{currentOfficials.length}人）の収録状況の内訳</p>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-on-surface-variant">
            {currentStatusCounts.map((s) => (
              <li key={s.status}>
                {s.status}：<span className="font-semibold text-on-surface">{s.count}人</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
            「関連団体未確認」「関連団体調査中」は、当サイトで本人との関係を公式資料で確認できていないという意味で、政治団体が存在しない、または報告書が未提出という意味ではありません。
          </p>
        </div>
      </section>

      <section aria-labelledby="pf-filter-heading" className="rounded-xl bg-surface-container-low p-4 shadow-e1 sm:p-5">
        <h2 id="pf-filter-heading" className="text-base font-semibold text-on-surface">
          探す・絞り込む
        </h2>
        <div role="group" aria-label="表示の切り替え" className="mt-3 flex flex-wrap gap-2">
          {(
            [
              ["organization", "団体別"],
              ["politician", "政治家別"],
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
        <label className="mt-3 block text-sm text-on-surface-variant">
          <span>キーワード（団体名・政治家の氏名・ふりがな・対象年）</span>
          <input
            type="search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="例：後援会、いなだ、令和7年分"
            className={`mt-1 block min-h-11 w-full rounded-lg border border-outline-variant bg-surface px-3 text-base text-on-surface ${linkClass}`}
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          {view === "organization" && <FilterSelect label="対象年" value={year} onChange={setYear} options={yearOptions} />}
          <FilterSelect
            label="現職・元職"
            value={tenure}
            onChange={setTenure}
            options={[
              { value: "current", label: "現職" },
              { value: "former", label: "元職" },
            ]}
          />
          <FilterSelect
            label="市長・市議"
            value={office}
            onChange={setOffice}
            options={[
              { value: "mayor", label: "市長" },
              { value: "member", label: "市議会議員" },
            ]}
          />
          <FilterSelect label="団体区分" value={orgType} onChange={setOrgType} options={orgTypeOptions} />
          <FilterSelect
            label="現存・解散"
            value={existence}
            onChange={setExistence}
            options={[
              { value: "active", label: "解散の記録なし" },
              { value: "dissolved", label: "解散済み" },
            ]}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="text-sm text-on-surface-variant" aria-live="polite">
            {view === "organization" ? `${filteredOrganizations.length}団体を表示中` : `${filteredPoliticians.length}人を表示中`}
          </p>
          {filtersActive && (
            <button
              type="button"
              onClick={resetFilters}
              className={`min-h-11 rounded-full bg-surface-container-high px-4 text-sm text-on-surface hover:bg-surface-container-highest ${linkClass}`}
            >
              条件をリセット
            </button>
          )}
          {view === "organization" && (
            <CsvDownloadButton
              filename="nobeoka-political-funds.csv"
              rows={csvRows}
              columns={CSV_COLUMNS}
              label={`表示中の報告書をCSVで保存（${csvRows.length}件）`}
            />
          )}
        </div>
      </section>

      {view === "organization" ? (
        organizations.length === 0 ? (
          <EmptyState message="現在公開できる収支報告書データはありません" />
        ) : filteredOrganizations.length === 0 ? (
          <EmptyState message="条件に合う政治団体はありません。条件を変えてお試しください。" />
        ) : (
          <ul className="space-y-3">
            {filteredOrganizations.map(({ organization: org, politicians, dissolved }) => {
              const latestReport = latestReportForOrganization(org.id);
              return (
                <li key={org.id}>
                  <Link
                    to={`/political-funds/${org.id}`}
                    className={`block rounded-xl bg-surface-container-low p-4 shadow-e1 transition hover:bg-surface-container-high sm:p-5 ${linkClass}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium text-on-surface">{org.name}</p>
                      <span className="shrink-0 rounded-full bg-primary-container px-2.5 py-0.5 text-xs font-semibold text-on-primary-container">
                        {org.organizationType}
                      </span>
                    </div>
                    {politicians.length > 0 && (
                      <p className="mt-1 text-xs text-on-surface-variant">
                        関連する政治家：{politicians.map((p) => `${p.name}（${POLITICIAN_ROLE_LABELS[p.role]}）`).join("、")}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-on-surface-variant">
                      公開状況：{latestReport ? latestReport.reportStatus : "情報未登録"}／最新年度：
                      {latestReport ? latestReport.fiscalYear : "未登録"}
                      {dissolved ? "／解散済み" : ""}
                    </p>
                    <p className="mt-1 text-xs text-on-surface-variant">最終確認日：{formatVerifiedAt(org.verifiedAt)}</p>
                    <p className="mt-1 text-xs text-on-surface-variant">提出先：{org.disclosureAuthority}</p>
                    <p className="mt-2 border-t border-outline-variant pt-2 text-sm text-primary">詳しく見る（収支報告書PDFへのリンクを含む）</p>
                  </Link>
                </li>
              );
            })}
          </ul>
        )
      ) : filteredPoliticians.length === 0 ? (
        <EmptyState message="条件に合う政治家はいません。条件を変えてお試しください。" />
      ) : (
        <ul className="space-y-3">
          {filteredPoliticians.map(({ politician: p, status, linked }) => (
            <li key={p.id} className="rounded-xl bg-surface-container-low p-4 shadow-e1 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-on-surface">
                  {p.name}
                  <span className="ml-2 text-xs font-normal text-on-surface-variant">（{POLITICIAN_ROLE_LABELS[p.role]}）</span>
                </p>
                <span className="shrink-0 rounded-full border border-outline-variant px-2.5 py-0.5 text-xs font-semibold text-on-surface">
                  {status}
                </span>
              </div>
              {linked.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {linked.map((l) => (
                    <li key={l.organization.id}>
                      <Link
                        to={`/political-funds/${l.organization.id}`}
                        className={`inline-flex min-h-11 items-center text-sm text-primary underline ${linkClass}`}
                      >
                        {l.organization.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <Link
                to={`${p.profileHref}#political-funds`}
                className={`mt-1 inline-flex min-h-11 items-center text-sm text-primary underline ${linkClass}`}
              >
                プロフィールの政治資金の欄を見る
              </Link>
            </li>
          ))}
        </ul>
      )}

      {organizations.length > 0 && hasOrganizationsWithoutReports && (
        <EmptyState message="収支の金額データは、多くの団体でデータベース化準備中です（公表元の収支報告書PDFが画像形式のため、当サイトの環境では自動的な読み取りができていません）。各団体のページから、公式資料のPDFを直接ご覧いただけます。" />
      )}

      {latestVerifiedAt && (
        <LastUpdated dataAsOfLabel="団体情報の最終確認日（最新値）" dataAsOf={formatJapaneseDate(latestVerifiedAt)} />
      )}

      <CorrectionRequestButton pageName="政治資金収支報告書" />
    </div>
  );
}
