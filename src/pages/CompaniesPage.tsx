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
import { COMPANY_VERIFICATION_LABELS } from "../lib/companyProfileData";
import { formatPoliticalFundYen } from "../lib/politicalFunds";
import { getSeoForPath } from "../lib/seoDetail";

const linkClass =
  "underline decoration-1 underline-offset-2 text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export function CompaniesPage() {
  const location = useLocation();
  const seo = getSeoForPath(location.pathname);
  usePageTitle(seo);
  const { rows, coverageDescription, verifiedAt } = companyList;
  const confirmed = rows.filter((r) => r.verificationStatus === "confirmed").length;
  const withDonation = rows.filter((r) => r.donations.count > 0).length;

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

      <SectionCard title="企業の一覧">
        <ul className="space-y-2">
          {rows.map((r) => (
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
