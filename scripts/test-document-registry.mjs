/**
 * 公開資料レジストリ（src/lib/documentRegistry.ts）のテスト。
 * 既存のscripts/test-*.mjsと同じ「プレーンなNodeスクリプト＋assert」方式。
 *
 * 1. 実データ（既存の資料データ＋documentPageTexts.json）から組み立てたレジストリが検証を通ること
 * 2. 検証器が不正な値（id重複・不正な日付・URL・ハッシュ・status・政治資金の本文索引）を検出すること
 * 3. 検索でヒットしたページから、原資料PDFの該当ページ（#page=N）へのリンクが作られること
 * 4. 広報のべおかのOCR索引がアダプタ経由で検索でき、OCR由来と区別されること
 * 5. 政治資金：団体・人物id・費目名・年での検索、金額の確認状況、個人情報を索引しないこと
 *
 * 使い方: node --experimental-strip-types scripts/test-document-registry.mjs
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import {
  buildDocumentRegistry,
  buildPdfPageUrl,
  documentSearchUrl,
  isAllowedSourceUrl,
  resolveDocumentCategory,
  searchDocumentRegistry,
  validateDocumentRegistry,
  validatePageTextExtractions,
} from "../src/lib/documentRegistry.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));

const pageTextExtractions = readJson("src/data/documentPageTexts.json");
const politicalFundOrganizations = readJson("src/data/politicalFundOrganizations.json");
const politicalFundReports = readJson("src/data/politicalFundReports.json");
const sources = {
  watchedDocuments: readJson("src/data/councilWatchedDocuments.json"),
  kohoIssues: readJson("src/data/kohoNobeokaIssues.json"),
  kohoOcrEntries: readJson("src/data/kohoOcrSearchIndex.json"),
  politicalFundReports,
  politicalFundOrganizations,
  pageTextExtractions,
};
const registry = buildDocumentRegistry(sources);
const people = [...readJson("src/data/members.json"), ...readJson("src/data/formerMembers.json")].map((m) => ({
  id: m.id,
  name: m.name,
  nameKana: m.nameKana ?? null,
}));

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok ${name}`);
}

// 1. 実データ
test("実データのレジストリに検証エラーが無い", () => {
  const issues = [...validatePageTextExtractions(pageTextExtractions, registry.documents), ...validateDocumentRegistry(registry)];
  assert.deepEqual(issues.filter((i) => i.level === "error"), []);
  assert.ok(registry.documents.length > 0);
  assert.ok(registry.documents.some((d) => d.category === "koho-nobeoka"));
  assert.ok(registry.documents.some((d) => d.category === "political-fund-report"));
  assert.ok(registry.documents.some((d) => d.category === "general-question-notice"));
});

// 2. 検証器
const goodDoc = {
  documentId: "test-doc",
  title: "テスト資料",
  category: "council-resolution",
  fiscalYear: 2025,
  calendarYear: null,
  publishedAt: "2025-09-19",
  sourceUrl: "https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/1.pdf",
  sourcePageUrl: null,
  fetchedAt: "2026-12-07T00:00:00.000Z",
  pageCount: 2,
  contentHash: "a".repeat(64),
  extractionStatus: "text",
  verificationStatus: "unverified",
  indexScope: "page-text",
  sourceAvailability: "available",
  organizationId: null,
  personIds: [],
  derivedFrom: "test",
};
const goodEntry = {
  documentId: "test-doc",
  page: 2,
  kind: "page-text",
  text: "地方財政の充実・強化に関する意見書",
  extractionMethod: "text",
  verificationStatus: "unverified",
};
const errorsOf = (reg) => validateDocumentRegistry(reg).filter((i) => i.level === "error").map((i) => i.message);

test("正しい資料は検証を通る", () => {
  assert.deepEqual(errorsOf({ documents: [goodDoc], entries: [goodEntry] }), []);
});

test("検証器が不正な値を検出する", () => {
  const cases = [
    [{ documents: [goodDoc, goodDoc], entries: [] }, "重複"],
    [{ documents: [{ ...goodDoc, publishedAt: "2025-13-01" }], entries: [] }, "publishedAt"],
    [{ documents: [{ ...goodDoc, fetchedAt: "昨日" }], entries: [] }, "fetchedAt"],
    [{ documents: [{ ...goodDoc, sourceUrl: "http://example.com/a.pdf" }], entries: [] }, "sourceUrl"],
    [{ documents: [{ ...goodDoc, contentHash: "abc" }], entries: [] }, "SHA-256"],
    [{ documents: [{ ...goodDoc, extractionStatus: "done" }], entries: [] }, "extractionStatus"],
    [{ documents: [{ ...goodDoc, verificationStatus: "ok" }], entries: [] }, "verificationStatus"],
    [{ documents: [{ ...goodDoc, category: "other" }], entries: [] }, "category"],
    [{ documents: [{ ...goodDoc, pageCount: 0 }], entries: [] }, "pageCount"],
    [{ documents: [{ ...goodDoc, extractionStatus: "pending" }], entries: [] }, "pending"],
    [{ documents: [goodDoc], entries: [{ ...goodEntry, page: 3 }] }, "ページ数"],
    [{ documents: [goodDoc], entries: [{ ...goodEntry, documentId: "nope" }] }, "目録に存在しません"],
    [{ documents: [goodDoc], entries: [goodEntry, goodEntry] }, "重複"],
    [{ documents: [goodDoc], entries: [{ ...goodEntry, extractionMethod: "ocr" }] }, "一致しません"],
    [{ documents: [{ ...goodDoc, category: "political-fund-report" }], entries: [] }, "個人情報"],
    [
      { documents: [goodDoc], entries: [{ ...goodEntry, kind: "keyword-snippet", extractionMethod: "ocr", amountYen: 100, amountStatus: "confirmed" }] },
      "OCRで読み取った金額",
    ],
  ];
  for (const [reg, needle] of cases) {
    const errors = errorsOf(reg);
    assert.ok(errors.some((m) => m.includes(needle)), `「${needle}」を含むエラーが出ること: ${JSON.stringify(errors)}`);
  }
});

test("公式資料のインターネットアーカイブ保存版URLは認め、公式以外の保存版は認めない", () => {
  const wayback =
    "https://web.archive.org/web/20240713093429/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/026.pdf";
  assert.equal(isAllowedSourceUrl(wayback), true);
  assert.equal(isAllowedSourceUrl("https://web.archive.org/web/20240713093429/https://example.com/a.pdf"), false);
  assert.deepEqual(errorsOf({ documents: [{ ...goodDoc, sourceUrl: wayback }], entries: [] }), []);
});

test("政治資金収支報告書の本文抽出結果は登録できない", () => {
  const pfDoc = registry.documents.find((d) => d.category === "political-fund-report");
  const issues = validatePageTextExtractions(
    [
      {
        documentId: pfDoc.documentId,
        sourceUrl: pfDoc.sourceUrl,
        fetchedAt: "2026-12-07T00:00:00Z",
        contentHash: "b".repeat(64),
        pageCount: 1,
        method: "text",
        tool: "pdfjs-dist",
        verificationStatus: "unverified",
        pages: [{ page: 1, text: "寄附者 氏名 住所" }],
      },
    ],
    registry.documents,
  );
  assert.ok(issues.some((i) => i.level === "error" && i.message.includes("個人情報")));
  // アダプタ側でも本文エントリとして取り込まない。
  const rebuilt = buildDocumentRegistry({
    ...sources,
    pageTextExtractions: [
      { documentId: pfDoc.documentId, sourceUrl: pfDoc.sourceUrl, fetchedAt: "2026-12-07T00:00:00Z", contentHash: "b".repeat(64), pageCount: 1, method: "text", tool: "x", verificationStatus: "unverified", pages: [{ page: 1, text: "寄附者 氏名 住所" }] },
    ],
  });
  assert.ok(!rebuilt.entries.some((e) => e.documentId === pfDoc.documentId && e.kind !== "structured-item"));
});

// 3. ヒット → ページリンク
test("buildPdfPageUrl は #page=N を付け、ページ不明なら付けない", () => {
  assert.equal(buildPdfPageUrl("https://x.example/a.pdf", 3), "https://x.example/a.pdf#page=3");
  assert.equal(buildPdfPageUrl("https://x.example/a.pdf#page=9", 2), "https://x.example/a.pdf#page=2");
  assert.equal(buildPdfPageUrl("https://x.example/a.pdf", null), "https://x.example/a.pdf");
});

test("ページ本文の検索ヒットから原資料の該当ページへリンクし、検索語をハイライトする", () => {
  const synthetic = { documents: [goodDoc], entries: [goodEntry] };
  const [hit] = searchDocumentRegistry(synthetic, "地方財政");
  assert.equal(hit.pageUrl, `${goodDoc.sourceUrl}#page=2`);
  assert.equal(hit.highlight.match, "地方財政");
  // 実データ（抽出済みの意見書）でも同様。
  const real = searchDocumentRegistry(registry, "地方財政の充実");
  const realHit = real.find((h) => h.entry.kind === "page-text");
  assert.ok(realHit, "抽出済みの意見書がヒットすること");
  assert.match(realHit.pageUrl, /\.pdf#page=1$/);
  assert.equal(realHit.highlight.match, "地方財政の充実");
});

test("全角数字・異体字の表記ゆれでもヒットし、ハイライトは元の表記を返す", () => {
  const reg = { documents: [goodDoc], entries: [{ ...goodEntry, text: "令和８年１２月 髙橋委員長の報告" }] };
  const [hit] = searchDocumentRegistry(reg, "高橋");
  assert.equal(hit.highlight.match, "髙橋");
  const [hit2] = searchDocumentRegistry(reg, "8年12月");
  assert.equal(hit2.highlight.match, "８年１２月");
});

// 4. 広報のべおか（アダプタ）
test("広報のべおかのOCR索引をアダプタ経由で検索でき、OCR由来と区別される", () => {
  const hits = searchDocumentRegistry(registry, "実質公債費比率", { category: "koho-nobeoka" });
  assert.ok(hits.length > 0);
  for (const h of hits) {
    assert.equal(h.entry.kind, "keyword-snippet");
    assert.ok(["ocr", "text"].includes(h.entry.extractionMethod));
    assert.match(h.pageUrl, /#page=\d+$/);
  }
  assert.ok(hits.some((h) => h.entry.extractionMethod === "ocr"));
});

// 5. 政治資金
test("政治資金：団体idで絞り込み、検索語なしでも一覧できる", () => {
  const hits = searchDocumentRegistry(registry, "", { organizationId: "pf-org-021" });
  assert.ok(hits.length > 0);
  assert.ok(hits.every((h) => h.document.organizationId === "pf-org-021"));
  assert.ok(hits.some((h) => h.entry.itemLabel === "政治団体からの寄附" && h.entry.amountYen === 60000));
});

test("政治資金：人物名は人物idへ解決して検索する（代表者名と異なる議員名でも見つかる）", () => {
  // pf-org-002 は代表者が別人で、関連議員は m01（稲田 雅之）。団体名は「いなだまさゆき後援会」。
  const hits = searchDocumentRegistry(registry, "稲田雅之", { category: "political-fund-report" }, people);
  assert.ok(hits.some((h) => h.document.organizationId === "pf-org-002" && h.matchedPersonIds.includes("m01")));
  const byId = searchDocumentRegistry(registry, "", { personId: "m01", category: "political-fund-report" });
  assert.ok(byId.length > 0 && byId.every((h) => h.document.personIds.includes("m01")));
});

test("政治資金：費目名・年で横断検索できる", () => {
  const hits = searchDocumentRegistry(registry, "政治団体からの寄附", { category: "political-fund-report", year: 2024 });
  assert.ok(hits.length > 0);
  assert.ok(hits.every((h) => h.document.calendarYear === 2024));
  assert.ok(hits.every((h) => h.highlight?.match === "政治団体からの寄附"));
});

test("政治資金：金額は照合済みの構造化データのみconfirmed、PDF本文・個人情報は索引しない", () => {
  const pfDocIds = new Set(registry.documents.filter((d) => d.category === "political-fund-report").map((d) => d.documentId));
  const pfEntries = registry.entries.filter((e) => pfDocIds.has(e.documentId));
  assert.ok(pfEntries.length > 0);
  assert.ok(pfEntries.every((e) => e.kind === "structured-item" && e.extractionMethod === "structured"));
  for (const e of pfEntries.filter((x) => x.amountStatus === "confirmed")) assert.equal(e.verificationStatus, "verified");
  // 会計責任者名は索引しない（代表者・関連人物は公開済みの役職情報として索引する）。
  const treasurers = politicalFundOrganizations.map((o) => o.treasurerName).filter(Boolean);
  // 会計責任者が代表者・関連人物本人を兼ねる場合は、公開済みの代表者・関連人物として索引に現れるため除外して確認する。
  const representatives = new Set(politicalFundOrganizations.flatMap((o) => [o.representativeName, o.relatedPersonName]));
  for (const t of treasurers) {
    if (representatives.has(t)) continue;
    assert.ok(!pfEntries.some((e) => e.text.includes(t)), `会計責任者名が索引に含まれていないこと: ${t}`);
  }
  assert.ok(!pfEntries.some((e) => /寄附者|住所/.test(e.text)));
  // 掲載ページが未登録のため、ページ指定の無い原資料URLへリンクする。
  const [hit] = searchDocumentRegistry(registry, "本年収入額", { organizationId: "pf-org-021" });
  assert.equal(hit.pageUrl, hit.document.sourceUrl);
});

test("政治資金：内訳の記載ページが登録された報告書は、費目のヒットから原資料の該当ページ（#page=N）へリンクする", () => {
  const reports = readJson("src/data/politicalFundReports.json");
  const r = reports.find((x) => x.id === "pfr-pf-org-006-r7");
  const page = r.breakdownSourcePages?.expenditure?.[0];
  assert.ok(Number.isInteger(page), "前提：pf-org-006 令和7年分に支出の内訳ページが登録されている");
  const hits = searchDocumentRegistry(registry, "組織活動費", { organizationId: "pf-org-006", year: 2025 });
  const hit = hits.find((h) => h.entry.itemLabel === "組織活動費");
  assert.ok(hit, "組織活動費のヒットがある");
  assert.equal(hit.entry.page, page);
  assert.ok(hit.pageUrl.endsWith(`#page=${page}`), `該当ページへのリンク: ${hit.pageUrl}`);
  // 総額（前年繰越等）は記載ページを登録していないため、ページ指定なしのまま（推測しない）
  const [total] = searchDocumentRegistry(registry, "本年支出額", { organizationId: "pf-org-006", year: 2025 });
  assert.equal(total.entry.page, null);
});

test("検索語の表記ゆれ：半角カタカナ・異体字（瀨／瀬）は同じ結果になる", () => {
  const ids = (q) => searchDocumentRegistry(registry, q, {}).map((h) => `${h.document.documentId}#${h.entry.page}#${h.entry.kind}#${h.entry.text.length}`).sort().join("|");
  assert.equal(ids("ﾃﾞｼﾞﾀﾙ"), ids("デジタル"));
  assert.equal(ids("早瀬"), ids("早瀨"));
});

test("空白区切りの複数語は、同じページにすべて含まれるものだけを返す（AND検索）", () => {
  const pick = (q) => new Set(searchDocumentRegistry(registry, q, {}).filter((h) => h.entry.kind === "page-text").map((h) => `${h.document.documentId}#${h.entry.page}#${h.entry.kind}#${h.entry.text.length}`));
  const a = pick("防災"), b = pick("避難"), ab = pick("防災 避難"), abFull = pick("防災　避難");
  for (const k of ab) assert.ok(a.has(k) && b.has(k), `両方の語を含むページだけ: ${k}`);
  assert.deepEqual([...ab].sort(), [...abFull].sort(), "全角空白でも同じ");
  assert.equal(searchDocumentRegistry(registry, "存在しない語ゼロ件 防災", {}).length, 0, "どれか1語でも無ければ0件");
});

test("PDFの表で字間に空白が入った本文（「1 2 月」等）も、空白なしの検索語で見つかり、ハイライトは元の表記を返す", () => {
  const reg = { documents: [goodDoc], entries: [{ ...goodEntry, text: "令和 8 年 1 2 月（会期 2 2 日間）" }] };
  const [hit] = searchDocumentRegistry(reg, "12月");
  assert.equal(hit.highlight.match, "1 2 月");
  const [hit2] = searchDocumentRegistry(reg, "会期22日間");
  assert.equal(hit2.highlight.match, "会期 2 2 日間");
});

test("documentSearchUrl・resolveDocumentCategory（政治資金ページからのリンク用）", () => {
  assert.equal(
    documentSearchUrl({ category: "political-fund", org: "pf-org-021" }),
    "/documents/search?category=political-fund&org=pf-org-021",
  );
  assert.equal(resolveDocumentCategory("political-fund"), "political-fund-report");
  assert.equal(resolveDocumentCategory("koho-nobeoka"), "koho-nobeoka");
  assert.equal(resolveDocumentCategory("unknown"), undefined);
});

console.log(`test-document-registry: ${passed} passed`);
