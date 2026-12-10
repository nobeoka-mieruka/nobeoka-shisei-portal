#!/usr/bin/env node
/**
 * 延岡市「入札結果」（契約管理課、建設工事等）の読み取り結果から src/data/bidResults.json を作る。
 *
 *   node scripts/build-bid-results.mjs <読み取り結果JSON> [<読み取り結果JSON> ...]   … 建設工事等・物品・役務（清掃等）
 *
 * 読み取り結果は .claude/bids-（取得日）/parse.mjs（PDFの文字の座標でラベルと値を対応づける）の出力。PDF本体はリポジトリに含めない。
 * - 値は公式PDFに書かれたものだけ。書かれていない項目は null（推測しない）。
 * - 機械的な検算（落札金額＝入札金額×1.1、予定価格＝入札書比較価格×1.1、一覧の「落札」の行と落札者・入札金額の一致）に
 *   合わないものは収録しない（件数を報告する）。
 * - 落札率は当サイトで計算した値（入札金額÷入札書比較価格。どちらも税抜）。
 * - 落札金額は入札時の金額で、実際の契約金額（変更契約を含む）とは異なる場合がある。
 */
import { readFileSync, writeFileSync } from "node:fs";

const srcs = process.argv.slice(2);
if (srcs.length === 0) { console.error("読み取り結果JSONを指定してください"); process.exit(2); }
const records = [], problems = [];
for (const src of srcs) { const d = JSON.parse(readFileSync(src, "utf8")); records.push(...d.records); problems.push(...d.problems); }
// 物品は単価契約が多く（入札金額が1単位あたりの価格）、入札者一覧の様式（初度・再度入札）も異なるため、別の読み取り方法ができるまで収録しない
const EXCLUDED_CATEGORIES = new Set(["物品"]);
let excludedCategory = 0;

// 年度は掲載ページ（年度別の索引）で決める：令和8年度の月別ページ
// 建設工事等・物品・役務（清掃等）の令和8年度の月別ページ（それ以外は令和7年度の月別ページ）
const R8_PAGES = new Set(["48796", "49454", "50125", "50740", "51399", "51829", "52367", "52972", "53457", "49108", "49531", "50073", "50842", "51430", "51882", "52360", "52953", "53399", "49109", "49398", "50074", "50766", "51361", "51795", "52518", "52954", "53398"]);
const pageOf = (u) => u.match(/\/soshiki\/12\/(\d+)\.html$/)?.[1] ?? "";
const pdfOf = (u) => u.match(/attachment\/(\d+)\.pdf$/)?.[1] ?? "";
const nf = (s) => (s ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();

const out = [];
let rejected = 0;
const seen = new Set();
for (const r of records) {
  if (!r.category || EXCLUDED_CATEGORIES.has(r.category)) { excludedCategory++; continue; }
  if (r.checks.length) { rejected++; continue; }
  const fiscalYear = R8_PAGES.has(pageOf(r.sourceListPage)) ? 2026 : 2025;
  const id = `bid-${fiscalYear}-${pdfOf(r.sourcePdf)}-${r.sourcePage}`;
  if (seen.has(id)) throw new Error(`id重複 ${id}`);
  seen.add(id);
  const rate = r.bidAmountExclTax !== null && r.comparisonPrice ? Math.round((r.bidAmountExclTax / r.comparisonPrice) * 1000) / 10 : null;
  out.push({
    id,
    fiscalYear,
    procurementCategory: nf(r.category),
    department: nf(r.department) || null,
    caseNumber: nf(r.caseNumber) || null,
    businessType: nf(r.businessType) || null,
    title: nf(r.title),
    method: nf(r.method),
    result: nf(r.result),
    bidAmountExclTax: r.bidAmountExclTax,
    awardAmountInclTax: r.awardAmountInclTax,
    comparisonPrice: r.comparisonPrice,
    minimumPrice: r.minimumPrice,
    plannedPrice: r.plannedPrice,
    awardRatePercent: r.result === "落札" ? rate : null,
    winner: r.result === "落札" ? nf(r.winner) : null,
    bidDate: r.bidDate,
    bidSubmissionDeadline: r.bidSubmissionDeadline ?? null,
    openDate: r.openDate,
    bidderCount: r.bidders.length,
    bidders: r.bidders.map((b) => ({ name: nf(b.name), amountExclTax: b.amountExclTax, note: b.note ? nf(b.note) : null })),
    source: { pdfUrl: r.sourcePdf, pages: r.sourcePages ?? [r.sourcePage], listPageUrl: r.sourceListPage, label: nf(r.sourceLabel).replace(/\s*\[PDFファイル／[^\]]*\]$/, "") },
  });
}
out.sort((a, b) => (b.openDate ?? "").localeCompare(a.openDate ?? "") || a.id.localeCompare(b.id));
const data = {
  schemaVersion: 1,
  description:
    "延岡市（総合政策部 契約管理課）が公表した入札結果表（建設工事・測量・建設コンサルタント等、清掃等業務）から、公式PDFに書かれた値だけを構造化したもの。落札率は当サイトで計算（入札金額÷入札書比較価格、いずれも税抜）。落札金額は入札時の金額で、実際の契約金額とは異なる場合がある。",
  sourceIndexUrl: "https://www.city.nobeoka.miyazaki.jp/soshiki/12/1636.html",
  fiscalYears: [2026, 2025],
  checkedAt: new Date().toISOString().slice(0, 10),
  records: out,
};
writeFileSync("src/data/bidResults.json", JSON.stringify(data, null, 1) + "\n");
console.log(`収録 ${out.length}件 / 検算で除外 ${rejected}件 / 物品・区分なしで除外 ${excludedCategory}件 / 読み取れないページ ${problems.length}件`);
