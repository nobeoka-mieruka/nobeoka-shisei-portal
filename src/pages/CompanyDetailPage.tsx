/**
 * /companies/:id 企業プロフィール（TASK-266、Phase92〜95）。
 * 政治資金収支報告書の原本で照合した明細だけを、企業ごとに整理して表示する。
 * データはビルド時に企業ごとに計算した仮想モジュール（virtual:company-profile:<id>）から読み込む。
 */
import { use } from "react";
import { Link, useParams } from "react-router-dom";
import companyProfileLoaders from "virtual:company-profile-loaders";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { JsonLd } from "../components/JsonLd";
import { SectionCard } from "../components/SectionCard";
import { CompanyFundFlowSection } from "../components/politicalFunds/CompanyFundFlowSection";
import { formatJapaneseDate, toEraYearLabel } from "../config/site";
import { usePageTitle } from "../hooks/usePageTitle";
import { COMPANY_VERIFICATION_LABELS } from "../lib/companyLabels";
import type { CompanyProfileData, CompanyTransactionRow } from "../lib/companyProfileData";
import { formatPoliticalFundYen } from "../lib/politicalFunds";
import { notFound } from "../lib/seo";

const linkClass =
  "underline decoration-1 underline-offset-2 text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

type Load = CompanyProfileData | { kind: "notFound" };

// 企業ID → 読み込み中／読み込み済みのデータ（use() に同じ Promise を渡し続けるために保持する）。
const cache = new Map<string, Promise<Load>>();
function loadCompany(id: string): Promise<Load> {
  let p = cache.get(id);
  if (!p) {
    const loader = Object.prototype.hasOwnProperty.call(companyProfileLoaders, id) ? companyProfileLoaders[id] : undefined;
    p = loader ? loader().then((m) => m.default) : Promise.resolve({ kind: "notFound" as const });
    cache.set(id, p);
  }
  return p;
}

const FLOW_LABELS: Record<CompanyTransactionRow["flow"], string> = {
  paid: "政治団体からの支払",
  donation: "政治団体への寄附",
  otherIncome: "政治団体への寄附以外の支払",
};

function yearLabel(y: number): string {
  return `${toEraYearLabel(y)}分（${y}年）`;
}

export function CompanyDetailPage() {
  const { id = "" } = useParams<{ id: string }>();
  const data = use(loadCompany(id));
  return <CompanyDetailView data={data} />;
}

