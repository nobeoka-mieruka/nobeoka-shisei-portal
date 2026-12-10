/**
 * 入札結果（/bids）のデータ。src/data/bidResults.json（scripts/build-bid-results.mjs で公式PDFの読み取り結果から生成）を、
 * ビルド時に Node 上で集計し、結果だけを仮想モジュールに埋め込む（vite.config.ts の bidResultsPlugin）。
 *
 * - 一覧ページの初回表示（virtual:bid-results-summary）には件数・集計と直近の案件だけを入れる。
 * - 年度ごとの全件（入札者の一覧を含む）は virtual:bid-results-year:<年度> に分け、ページで必要になったときに読み込む。
 * - 企業マスター（src/data/companies.json）との対応は、名称が一致する候補を数えるだけで、関連付けはしない
 *   （入札結果表に法人番号・所在地がなく、名称だけでは同一法人と確認できないため）。
 */
import bidFile from "../data/bidResults.json" with { type: "json" };
import companiesFile from "../data/companies.json" with { type: "json" };

export interface BidRecord {
  id: string;
  fiscalYear: number;
  procurementCategory: string;
  department: string | null;
  caseNumber: string | null;
  businessType: string | null;
  title: string;
  method: string;
  result: string;
  bidAmountExclTax: number | null;
  awardAmountInclTax: number | null;
  comparisonPrice: number | null;
  minimumPrice: number | null;
  plannedPrice: number | null;
  awardRatePercent: number | null;
  winner: string | null;
  bidDate: string | null;
  bidSubmissionDeadline?: string | null;
  openDate: string | null;
  bidderCount: number;
  bidders: { name: string; amountExclTax: number | null; note: string | null }[];
  source: { pdfUrl: string; pages: number[]; listPageUrl: string; label: string };
}

const file = bidFile as unknown as { description: string; sourceIndexUrl: string; fiscalYears: number[]; checkedAt: string; records: BidRecord[] };

/** 「（株）」「株式会社」などの表記を揃えた名称（企業マスターとの名称一致の数え上げだけに使う） */
export function normalizeCompanyName(s: string): string {
  return (s ?? "")
    .normalize("NFKC")
    .replace(/\(株\)|㈱/g, "株式会社")
    .replace(/\(有\)|㈲/g, "有限会社")
    .replace(/\(同\)/g, "合同会社")
    .replace(/\s+/g, "")
    .replace(/ヶ/g, "ケ");
}

export function bidResultYears(): number[] {
  return [...file.fiscalYears];
}

export function buildBidResultYear(fiscalYear: number): BidRecord[] {
  return file.records.filter((r) => r.fiscalYear === fiscalYear);
}

export function buildBidResultsSummary() {
  const records = file.records;
  const byYear = file.fiscalYears.map((fy) => {
    const rs = records.filter((r) => r.fiscalYear === fy);
    const awarded = rs.filter((r) => r.result === "落札");
    return {
      fiscalYear: fy,
      cases: rs.length,
      awarded: awarded.length,
      notAwarded: rs.length - awarded.length,
      awardTotalInclTax: awarded.reduce((s, r) => s + (r.awardAmountInclTax ?? 0), 0),
      firstOpenDate: rs.map((r) => r.openDate).filter(Boolean).sort()[0] ?? null,
      lastOpenDate: rs.map((r) => r.openDate).filter(Boolean).sort().at(-1) ?? null,
    };
  });
  const count = (key: (r: BidRecord) => string | null) => {
    const m = new Map<string, number>();
    for (const r of records) {
      const k = key(r);
      if (k) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja")).map(([label, n]) => ({ label, count: n }));
  };
  const masterNames = new Set((companiesFile as { companies: { officialName: string; counterpartyNames?: string[] }[] }).companies.flatMap((c) => [c.officialName, ...(c.counterpartyNames ?? [])]).map(normalizeCompanyName));
  const nameMatchCandidates = new Set(records.flatMap((r) => r.bidders.map((b) => normalizeCompanyName(b.name.normalize("NFKC").split(/\s+/)[0]))).filter((n) => masterNames.has(n))).size;
  return {
    description: file.description,
    sourceIndexUrl: file.sourceIndexUrl,
    checkedAt: file.checkedAt,
    total: records.length,
    byYear,
    methods: count((r) => r.method),
    results: count((r) => r.result),
    categories: count((r) => r.procurementCategory),
    departments: count((r) => r.department),
    nameMatchCandidates,
    latest: records.slice(0, 10).map(({ bidders: _b, ...rest }) => rest),
  };
}
