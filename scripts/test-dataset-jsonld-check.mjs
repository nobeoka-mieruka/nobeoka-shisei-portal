/**
 * scripts/lib/dataset-jsonld-check.mjs の境界値テスト（Phase111）。
 * Google の要件（level: google）と当サイト独自の品質基準（level: portal）を分けて確認し、
 * 正しい構造化データを誤って不合格にしないことも確かめる。
 */
import assert from "node:assert/strict";
import { createDatasetChecker, extractJsonLdBlocks } from "./lib/dataset-jsonld-check.mjs";

const SITE = "https://example.test";
let passed = 0;
let seq = 0;

/** 長さ n の、ページごとに異なる説明文（ひらがな1文字＝1文字として数える）。 */
function text(n) {
  seq += 1;
  const head = `データ${seq}：`;
  return head + "あ".repeat(Math.max(0, n - [...head].length));
}
function dataset(over = {}) {
  return { "@context": "https://schema.org", "@type": "Dataset", name: `データ名${++seq}`, url: `${SITE}/x`, description: text(120), ...over };
}
function check(data, { checker = createDatasetChecker({ siteUrl: SITE }), label = `/p${++seq}` } = {}) {
  return checker.checkPage([{ id: "t", data }], label);
}
function levels(problems) {
  return problems.map((p) => p.level);
}
function test(name, fn) {
  fn();
  passed += 1;
  void name;
}

// --- Google の要件：文字数（50〜5,000） ---
test("49文字は不合格", () => assert.deepEqual(levels(check(dataset({ description: text(49) }))), ["google"]));
test("50文字は合格", () => assert.deepEqual(check(dataset({ description: text(50) })), []));
test("51文字は合格", () => assert.deepEqual(check(dataset({ description: text(51) })), []));
test("5,000文字は合格", () => assert.deepEqual(check(dataset({ description: text(5000) })), []));
test("5,001文字は不合格", () => assert.deepEqual(levels(check(dataset({ description: text(5001) }))), ["google"]));
test("サロゲートペア（𠮷）も1文字として数える", () => {
  const d = "𠮷".repeat(50);
  assert.deepEqual(check(dataset({ description: d })), []);
});

// --- Google の要件：必須項目 ---
test("空文字は不合格", () => assert.deepEqual(levels(check(dataset({ description: "" }))), ["google"]));
test("空白だけは不合格", () => assert.deepEqual(levels(check(dataset({ description: "   " }))), ["google"]));
test("description欠損は不合格", () => {
  const d = dataset();
  delete d.description;
  assert.deepEqual(levels(check(d)), ["google"]);
});
test("description が null は不合格", () => assert.deepEqual(levels(check(dataset({ description: null }))), ["google"]));
test("name欠損は不合格", () => {
  const d = dataset();
  delete d.name;
  assert.deepEqual(levels(check(d)), ["google"]);
});

// --- 入れ子・@type の形 ---
test("@graph内のDatasetも検査する", () => {
  const p = check({ "@context": "https://schema.org", "@graph": [{ "@type": "WebPage", name: "x" }, dataset({ description: text(10) })] });
  assert.equal(p.length, 1);
  assert.match(p[0].message, /@graph\[1\]/);
});
test("hasPart内のDatasetも検査する", () => {
  const p = check(dataset({ hasPart: [dataset({ description: text(10) })] }));
  assert.deepEqual(levels(p), ["google"]);
  assert.match(p[0].message, /hasPart\[0\]/);
});
test("配列形式の@typeでもDatasetとして検査する", () => {
  assert.deepEqual(levels(check(dataset({ "@type": ["Dataset", "CreativeWork"], description: text(10) }))), ["google"]);
  assert.deepEqual(check(dataset({ "@type": ["Dataset", "CreativeWork"] })), []);
});
test("Dataset以外の型は対象外（短い説明文でも不合格にしない）", () => {
  assert.deepEqual(check({ "@type": "WebPage", name: "x", description: "短い" }), []);
  assert.deepEqual(check({ "@type": "BreadcrumbList", itemListElement: [] }), []);
});

// --- 不正な JSON-LD ---
test("不正なJSON-LDは invalid として取り出される", () => {
  const html = `<script type="application/ld+json" id="ok">{"@type":"Dataset"}</script><script type="application/ld+json" id="bad">{"@type":</script>`;
  const { entries, invalid } = extractJsonLdBlocks(html);
  assert.equal(entries.length, 1);
  assert.deepEqual(invalid, ["bad"]);
});

// --- 当サイト独自の品質基準（portal） ---
test("HTMLタグは不合格（portal）", () => {
  assert.deepEqual(levels(check(dataset({ description: `<b>延岡市</b>${text(60)}` }))), ["portal"]);
});
test("「<」を含むだけの文章は誤検出しない", () => {
  assert.deepEqual(check(dataset({ description: `収入 < 支出 の年度を含む${text(60)}` })), []);
});
test("前後の空白は不合格（portal）", () => {
  assert.deepEqual(levels(check(dataset({ description: ` ${text(60)}` }))), ["portal"]);
});
test("未展開の値は不合格（portal）", () => {
  assert.deepEqual(levels(check(dataset({ description: `${text(60)}undefined` }))), ["portal"]);
  assert.deepEqual(levels(check(dataset({ description: `${text(60)}\${x}` }))), ["portal"]);
});
test("別ページで同じ説明文は不合格（portal）、同じページの再検査は合格", () => {
  const checker = createDatasetChecker({ siteUrl: SITE });
  const d = text(80);
  assert.deepEqual(check(dataset({ description: d }), { checker, label: "/a" }), []);
  assert.deepEqual(levels(check(dataset({ description: d }), { checker, label: "/b" })), ["portal"]);
});
test("同じページに同じnameのDatasetが2つあると不合格（portal）", () => {
  const p = check({ "@graph": [dataset({ name: "同名" }), dataset({ name: "同名" })] });
  assert.deepEqual(levels(p), ["portal"]);
});
test("urlが当サイト以外・相対URLは不合格（portal）、url省略は合格", () => {
  assert.deepEqual(levels(check(dataset({ url: "https://other.test/x" }))), ["portal"]);
  assert.deepEqual(levels(check(dataset({ url: "/x" }))), ["portal"]);
  const d = dataset();
  delete d.url;
  assert.deepEqual(check(d), []);
});

// --- 正しいデータは合格 ---
test("当サイトの実際の形式（日本語100文字程度）は合格", () => {
  const d = dataset({
    description:
      "延岡市の年度末時点の基金残高を、財源調整用基金、その他の特定目的基金などの区分ごとに、年度別に整理した時系列データです。延岡市の公表資料に基づく数値を掲載しています。",
    creator: { "@type": "Organization", name: "運営者" },
    temporalCoverage: "2020/2025",
  });
  assert.deepEqual(check(d), []);
});

console.log(`[test-dataset-jsonld-check] ${passed} tests passed`);