function CompanyDetailView({ data }: { data: Load }) {
  const { id = "" } = useParams<{ id: string }>();
  // SEO はビルド時に seoDetail の getSeoForPath で導出したもの（プリレンダリングと同一）。
  const seo = data.kind === "company" ? data.seo : notFound(`/companies/${id}`, "企業が見つかりません");
  usePageTitle(seo);

  if (data.kind === "notFound") {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
        <Breadcrumbs items={[{ label: "ホーム", to: "/" }, { label: "政治資金の取引先（企業）", to: "/companies" }]} />
        <p className="rounded-xl bg-surface-container-low p-8 text-center text-sm text-on-surface-variant">お探しの企業の情報が見つかりませんでした。</p>
        <Link
          to="/companies"
          className="inline-flex min-h-11 items-center rounded-full bg-primary-container px-4 py-2 text-sm font-medium text-on-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          企業の一覧に戻る
        </Link>
      </div>
    );
  }

  const { company } = data;
  const location1 =
    company.headOfficePrefecture && company.headOfficeMunicipality ? `${company.headOfficePrefecture}${company.headOfficeMunicipality}` : null;

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4 sm:px-6">
      {seo.jsonLd.map((entry) => (
        <JsonLd key={entry.id} id={entry.id} data={entry.data} />
      ))}
      <Breadcrumbs items={seo.breadcrumbs} />

      <div className="rounded-2xl bg-gradient-to-br from-primary-container to-surface-container-low p-5 shadow-e1 sm:p-6">
        <span className="inline-flex rounded-full bg-surface-container-lowest px-2.5 py-0.5 text-xs font-semibold text-on-surface">
          {COMPANY_VERIFICATION_LABELS[company.verificationStatus]}
        </span>
        <h1 className="mt-2 break-words text-xl font-semibold leading-relaxed text-on-primary-container sm:text-2xl">{company.officialName}</h1>
        <dl className="mt-2 space-y-1 text-sm text-on-primary-container/90">
          <div>
            <dt className="inline">法人番号：</dt>
            <dd className="inline break-all">{company.corporateNumber ?? "未確認"}</dd>
          </div>
          <div>
            <dt className="inline">本店所在地（市区町村まで）：</dt>
            <dd className="inline">{location1 ?? "未確認"}</dd>
          </div>
          <div>
            <dt className="inline">収支報告書での表記：</dt>
            <dd className="inline break-words">{data.namesInReports.join("、") || "―"}</dd>
          </div>
          {company.formerNames.length > 0 && (
            <div>
              <dt className="inline">旧商号：</dt>
              <dd className="inline break-words">{company.formerNames.join("、")}</dd>
            </div>
          )}
        </dl>
        <p className="mt-2 text-xs leading-relaxed text-on-primary-container/80">
          {company.verificationNote}
          {company.sourceUrl && (
            <>
              {" "}
              <a href={company.sourceUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
                国税庁 法人番号公表サイトで見る（外部サイト）
              </a>
            </>
          )}
          （確認日：{formatJapaneseDate(company.checkedAt)}）
        </p>
      </div>

      <p className="rounded-xl bg-surface-container-low p-3 text-xs leading-relaxed text-on-surface-variant">
        このページは、政治資金収支報告書（宮崎県選挙管理委員会の公表資料）に記載された取引を、原本で照合した範囲で企業ごとに整理したものです。
        政治団体の収支は政治団体のものであり、議員・市長個人の支出や収入ではありません。取引の記録があることは、
        企業と政治家の関係の良し悪しや、行政との関係を示すものではありません。当サイトは評価・順位付けを行っていません。
      </p>

      <SectionCard title="取引の概要（確認済みの明細）">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-surface-container-low p-3">
            <dt className="text-xs text-on-surface-variant">政治団体からこの企業への支払</dt>
            <dd className="mt-1 text-lg font-semibold text-on-surface">
              {formatPoliticalFundYen(data.paid.amount)}
              <span className="ml-1 text-sm font-normal">（{data.paid.count}件）</span>
            </dd>
          </div>
          <div className="rounded-xl bg-surface-container-low p-3">
            <dt className="text-xs text-on-surface-variant">この企業から政治団体への寄附</dt>
            <dd className="mt-1 text-sm text-on-surface">
              {data.donations.count > 0 ? (
                <>
                  <span className="text-lg font-semibold">{formatPoliticalFundYen(data.donations.amount)}</span>（{data.donations.count}件）
                </>
              ) : (
                "収録範囲の明細には記載がありません"
              )}
            </dd>
          </div>
        </dl>
        <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
          「記載がありません」は、当サイトが収録した報告書の明細に見当たらないという意味で、寄附が無かったことを示すものではありません（収録していない年分・報告書や、様式上の基準額未満で明細の記載がない寄附は含みません）。
          {data.excludedCount > 0 && ` このほか、原本と照合できていない明細が${data.excludedCount}件あり、上の金額には含めていません。`}
        </p>
      </SectionCard>

      <SectionCard title="年分別">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[20rem] text-sm">
            <thead>
              <tr className="border-b border-outline-variant text-left text-xs text-on-surface-variant">
                <th scope="col" className="py-2 pr-2 font-medium">年分</th>
                <th scope="col" className="py-2 pr-2 text-right font-medium">政治団体からの支払</th>
                <th scope="col" className="py-2 text-right font-medium">政治団体への寄附</th>
              </tr>
            </thead>
            <tbody>
              {data.byYear.map((y) => (
                <tr key={y.fiscalYear} className="border-b border-outline-variant/50">
                  <th scope="row" className="py-2 pr-2 text-left font-normal">{yearLabel(y.fiscalYear)}</th>
                  <td className="py-2 pr-2 text-right">
                    {formatPoliticalFundYen(y.paid.amount)}（{y.paid.count}件）
                  </td>
                  <td className="py-2 text-right">{y.donations.count > 0 ? `${formatPoliticalFundYen(y.donations.amount)}（${y.donations.count}件）` : "記載なし"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard title="費目別">
        <ul className="space-y-1.5 text-sm">
          {data.byCategory.map((c) => (
            <li key={`${c.flow}-${c.category}`} className="flex flex-wrap justify-between gap-x-3 border-b border-outline-variant/50 py-1.5">
              <span className="break-words">
                {c.category}
                <span className="ml-1 text-xs text-on-surface-variant">（{FLOW_LABELS[c.flow]}）</span>
              </span>
              <span>
                {formatPoliticalFundYen(c.amount)}（{c.count}件）
              </span>
            </li>
          ))}
        </ul>
      </SectionCard>

      <SectionCard title="取引のある政治団体">
        <ul className="space-y-3 text-sm">
          {data.byOrganization.map((o) => (
            <li key={o.organizationId} className="rounded-xl bg-surface-container-low p-3">
              <Link to={`/political-funds/${o.organizationId}`} className={`inline-flex min-h-11 items-center font-medium ${linkClass}`}>
                {o.organizationName}
              </Link>
              <p className="text-xs text-on-surface-variant">
                支払 {formatPoliticalFundYen(o.paid.amount)}（{o.paid.count}件）
                {o.donations.count > 0 && `／寄附 ${formatPoliticalFundYen(o.donations.amount)}（${o.donations.count}件）`}
              </p>
              {o.politicians.length > 0 && (
                <p className="mt-1 text-xs text-on-surface-variant">
                  この政治団体と公式資料で関係を確認できた政治家：
                  {o.politicians.map((p, i) => (
                    <span key={p.id}>
                      {i > 0 && "、"}
                      <Link to={p.href} className={linkClass}>
                        {p.name}
                      </Link>
                      （{p.roleLabel}）
                    </span>
                  ))}
                </p>
              )}
            </li>
          ))}
        </ul>
      </SectionCard>

      <CompanyFundFlowSection data={data} />

      <SectionCard title="明細（原本の該当ページ）">
        <ul className="space-y-2 text-sm">
          {data.items.map((t) => (
            <li key={t.id} className="rounded-xl border border-outline-variant p-3">
              <p className="font-medium">
                {formatPoliticalFundYen(t.amount)}
                <span className="ml-2 text-xs font-normal text-on-surface-variant">{FLOW_LABELS[t.flow]}</span>
              </p>
              <p className="mt-0.5 break-words text-xs text-on-surface-variant">
                {yearLabel(t.fiscalYear)}
                {t.date ? `・${formatJapaneseDate(t.date)}` : "・日付の記載なし"}・{t.organizationName}・{t.category}
                {t.purpose ? `・${t.purpose}` : ""}
              </p>
              <p className="mt-0.5 break-words text-xs text-on-surface-variant">原本の表記：{t.nameInReport ?? "―"}</p>
              <a href={t.pageLink} target="_blank" rel="noopener noreferrer" className={`mt-1 inline-flex min-h-11 items-center text-xs ${linkClass}`}>
                原本PDF {t.pageNumber}ページ（宮崎県ホームページ・別タブ）
              </a>
            </li>
          ))}
        </ul>
      </SectionCard>

      <SectionCard title="収録範囲">
        <p className="text-xs leading-relaxed text-on-surface-variant">{data.coverageDescription}</p>
        <Link to="/political-funds/search" className={`mt-2 inline-flex min-h-11 items-center text-sm ${linkClass}`}>
          政治資金の明細検索で探す
        </Link>
      </SectionCard>
    </div>
  );
}
