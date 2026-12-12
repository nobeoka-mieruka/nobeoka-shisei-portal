#!/usr/bin/env node
/**
 * 延岡市監査委員の公表資料（定期監査報告書・措置状況・財政援助団体等監査報告書・健全化判断比率等審査意見書・決算審査意見書）
 * の読み取り結果から src/data/auditReports.json を作る。
 *
 *   node scripts/build-audit-reports.mjs <作業フォルダ>   … manifest.json・read-a.json・read-b.json を含むフォルダ
 *
 * - PDFの文字（pdftotext）を2つのAIが互いの結果を見ずに構造化し、機械的に照合した。部局・課・結果・指摘の見出しが
 *   一致したものを収録する。件数（count）が2つの読み取りで異なる指摘は null にする（推測しない）。
 * - 指摘事項は監査委員が事務処理の改善を求めたもので、違法行為や不正の認定ではない（画面に明記する）。
 * - 指摘の本文は転載しない（見出し・件数・措置日だけ。本文は公式PDFで確認する）。
 * - 決算審査意見書（容量が大きく未構造化）と画像のみのPDFは、書誌情報とリンクだけを収録する。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) { console.error("作業フォルダを指定してください"); process.exit(2); }
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const A = JSON.parse(readFileSync(join(dir, "read-a.json"), "utf8"));
const B = JSON.parse(readFileSync(join(dir, "read-b.json"), "utf8"));
const n = (s) => (s ?? "").normalize("NFKC").replace(/[\s　・、]/g, "");
const tkey = (t) => `${n(t.department)}|${n(t.unit)}`;
const aByPdf = new Map(A.map((o) => [String(o.pdf), o]));
const PAGE_URL = { 31306: "https://www.city.nobeoka.miyazaki.jp/soshiki/78/31306.html", 1208: "https://www.city.nobeoka.miyazaki.jp/soshiki/78/1208.html", 1209: "https://www.city.nobeoka.miyazaki.jp/soshiki/78/1209.html", 1210: "https://www.city.nobeoka.miyazaki.jp/soshiki/78/1210.html" };
const pdfUrl = (pdf) => `https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/${pdf}.pdf`;
const eraFy = (label) => {
  const m = n(label).match(/令和(元|\d+)年度/) ?? n(label).match(/令和(元|\d+)年/);
  return m ? 2018 + (m[1] === "元" ? 1 : Number(m[1])) : null;
};
// 「令和7年9～10月実施分」→ 報告書と措置状況を対応づけるキー
const periodKey = (label) => n(label).replace(/定期監査報告書|監査結果に対する措置状況|[（）()]/g, "").replace(/[～〜~]/g, "～").replace(/月～/g, "～").replace(/月実施分/g, "実施分");

let mismatchTargets = 0, nulledCounts = 0;
const docs = [];
for (const m of manifest) {
  const b = B.find((o) => String(o.pdf) === m.pdf);
  const base = { id: `audit-${m.pdf}`, title: m.label, pdfUrl: pdfUrl(m.pdf), listPageUrl: PAGE_URL[m.page] };
  if (!b) {
    // 決算審査意見書（1210）と画像のみのPDF
    docs.push({ ...base, kind: m.page === "1210" ? "決算審査意見書" : "措置状況", fiscalYear: eraFy(m.label), structured: false, note: m.page === "1210" ? "書誌情報のみ（内容は公式PDFで確認してください）" : "画像のみのPDFのため文字を読み取れず、内容は収録していません" });
    continue;
  }
  const a = aByPdf.get(m.pdf);
  const aTargets = new Map((a?.targets ?? []).map((t) => [tkey(t), t]));
  const targets = [];
  for (const t of b.targets ?? []) {
    const ta = aTargets.get(tkey(t)) ?? [...aTargets.values()].find((x) => n(x.department) === n(t.department) && (x.unit == null || t.unit == null));
    if (!ta || ta.result !== t.result) { mismatchTargets++; continue; }
    const findings = (t.findings ?? []).map((f, i) => {
      const fa = ta.findings?.[i];
      const count = fa && fa.count === f.count ? f.count ?? null : null;
      if (f.count != null && count === null) nulledCounts++;
      return { heading: f.heading ?? null, count, measureDate: fa && (fa.measureDate ?? null) === (f.measureDate ?? null) ? f.measureDate ?? null : null };
    });
    targets.push({
      department: t.department,
      unit: t.unit ?? null,
      ...(t.category ? { category: t.category } : {}),
      ...(t.supervisingDivision ? { supervisingDivision: t.supervisingDivision } : {}),
      result: t.result ?? null,
      findings,
    });
  }
  docs.push({
    ...base,
    kind: b.kind,
    fiscalYear: eraFy(m.label),
    structured: true,
    documentNumber: b.documentNumber ?? null,
    issuedDate: b.issuedDate ?? null,
    auditPeriod: b.auditPeriod ?? null,
    auditors: b.auditors ?? [],
    ...(b.ratios?.length ? { ratios: b.ratios } : {}),
    targets,
  });
}
// 定期監査報告書 ↔ 措置状況
for (const d of docs.filter((x) => x.kind === "定期監査報告書")) {
  const k = periodKey(d.title);
  const mz = docs.find((x) => x.kind === "措置状況" && periodKey(x.title) === k);
  if (mz) { d.measuresDocumentId = mz.id; mz.reportDocumentId = d.id; }
}
// 財政援助団体等監査報告書 ↔ 直後に掲載された措置状況（掲載ページ 1208 の並び順）
const m1208 = manifest.filter((m) => m.page === "1208");
m1208.forEach((m, i) => {
  if (!/財政援助団体等監査報告書/.test(m.label)) return;
  const next = m1208[i + 1];
  if (next && /措置/.test(next.label)) {
    const d = docs.find((x) => x.id === `audit-${m.pdf}`), mz = docs.find((x) => x.id === `audit-${next.pdf}`);
    d.measuresDocumentId = mz.id; mz.reportDocumentId = d.id; mz.kind = "措置状況"; mz.title = `${m.label}に対する措置の状況`;
  }
});
docs.sort((x, y) => (y.fiscalYear ?? 0) - (x.fiscalYear ?? 0) || (y.issuedDate ?? "").localeCompare(x.issuedDate ?? "") || x.id.localeCompare(y.id));
const data = {
  schemaVersion: 1,
  description: "延岡市監査委員が公表した監査報告書等。部局・課ごとの監査結果と指摘事項の見出し・件数・措置日を、公式PDFの記載どおりに整理したもの（指摘の本文は公式PDFで確認）。2つのAIによる独立した読み取りを機械的に照合して一致したものだけを収録（人による確認ではない）。",
  sourceIndexUrl: "https://www.city.nobeoka.miyazaki.jp/soshiki/78/1213.html",
  checkedAt: new Date().toISOString().slice(0, 10),
  documents: docs,
};
writeFileSync("src/data/auditReports.json", JSON.stringify(data, null, 1) + "\n");
const structured = docs.filter((d) => d.structured);
console.log(`資料 ${docs.length}件（構造化 ${structured.length}件）／対象 ${structured.reduce((s, d) => s + d.targets.length, 0)}件／指摘 ${structured.reduce((s, d) => s + d.targets.reduce((u, t) => u + t.findings.length, 0), 0)}件／不一致で除外した対象 ${mismatchTargets}件／件数をnullにした指摘 ${nulledCounts}件`);
