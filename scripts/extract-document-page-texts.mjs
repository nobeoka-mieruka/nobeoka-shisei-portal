/**
 * 公開資料レジストリ（src/lib/documentRegistry.ts）に登録済みの資料について、原資料PDFを取得し、
 * PDF内蔵テキストレイヤーをページ単位で抽出して src/data/documentPageTexts.json へ書き込む。
 *
 * ・対象は引数で指定したdocumentIdのみ（一括取得はしない。少数ずつ手動で実行する）
 * ・同一ホストへのリクエストは2秒以上あける。429のときは60秒待って1回だけ再試行する
 * ・抽出はpdfjs-dist（文字認識ではない）。method は "text"、verificationStatus は "unverified"
 * ・政治資金収支報告書は寄附者の個人情報を含むため、本文の抽出を拒否する
 * ・テキストが取れないページ（画像PDF）は登録しない。全ページ空なら書き込まずに終了する
 * ・文字間の空白（「通 告 書」のような字間あけ）は、日本語の文字どうしの間に限り除去する
 *
 * 使い方:
 *   node --experimental-strip-types scripts/extract-document-page-texts.mjs <documentId> [<documentId> ...]
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDocumentRegistry } from "../src/lib/documentRegistry.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));
const OUT_FILE = "src/data/documentPageTexts.json";
const USER_AGENT = "document-registry-extractor/1.0";

const ids = process.argv.slice(2);
if (ids.length === 0) {
  console.error("使い方: node --experimental-strip-types scripts/extract-document-page-texts.mjs <documentId> ...");
  process.exit(1);
}

const existing = readJson(OUT_FILE);
const registry = buildDocumentRegistry({
  watchedDocuments: readJson("src/data/councilWatchedDocuments.json"),
  kohoIssues: readJson("src/data/kohoNobeokaIssues.json"),
  kohoOcrEntries: readJson("src/data/kohoOcrSearchIndex.json"),
  politicalFundReports: readJson("src/data/politicalFundReports.json"),
  politicalFundOrganizations: readJson("src/data/politicalFundOrganizations.json"),
  pageTextExtractions: [],
});
const docById = new Map(registry.documents.map((d) => [d.documentId, d]));

const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lastRequestAt = new Map();

async function politeFetch(url) {
  const host = new URL(url).hostname;
  const wait = (lastRequestAt.get(host) ?? 0) + 2000 - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt.set(host, Date.now());
  let res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (res.status === 429) {
    console.log(`429 ${url} → 60秒待って再試行`);
    await sleep(60_000);
    lastRequestAt.set(host, Date.now());
    res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  }
  return res;
}

/** 日本語の文字どうしの間の空白を除き、それ以外の連続空白を1つにする。 */
function tidyText(text) {
  const cjk = "\\u3000-\\u30ff\\u3400-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef";
  return text
    .replace(/\s+/g, " ")
    .replace(new RegExp(`([${cjk}]) (?=[${cjk}])`, "g"), "$1")
    .trim();
}

const results = new Map(existing.map((x) => [x.documentId, x]));
for (const id of ids) {
  const doc = docById.get(id);
  if (!doc) {
    console.error(`SKIP ${id}: レジストリに存在しません`);
    continue;
  }
  if (doc.category === "political-fund-report") {
    console.error(`SKIP ${id}: 政治資金収支報告書は個人情報保護のため本文を抽出しません`);
    continue;
  }
  const res = await politeFetch(doc.sourceUrl);
  // 取得日時は待機後、応答を受け取った時点で記録する。
  const fetchedAt = new Date().toISOString();
  console.log(`FETCH ${fetchedAt} ${res.status} ${doc.sourceUrl}`);
  if (!res.ok) continue;
  const bytes = new Uint8Array(await res.arrayBuffer());
  const contentHash = createHash("sha256").update(bytes).digest("hex");
  if (doc.contentHash && doc.contentHash !== contentHash) {
    console.log(`  NOTE: 既存の記録（${doc.contentHash.slice(0, 12)}…）とハッシュが異なります（差し替えの可能性）`);
  }
  const pdf = await pdfjsLib.getDocument({ data: bytes, disableFontFace: true }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const text = tidyText(content.items.map((it) => it.str ?? "").join(" "));
    if (text) pages.push({ page: i, text });
  }
  console.log(`  pages=${pdf.numPages} textPages=${pages.length} sha256=${contentHash}`);
  if (pages.length === 0) {
    console.log("  テキストレイヤーが無いため登録しません（OCRが必要）");
    continue;
  }
  results.set(id, {
    documentId: id,
    sourceUrl: doc.sourceUrl,
    fetchedAt,
    contentHash,
    pageCount: pdf.numPages,
    method: "text",
    tool: "pdfjs-dist",
    verificationStatus: "unverified",
    pages,
  });
}

const out = [...results.values()].sort((a, b) => a.documentId.localeCompare(b.documentId));
writeFileSync(join(ROOT, OUT_FILE), `${JSON.stringify(out, null, 2)}\n`, "utf8");
console.log(`書き込み: ${OUT_FILE}（${out.length}資料）`);
