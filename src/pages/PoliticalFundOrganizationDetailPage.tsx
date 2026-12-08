import { Link, useLocation, useParams } from "react-router-dom";
import { getPoliticalFundOrganization, reportsForOrganization, formatPoliticalFundYen } from "../lib/politicalFunds";
import { POLITICAL_FUND_EXPENDITURE_LABELS, POLITICAL_FUND_INCOME_LABELS } from "../lib/politicalFundLabels";
import { politicalFundDataset } from "../lib/politicalFundProfile";
import {
  isOrganizationDissolved,
  linkedPoliticianIdsFor,
  organizationFact,
  derivePoliticalFundProfileStatus,
  organizationAliasNames,
} from "../lib/politicalFundProfileCore";
import { PoliticalFundPublicationFacts, PoliticalFundReportSource } from "../components/politicalFunds/PoliticalFundReportSource";
import { PoliticalFundBreakdownCharts } from "../components/politicalFunds/PoliticalFundBreakdownCharts";
import { POLITICIAN_ROLE_LABELS, getPolitician, type PoliticianSummary } from "../lib/politicalFundPoliticians";
import { formatJapaneseDate } from "../config/site";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { SourceLink } from "../components/SourceLink";
import { LastUpdatedInfo } from "../components/LastUpdatedInfo";
import { EmptyState } from "../components/EmptyState";
import { CorrectionRequestButton } from "../components/CorrectionRequestButton";
import { usePageTitle } from "../hooks/usePageTitle";
import { getSeoForPath } from "../lib/seoDetail";
import { humanizeDataNote } from "../lib/citizenTermLabels";
import companyList from "virtual:company-list";

/** 取引のある企業（企業一覧の集計から。TASK-266：企業ページとの双方向リンク）。 */
function companiesForOrganization(organizationId: string) {
  return companyList.rows.filter((r) => r.organizations.some((o) => o.id === organizationId));
}


/** 提出先（disclosureAuthority）ごとの、収支報告書を公表している公式サイトのトップページ。 */
const DISCLOSURE_AUTHORITY_PAGE_URL: Record<string, string> = {
  宮崎県選挙管理委員会: "https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public.html",
};

const INCOME_LABELS = POLITICAL_FUND_INCOME_LABELS;
const EXPENDITURE_LABELS = POLITICAL_FUND_EXPENDITURE_LABELS;

const relatedLinkClass =
  "inline-flex min-h-11 items-center rounded-full bg-surface-container-high px-4 py-2 text-sm font-medium text-on-surface transition hover:bg-surface-container-highest focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Phase309：関連する政治家（IDで紐付いたもの）のプロフィール・経歴・在任期間・一般質問・議案への導線。 */
