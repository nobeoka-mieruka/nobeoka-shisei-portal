/**
 * /companies 政治資金の取引先（企業）の一覧（TASK-266、Phase92）。
 * データはビルド時に計算した仮想モジュール（virtual:company-list）。件数・金額は明細から自動集計する。
 */
import { Link, useLocation } from "react-router-dom";
import companyList from "virtual:company-list";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { formatJapaneseDate, toEraYearLabel } from "../config/site";
import { usePageTitle } from "../hooks/usePageTitle";
import { COMPANY_VERIFICATION_LABELS } from "../lib/companyLabels";
import { formatPoliticalFundYen } from "../lib/politicalFunds";
import { getSeoForPath } from "../lib/seo";
import { searchCompanies, type CompanySearchQuery } from "../lib/companySearch";
import { useHydratedSearchParams } from "../hooks/useHydratedSearchParams";
import { useMemo, type FormEvent } from "react";

const linkClass =
  "underline decoration-1 underline-offset-2 text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export function CompaniesPage() {
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  usePageTitle(seo);
  const { rows, coverageDescription, verifiedAt } = companyList;
  const confirmed = rows.filter((r) => r.verificationStatus === "confirmed").length;
  const withDonation = rows.filter((r) => r.donations.count > 0).length;
  // 検索条件は URL のクエリで共有できる（?q=…&year=2023&flow=paid&category=…&min=…&max=…）。
  const [params, setParams] = useHydratedSearchParams();
  const years = useMemo(() => [...new Set(rows.flatMap((r) => r.fiscalYears))].sort((a, b) => b - a), [rows]);
  const categories = useMemo(() => [...new Set(rows.flatMap((r) => r.categories))].sort((a, b) => a.localeCompare(b, "ja")), [rows]);
  const num = (v: string | null) => (v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const query: CompanySearchQuery = {
    q: params.get("q") ?? "",
    fiscalYear: num(params.get("year")),
    flow: params.get("flow") === "paid" || params.get("flow") === "donation" ? (params.get("flow") as "paid" | "donation") : undefined,
    category: params.get("category") || undefined,
    minAmount: num(params.get("min")),
    maxAmount: num(params.get("max")),
  };
  const filtered = searchCompanies(rows, query);
  const filtering = Boolean(query.q || query.fiscalYear !== undefined || query.flow || query.category || query.minAmount !== undefined || query.maxAmount !== undefined);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const next = new URLSearchParams();
    for (const k of ["q", "year", "flow", "category", "min", "max"]) {
      const v = String(fd.get(k) ?? "").trim();
      if (v) next.set(k, v);
    }
    setParams(next, { replace: true, preventScrollReset: true });
  };
  const inputClass =
    "min-h-11 w-full rounded-lg border border-outline bg-surface px-3 text-base text-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary";

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />
      <h1 className="text-xl font-semibold text-on-surface sm:text-2xl">政治資金の取引先（企業）</h1>
      <p className="text-sm leading-relaxed text-on-surface-variant">
        政治資金収支報告書（宮崎県選挙管理委員会の公表資料）の明細に記載された企業を、原本で照合した範囲で一覧にしています。
        法人番号は国税庁の法人番号公表サイトで、名称と所在地の両方が一致した場合だけ「確認済み」としています。
      </p>
      <p className="rounded-xl bg-surface-container-low p-3 text-xs leading-relaxed text-on-surface-variant">
        登録 {rows.length}社（法人番号を確認済み {confirmed}社）。政治団体への寄附の記載がある企業は {withDonation}社で、それ以外は政治団体から企業への支払（印刷代・事務所賃料など）です。
        取引の記録があることは、企業と政治家の関係の良し悪しや、行政との関係を示すものではありません。政治団体の収支は議員・市長個人の収支ではありません。
      </p>

      <SectionCard title="企業を探す">
        <form onSubmit={onSubmit} key={params.toString()} className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="search" aria-label="企業の検索">
          <label className="text-sm sm:col-span-2">
            <span className="mb-1 block text-xs text-on-surface-variant">企業名・法人番号・原本での表記・旧商号・政治団体名・政治家名（空白区切りで複数語）</span>
            <input name="q" type="search" defaultValue={query.q} className={inputClass} />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-on-surface-variant">年分</span>
            <select name="year" defaultValue={query.fiscalYear ?? ""} className={inputClass}>
              <option value="">すべて</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {toEraYearLabel(y)}分（{y}年）
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-on-surface-variant">区分</span>
            <select name="flow" defaultValue={query.flow ?? ""} className={inputClass}>
              <option value="">すべて</option>
              <option value="paid">政治団体からの支払</option>
              <option value="donation">政治団体への寄附</option>
            </select>
          </label>
          <label className="text-sm sm:col-span-2">
            <span className="mb-1 block text-xs text-on-surface-variant">費目</span>
            <select name="category" defaultValue={query.category ?? ""} className={inputClass}>
              <option value="">すべて</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-on-surface-variant">明細1件の金額（下限・円）</span>
            <input name="min" type="number" inputMode="numeric" min={0} defaultValue={query.minAmount ?? ""} className={inputClass} />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-on-surface-variant">明細1件の金額（上限・円）</span>
            <input name="max" type="number" inputMode="numeric" min={0} defaultValue={query.maxAmount ?? ""} className={inputClass} />
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-medium text-on-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              検索する
            </button>
            {filtering && (
              <Link to="/companies" className={`inline-flex min-h-11 items-center text-sm ${linkClass}`}>
                条件をすべて解除
              </Link>
            )}
          </div>
        </form>
        <p className="mt-2 text-xs text-on-surface-variant" aria-live="polite">
          {filtering ? `条件に合う企業：${filtered.length}社（全${rows.length}社）。年分・区分・費目・金額は、同じ明細で同時に満たすものがある企業を表示します。` : `全${rows.length}社`}
        </p>
      </SectionCard>

      <SectionCard title="企業の一覧">
        {filtered.length === 0 && <p className="text-sm text-on-surface-variant">条件に合う企業は、収録範囲にはありません。</p>}
        <ul className="space-y-2">
          {filtered.map((r) => (
            <li key={r.id} className="rounded-xl border border-outline-variant p-3">
              <Link to={`/companies/${r.id}`} className={`inline-flex min-h-11 items-center break-words font-medium ${linkClass}`}>
                {r.officialName}
              </Link>
              <p className="text-xs text-on-surface-variant">
                {COMPANY_VERIFICATION_LABELS[r.verificationStatus]}
                {r.corporateNumber ? `（${r.corporateNumber}）` : ""}
                {r.headOfficePrefecture && r.headOfficeMunicipality ? `・${r.headOfficePrefecture}${r.headOfficeMunicipality}` : ""}
              </p>
              <p className="mt-0.5 text-xs text-on-surface-variant">
                政治団体からの支払 {formatPoliticalFundYen(r.paid.amount)}（{r.paid.count}件）
                {r.donations.count > 0 ? `・政治団体への寄附 ${formatPoliticalFundYen(r.donations.amount)}（${r.donations.count}件）` : ""}・
                {r.organizationCount}団体・{r.fiscalYears.map((y) => `${toEraYearLabel(y)}分`).join("・")}
              </p>
            </li>
          ))}
        </ul>
      </SectionCard>

      <SectionCard title="収録範囲">
        <p className="text-xs leading-relaxed text-on-surface-variant">{coverageDescription}</p>
        <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
          企業からの寄附が一覧に無いことは、収録した報告書の明細に記載が無いという意味です。収録していない年分・報告書や、様式上の基準額未満で明細の記載がない寄附は含みません。
          企業マスターの最終確認日：{formatJapaneseDate(verifiedAt)}
        </p>
        <Link to="/political-funds/search" className={`mt-2 inline-flex min-h-11 items-center text-sm ${linkClass}`}>
          政治資金の明細検索で探す
        </Link>
      </SectionCard>
    </div>
  );
}
