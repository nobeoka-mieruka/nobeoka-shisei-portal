/**
 * 企業一覧（/companies）の検索（TASK-266・企業検索、Phase91〜92）。データを読み込まない軽いモジュール。
 * 検索語は、正式名称・原本での表記・旧商号・法人番号・取引のある政治団体・関係する政治家に対して照合する。
 * 名寄せはしない（表記を揃えて照合するだけで、別の企業を同一とはみなさない）。
 */
import type { CompanyListRow } from "./companyProfileData";

/** 照合用に表記を揃える：全角半角（NFKC）、空白、法人格の書き方、カタカナ→ひらがな、ヶ/ケ。 */
export function normalizeCompanyText(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/[（(]株[)）]|㈱/g, "株式会社")
    .replace(/[（(]有[)）]|㈲/g, "有限会社")
    .replace(/[ヶケヵ]/g, "け")
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .toLowerCase();
}

export interface CompanySearchQuery {
  q?: string;
  fiscalYear?: number;
  flow?: "paid" | "donation";
  category?: string;
  minAmount?: number;
  maxAmount?: number;
}

function haystack(r: CompanyListRow): string[] {
  return [
    r.officialName,
    ...r.namesInReports,
    ...r.formerNames,
    r.corporateNumber ?? "",
    ...r.organizations.map((o) => o.name),
    ...r.politicians.map((p) => p.name),
  ].map(normalizeCompanyText);
}

export function searchCompanies(rows: CompanyListRow[], query: CompanySearchQuery): CompanyListRow[] {
  const terms = (query.q ?? "")
    .split(/[\s　]+/)
    .map((t) => normalizeCompanyText(t))
    .filter(Boolean);
  return rows.filter((r) => {
    const hs = haystack(r);
    // 複数語は AND（すべての語がどこかに含まれる）
    if (!terms.every((t) => hs.some((h) => h.includes(t)))) return false;
    const min = query.minAmount ?? 0;
    const max = query.maxAmount ?? Number.POSITIVE_INFINITY;
    // 年分・向き・費目・金額は、同じ1件の明細で同時に満たすものがある企業だけを残す
    return r.itemFacets.some(
      (i) =>
        (query.fiscalYear === undefined || i.fiscalYear === query.fiscalYear) &&
        (!query.flow || i.flow === query.flow) &&
        (!query.category || i.category === query.category) &&
        i.amount >= min &&
        i.amount <= max,
    );
  });
}
