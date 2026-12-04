#!/usr/bin/env node
/**
 * TASK-227：予算データが参照する延岡市公式サイトのURLが現在も閲覧できるかを確認し、
 * 結果を reports/ へ書き出す（本番データは読み取りのみ。書き換えない）。
 *
 * 対象：
 *   - budgetRevisions.json の各段階の listingPageUrl（年度の予算ページ）と sources[].url（概要書・予算書PDF）
 *   - 企業会計の予算ページ（soshiki/55/48610.html。年度の予算ページの「掲載はこちら」のリンク先）
 *   - financeDashboard.json の sources[].url のうち延岡市公式サイトのPDF
 *   - 上記の予算ページに掲載されているPDFのうち、まだ登録していないもの（ページ上のリンクだけを使い、URLは推測しない）
 * 各URLが、どの予算ページに掲載されているか（listedOn）も記録する。
 *
 * 取得は scripts/lib/city-site-fetch.mjs（許可ドメイン制限・直列・固定間隔・429/403/5xx処理）を使う。
 *
 * 結果の扱い：
 *   - 404 等で閲覧できなくても、本番データ（URL・数値）は書き換えない・削除しない。
 *     表示側の状態は、人が確認してから budgetRevisions.json の listingPageStatus / sources[].lastCheckedAt に反映する。
 *
 * 使い方: node scripts/check-budget-source-availability.mjs [--out reports/xxx.json]
 * 終了コード: 常に0（閲覧不可は報告の内容であり、処理の失敗ではない）
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchCitySite, fetchCitySiteBuffer, isAllowedUrl } from "./lib/city-site-fetch.mjs";
import { KNOWN_ENTERPRISE_LISTING_URL, extractLinks, httpStatusFromFetchError, resolveUrl } from "./auto-update/finance/budget-listing-check.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outArg = process.argv.indexOf("--out");
const checkedAtIso = new Date().toISOString();
const checkedDate = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10); // 日本時間の日付
const outPath = join(root, outArg > 0 ? process.argv[outArg + 1] : `reports/budget-source-availability-${checkedDate}.json`);

const readJson = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));
const revisions = readJson("src/data/budgetRevisions.json");
const dashboard = readJson("src/data/financeDashboard.json");

/** URL → 役割・参照元。 */
const targets = new Map();
function addTarget(url, role, ref) {
  const t = targets.get(url) ?? { url, roles: [], referencedBy: [], listedOn: [] };
  if (!t.roles.includes(role)) t.roles.push(role);
  if (ref && !t.referencedBy.includes(ref)) t.referencedBy.push(ref);
  targets.set(url, t);
}
for (const r of revisions) {
  addTarget(r.listingPageUrl, "listingPage", `budgetRevisions.json#${r.id}`);
  for (const s of r.sources) addTarget(s.url, "registeredBudgetPdf", `budgetRevisions.json#${r.id}`);
}
addTarget(KNOWN_ENTERPRISE_LISTING_URL, "enterpriseListingPage", null);
for (const s of dashboard.sources ?? []) {
  if (s.url && /\.pdf$/i.test(s.url) && isAllowedUrl(s.url)) addTarget(s.url, "financeDashboardSourcePdf", `financeDashboard.json#${s.section ?? ""}`);
}

const results = new Map();
async function probe(url) {
  let httpStatus = null;
  let contentType = null;
  let error = null;
  try {
    const res = await fetchCitySite(url);
    httpStatus = res.status;
    contentType = res.headers.get("content-type");
    await res.body?.cancel();
  } catch (e) {
    error = e.message;
    httpStatus = httpStatusFromFetchError(e.message);
  }
  return { httpStatus, contentType, available: httpStatus === 200, error, checkedAt: checkedAtIso };
}

// 1) 予算ページ：本文を読み、掲載されているPDFリンク（リンク文言つき）を集める。
const listingPages = [...targets.values()].filter((t) => t.roles.some((r) => r === "listingPage" || r === "enterpriseListingPage"));
for (const page of listingPages) {
  try {
    const html = (await fetchCitySiteBuffer(page.url)).toString("utf8");
    results.set(page.url, { httpStatus: 200, contentType: "text/html", available: true, error: null, checkedAt: checkedAtIso });
    for (const l of extractLinks(html)) {
      const url = resolveUrl(l.href, page.url);
      if (!/\.pdf$/i.test(url) || !isAllowedUrl(url)) continue;
      if (!targets.has(url)) addTarget(url, "listedPdfNotRegistered", null);
      const t = targets.get(url);
      if (!t.listedOn.some((x) => x.page === page.url)) t.listedOn.push({ page: page.url, linkText: l.text });
    }
  } catch (e) {
    results.set(page.url, { httpStatus: httpStatusFromFetchError(e.message), contentType: null, available: false, error: e.message, checkedAt: checkedAtIso });
  }
}

// 2) PDF：ステータスだけを確認する（本文は破棄）。
for (const t of targets.values()) {
  if (results.has(t.url)) continue;
  results.set(t.url, await probe(t.url));
}

const rows = [...targets.values()].map((t) => ({ ...t, ...results.get(t.url) }));
for (const r of rows) {
  console.log(`[${r.available ? "OK " : "NG "}] ${r.httpStatus ?? "-"} ${r.roles.join("+")} ${r.url}${r.listedOn.length || !/\.pdf$/i.test(r.url) ? "" : "（予算ページに掲載なし）"}${r.error ? `（${r.error}）` : ""}`);
}

const report = {
  generatedAt: checkedAtIso,
  checkedDate,
  note:
    "予算データが参照する延岡市公式サイトのURLの閲覧可否（GET、PDFの本文は破棄）。listedOn は、その時点で年度の予算ページ・企業会計の予算ページに掲載されていたか。" +
    "閲覧できないURL・掲載されていないURLがあっても本番データは変更しない（出典の記録として元のURLを保持する）。",
  summary: {
    total: rows.length,
    available: rows.filter((r) => r.available).length,
    unavailable: rows.filter((r) => !r.available).length,
    registeredButNotListed: rows.filter((r) => r.roles.some((x) => x !== "listedPdfNotRegistered" && /Pdf$/.test(x)) && r.listedOn.length === 0).map((r) => r.url),
    listedButNotRegistered: rows.filter((r) => r.roles.length === 1 && r.roles[0] === "listedPdfNotRegistered").map((r) => ({ url: r.url, listedOn: r.listedOn })),
  },
  results: rows,
};
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(`閲覧可能 ${report.summary.available}／${report.summary.total}件。書き出し: ${outPath}`);
