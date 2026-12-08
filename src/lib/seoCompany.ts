/**
 * /companies/:id のSEO情報（TASK-266・272）。
 * seoDetail.ts（全詳細ページのSEOのため多くのデータを読み込み、約560KB）を企業ページから読み込まないよう、
 * 企業マスター（数KB）だけで組み立てる。seoDetail.ts の getSeoForPath からもこの関数を使う（結果は同一）。
 */
import companiesData from "../data/companies.json";
import { makeResult, notFound, type SeoOptions, type SeoResult } from "./seo";

interface CompanySeoEntry {
  id: string;
  officialName: string;
  corporateNumber: string | null;
}

const companies = (companiesData as { companies: CompanySeoEntry[] }).companies;

export const COMPANY_DETAIL_RE = /^\/companies\/([^/]+)$/;

/** 企業名と法人番号だけを使う（金額は説明文に入れない）。 */
export function companyDetailSeo(id: string, options?: SeoOptions): SeoResult {
  const company = companies.find((c) => c.id === id);
  if (!company) return notFound(`/companies/${id}`, "企業が見つかりません");
  return makeResult(
    {
      path: `/companies/${id}`,
      pageTitle: `${company.officialName}（政治資金収支報告書の取引先）`,
      description: `${company.officialName}${company.corporateNumber ? `（法人番号 ${company.corporateNumber}）` : ""}について、政治資金収支報告書の明細に記載された取引を、原本の該当ページとあわせて企業ごとに整理しています。`,
      breadcrumbs: [
        { label: "ホーム", to: "/" },
        { label: "政治資金収支報告書", to: "/political-funds" },
        { label: "取引先（企業）", to: "/companies" },
        { label: company.officialName },
      ],
    },
    options,
  );
}