function RelatedPoliticianLinks({ politician }: { politician: PoliticianSummary }) {
  const { status } = derivePoliticalFundProfileStatus(politicalFundDataset, politician.id);
  const links: { to: string; label: string }[] = [
    { to: politician.profileHref, label: "プロフィール" },
    { to: `${politician.profileHref}#political-funds`, label: "プロフィール内の政治資金" },
  ];
  if (politician.role === "current-member") {
    links.push({ to: `${politician.profileHref}#career`, label: "経歴" });
    links.push({ to: `${politician.profileHref}#tenure`, label: "在任期間・選挙結果" });
  } else {
    links.push({ to: `${politician.profileHref}#tenure`, label: "在任期間" });
  }
  if (politician.questionsHref) links.push({ to: politician.questionsHref, label: "一般質問" });
  else if (!politician.isMayor) links.push({ to: `${politician.profileHref}#questions`, label: "一般質問" });
  if (!politician.isMayor) links.push({ to: `${politician.profileHref}#bill-votes`, label: "議案・採決記録" });
  else if (politician.isCurrent) links.push({ to: "/mayor", label: "市長提出議案・公約" });
  return (
    <div className="rounded-lg border border-outline-variant p-3">
      <p className="text-sm font-medium text-on-surface">
        {politician.name}
        <span className="ml-2 text-xs text-on-surface-variant">（{POLITICIAN_ROLE_LABELS[politician.role]}）</span>
      </p>
      <p className="mt-0.5 text-xs text-on-surface-variant">政治資金の収録状況：{status}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {links.map((l) => (
          <Link key={l.to + l.label} to={l.to} className={relatedLinkClass}>
            {l.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

function BreakdownList({
  breakdown,
  labels,
}: {
  breakdown: Record<string, number | null> | null;
  labels: Record<string, string>;
}) {
  if (!breakdown) return <EmptyState message="内訳は情報未登録です。" status="not_collected" />;
  return (
    <dl className="divide-y divide-outline-variant text-sm">
      {Object.keys(labels).map((key) => (
        <div key={key} className="flex items-center justify-between gap-2 py-1.5">
          <dt className="text-on-surface-variant">{labels[key]}</dt>
          <dd className="font-medium text-on-surface">{formatPoliticalFundYen(breakdown[key])}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PoliticalFundOrganizationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const organization = id ? getPoliticalFundOrganization(id) : undefined;
  const seo = getSeoForPath(location.pathname);

  usePageTitle(seo);

  if (!organization) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
        <Breadcrumbs items={[{ label: "ホーム", to: "/" }, { label: "政治資金収支報告書", to: "/political-funds" }]} />
        <p className="rounded-xl bg-surface-container-low p-8 text-center text-sm text-on-surface-variant">
          お探しの政治団体の情報が見つかりませんでした。
        </p>
        <Link
          to="/political-funds"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary-container px-4 py-2 text-sm font-medium text-on-primary-container transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          政治資金収支報告書の一覧に戻る
        </Link>
      </div>
    );
  }

  const reports = reportsForOrganization(organization.id);
  // Phase309：関連する政治家は、ID（relatedMemberId と politicalFundSurveyStatus.json の organizationLinks）だけで引く。
  // 氏名の文字列一致では結び付けない。
  const relatedPoliticians = linkedPoliticianIdsFor(politicalFundDataset, organization.id)
    .map((pid) => getPolitician(pid))
    .filter((p): p is PoliticianSummary => !!p);
  const dissolved = isOrganizationDissolved(politicalFundDataset, organization.id);
  const fact = organizationFact(politicalFundDataset, organization.id);

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />

      <div className="rounded-2xl bg-gradient-to-br from-primary-container to-surface-container-low p-5 shadow-e1 sm:p-6">
        <span className="inline-flex rounded-full bg-surface-container-lowest px-2.5 py-0.5 text-xs font-semibold text-on-surface">
          {organization.organizationType}
        </span>
        <h1 className="mt-2 text-xl font-semibold leading-relaxed text-on-primary-container break-words sm:text-2xl">
          {organization.name}
        </h1>
        {organizationAliasNames(organization).length > 0 && (
          <p className="mt-1 break-words text-sm text-on-primary-container/80">
            別の表記（公表資料での表記）：{organizationAliasNames(organization).join("、")}
          </p>
        )}
        <p className="mt-1 text-sm text-on-primary-container/80">代表者：{organization.representativeName ?? "確認中"}</p>
        {relatedPoliticians.length === 0 && organization.relatedPersonName && (
          <p className="mt-1 text-sm text-on-primary-container/80">関連する氏名（参考）：{organization.relatedPersonName}</p>
        )}
        <p className="mt-1 text-sm text-on-primary-container/80">
          現存／解散：{dissolved ? `解散済み${fact?.dissolvedOn ? `（${formatJapaneseDate(fact.dissolvedOn)}）` : ""}` : "解散の記録は当サイトに登録されていません"}
        </p>
      </div>

      <p className="rounded-xl bg-surface-container-low p-3 text-xs leading-relaxed text-on-surface-variant">
        出典：{organization.disclosureAuthority}の公表資料／当サイトは公式サイトではありません。掲載内容は公表資料の記載をそのまま整理したもので、金額の多い・少ないについての評価や順位付けは行っていません。
      </p>

      {relatedPoliticians.length > 0 && (
        <SectionCard title="関連する政治家">
          <p className="mb-2 text-xs leading-relaxed text-on-surface-variant">
            公式資料で本人との関係を確認できた政治家です。この団体の収支は政治団体の収支であり、政治家本人の個人的な収入・資産ではありません。
          </p>
          <div className="space-y-2">
            {relatedPoliticians.map((p) => (
              <RelatedPoliticianLinks key={p.id} politician={p} />
            ))}
          </div>
        </SectionCard>
      )}

      <SectionCard title="団体情報">
        <dl className="divide-y divide-outline-variant text-sm">
          <div className="flex items-center justify-between gap-2 py-1.5">
            <dt className="text-on-surface-variant">会計責任者</dt>
            <dd className="font-medium text-on-surface">{organization.treasurerName ?? "確認中"}</dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-1.5">
            <dt className="text-on-surface-variant">収支報告書の提出先</dt>
            <dd className="font-medium text-on-surface">{organization.disclosureAuthority}</dd>
          </div>
        </dl>
        {organization.officialListUrl && (
          <SourceLink url={organization.officialListUrl} label="公表元の一覧ページを見る" className="mt-3" />
        )}
        {DISCLOSURE_AUTHORITY_PAGE_URL[organization.disclosureAuthority] && (
          <SourceLink
            url={DISCLOSURE_AUTHORITY_PAGE_URL[organization.disclosureAuthority]}
            label={`${organization.disclosureAuthority}の公式公表ページを見る`}
            className="mt-2"
          />
        )}
        {organization.notes && <p className="mt-3 text-xs leading-relaxed text-on-surface-variant">{humanizeDataNote(organization.notes)}</p>}
      </SectionCard>

      {companiesForOrganization(organization.id).length > 0 && (
        <SectionCard title="取引のある企業">
          <p className="mb-2 text-xs leading-relaxed text-on-surface-variant">
            この団体の収支報告書の明細（原本で照合した範囲）に記載された企業です。取引の記録があることは、関係の良し悪しを示すものではありません。
          </p>
          <ul className="flex flex-wrap gap-2">
            {companiesForOrganization(organization.id).map((c) => (
              <li key={c.id}>
                <Link
                  to={`/companies/${c.id}`}
                  className="inline-flex min-h-11 items-center rounded-full border border-outline-variant px-3 text-sm text-primary underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {c.officialName}
                </Link>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}
      <SectionCard title="収支報告書">
        {reports.length === 0 ? (
          <div className="space-y-3">
            <p className="rounded-lg bg-surface-container-high/70 px-3 py-2.5 text-xs leading-relaxed text-on-surface-variant">
              金額データのデータベース化準備中です。{organization.disclosureAuthority}が公表する収支報告書PDFの多くは紙資料をスキャンした画像形式のため、当サイトの環境では文字を自動的に読み取れていません。OCR技術の導入や手入力での確認ができ次第、収入・支出・繰越額等を順次追加します。
            </p>
            {organization.officialListUrl && (
              <SourceLink url={organization.officialListUrl} label="収支報告書PDFを見る（外部サイト・公式資料）" />
            )}
          </div>
        ) : (
          <ul className="space-y-4">
            {reports.map((report) => (
              <li key={report.id} id={report.id} className="scroll-mt-20 rounded-lg border border-outline-variant p-3 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium text-on-surface">{report.fiscalYear}</p>
                  <span className="shrink-0 rounded-full bg-surface-container-high px-2.5 py-0.5 text-xs font-semibold text-on-surface">
                    {report.reportStatus}
                  </span>
                </div>

                <dl className="mt-2 divide-y divide-outline-variant text-sm">
                  <PoliticalFundPublicationFacts report={report} rowClassName="flex items-center justify-between gap-2 py-1.5" />
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <dt className="text-on-surface-variant">前年繰越額</dt>
                    <dd className="font-medium text-on-surface">{formatPoliticalFundYen(report.carriedOverFromPreviousYear)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <dt className="text-on-surface-variant">本年収入額</dt>
                    <dd className="font-medium text-on-surface">{formatPoliticalFundYen(report.totalIncome)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <dt className="text-on-surface-variant">本年支出額</dt>
                    <dd className="font-medium text-on-surface">{formatPoliticalFundYen(report.totalExpenditure)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <dt className="text-on-surface-variant">翌年繰越額</dt>
                    <dd className="font-medium text-on-surface">{formatPoliticalFundYen(report.carriedOverToNextYear)}</dd>
                  </div>
                </dl>

                <details className="mt-3">
                  <summary className="block cursor-pointer py-3 text-sm text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                    収入の内訳を見る
                  </summary>
                  <div className="mt-2">
                    <BreakdownList
                      breakdown={report.incomeBreakdown as Record<string, number | null> | null}
                      labels={INCOME_LABELS}
                    />
                  </div>
                </details>

                <details className="mt-3">
                  <summary className="block cursor-pointer py-3 text-sm text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                    支出の内訳を見る
                  </summary>
                  <div className="mt-2">
                    <BreakdownList
                      breakdown={report.expenditureBreakdown as Record<string, number | null> | null}
                      labels={EXPENDITURE_LABELS}
                    />
                  </div>
                </details>

                <PoliticalFundBreakdownCharts report={report} organizationName={organization.name} />
                <PoliticalFundReportSource
                  report={report}
                  organizationId={organization.id}
                  organizationName={organization.name}
                  disclosureAuthority={organization.disclosureAuthority}
                />
                {report.notes && <p className="mt-3 text-xs leading-relaxed text-on-surface-variant">{humanizeDataNote(report.notes)}</p>}
                <LastUpdatedInfo verifiedAt={report.verifiedAt ?? undefined} className="mt-3" />
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <LastUpdatedInfo verifiedAt={organization.verifiedAt ?? undefined} className="px-1" />

      <CorrectionRequestButton pageName={organization.name} />
    </div>
  );
}
