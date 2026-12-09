/**
 * Phase294（TASK-216）：SEO導出モジュールの分割（src/lib/seo.ts＝静的ページ／src/lib/seoDetail.ts＝
 * 動的セグメントを含む詳細ページ）と、トップページの集計値のビルド時算出が崩れていないかを固定するテスト。
 *
 * 【なぜ必要か】
 * - 全ページが読み込む src/lib/seo.ts に詳細ページ用のデータを戻すと、初期ロードJSが再び
 *   約1.2MB増える（Phase294以前の状態）。
 * - 逆に、動的セグメントを持つルート（App.tsx の path に ":" を含むもの）を描画するページが
 *   静的ページ用の getSeoForPath（src/lib/seo.ts）を使うと、プリレンダリング（seoDetail）と
 *   クライアントで結果が食い違い、パンくず・構造化データのハイドレーション不一致や、
 *   ページ遷移後の title／robots が「ページが見つかりません／noindex」に化ける。
 * - トップページ（エントリチャンク）が集計用の大きなJSONを直接importすると、全ページ共通の
 *   初期ロードへ戻る。
 *
 * 使い方: node scripts/test-seo-module-split.mjs
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");

let checks = 0;
const failures = [];
function check(name, ok, detail = "") {
  checks += 1;
  if (!ok) failures.push(`${name}${detail ? `：${detail}` : ""}`);
}

const SEO_CORE_IMPORT = /from\s+"\.\.\/lib\/seo"/;
const SEO_DETAIL_IMPORT = /from\s+"\.\.\/lib\/seoDetail"/;
// Phase303：ページ別データ（SEO情報を含む）をビルド時に算出する動的ルートのページ。
const BUILD_TIME_SEO_PAGES = {
  "src/pages/MemberDetailPage.tsx": { virtualModule: "virtual:member-detail-loaders", module: "src/lib/memberDetailData.ts", seoCall: "getSeoForPath(`/members/${id}`)" },
  // TASK-266・272：企業ごとのデータをビルド時に算出するページ（seoDetail をブラウザへ送らない）。
  "src/pages/CompanyDetailPage.tsx": { virtualModule: "virtual:company-profile-loaders", module: "src/lib/companyProfileData.ts", seoCall: "getSeoForPath(`/companies/${id}`)" },
  // TASK-272：議案詳細は会期ごとのデータをビルド時に算出する（議案データ全体と seoDetail をブラウザへ送らない）。
  "src/pages/BillVoteDetailPage.tsx": { virtualModule: "virtual:bill-detail-loaders", module: "src/lib/billDetailData.ts", seoCall: "getSeoForPath(`/bills/votes/${bill.id}`)" },
};

// --- 1. App.tsx のルート定義から、動的セグメントを持つルートのページファイルを求める ---
const app = read("src/App.tsx");
const lazyFile = new Map();
for (const m of app.matchAll(/const\s+(\w+)\s*=\s*lazy\(\s*\(\)\s*=>\s*import\("\.\/pages\/([^"]+)"\)/g)) {
  lazyFile.set(m[1], `src/pages/${m[2]}.tsx`);
}
for (const m of app.matchAll(/import\s*\{\s*(\w+)\s*\}\s*from\s*"\.\/pages\/([^"]+)"/g)) {
  lazyFile.set(m[1], `src/pages/${m[2]}.tsx`);
}
const routes = [...app.matchAll(/<Route\s+path="([^"]+)"\s+element=\{<(\w+)\s*\/>\}/g)].map((m) => ({ path: m[1], component: m[2] }));
check("App.tsx からルート定義を読み取れる", routes.length > 50, `検出 ${routes.length} 件`);

const dynamicRoutes = routes.filter((r) => r.path.includes(":"));
check("App.tsx に動的セグメントを持つルートがある", dynamicRoutes.length > 10, `検出 ${dynamicRoutes.length} 件`);

for (const r of dynamicRoutes) {
  const file = lazyFile.get(r.component);
  if (!file) {
    check(`${r.path}（${r.component}）のページファイルを特定できる`, false);
    continue;
  }
  const src = read(file);
  const buildTime = BUILD_TIME_SEO_PAGES[file];
  if (buildTime) {
    // Phase303：議員別データをビルド時に算出するページは、SEO情報も同じ議員別データの中で
    // seoDetail の getSeoForPath により導出済みのものを受け取る（ブラウザへ seoDetail を送らない）。
    check(
      `${r.path} を描画する ${file} は、ビルド時に seoDetail の getSeoForPath で導出したSEO情報（${buildTime.module}）を使う`,
      src.includes(`from "${buildTime.virtualModule}"`) &&
        !SEO_DETAIL_IMPORT.test(src) &&
        /from\s+"\.\/seoDetail"/.test(read(buildTime.module)) &&
        read(buildTime.module).includes(buildTime.seoCall),
    );
    continue;
  }
  check(
    `${r.path} を描画する ${file} は詳細ページ用の getSeoForPath（src/lib/seoDetail.ts）を使う`,
    SEO_DETAIL_IMPORT.test(src) && !SEO_CORE_IMPORT.test(src),
  );
}

// --- 2. getSeoForPath を計算するページは、その結果を usePageTitle へ渡す ---
const srcFiles = (() => {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|mts)$/.test(e)) out.push(p);
    }
  };
  walk(join(root, "src"));
  return out;
})();
for (const full of srcFiles) {
  const rel = relative(root, full).replace(/\\/g, "/");
  const src = readFileSync(full, "utf8");
  if (/const seo = getSeoForPath\(/.test(src) && /usePageTitle\(/.test(src)) {
    check(`${rel} は計算済みのSEO情報を usePageTitle(seo) へ渡す`, !/usePageTitle\(\)/.test(src));
  }
}

// --- 3. 全ページ共通の初期ロードに入るモジュールが、詳細ページ用・集計用の大きなデータを読み込まない ---
const HEAVY_DATA = [
  "billVotes.json",
  "billVotesIndex.json",
  "councilSpeechSummaries.json",
  "councilSpeechIndex.json",
  "generalQuestions.json",
  "councilSessions.json",
  "electionResults.json",
  "archiveMemberProfiles.json",
  "formerMembers.json",
  "archiveMayors.json",
  "archiveCouncilDocuments.json",
  "archiveFiscalYears.json",
  "archiveMayorTerms.json",
  "updateHistory.json",
];
const HEAVY_MODULES = ["mayorPressConferences", "seoDetail", "dataCompletenessSummary", "homeSummary"];
for (const rel of ["src/lib/seo.ts", "src/hooks/usePageTitle.ts", "src/pages/HomePage.tsx", "src/App.tsx", "src/main.tsx"]) {
  const src = read(rel);
  const imports = [...src.matchAll(/^import[^;]*?from\s+"([^"]+)"/gms)].map((m) => m[1]);
  const offenders = imports.filter(
    (spec) => HEAVY_DATA.some((d) => spec.endsWith(`/${d}`)) || HEAVY_MODULES.some((mod) => spec.endsWith(`/${mod}`)),
  );
  check(`${rel} が詳細ページ用・集計用の大きなデータを静的importしていない`, offenders.length === 0, offenders.join(", "));
}

// --- 3b. Phase302・303：一般質問一覧・議員詳細は、全件の本文データをビルド時に絞り込んだ値だけを読み込む ---
{
  const PAGE_HEAVY = [
    "councilSpeechSummaries.json",
    "billVotes.json",
    "memberSpeechAnalysis.json",
    "councilSessions.json",
    "formerMembers.json",
    "archiveMemberProfiles.json",
  ];
  const PAGE_HEAVY_MODULES = ["seoDetail", "councilActivityBarometer", "councilActivityProfile", "committees", "elections", "people", "relatedRecords", "memberDetailData", "questionsArchive"];
  for (const rel of [
    "src/pages/GeneralQuestionsPage.tsx",
    "src/pages/MemberDetailPage.tsx",
    "src/components/questions/VerifiedSpeechCard.tsx",
    "src/components/council/CouncilActivityProfileChart.tsx",
  ]) {
    const src = read(rel);
    const imports = [...src.matchAll(/^import\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gms)].map((m) => m[1]);
    const offenders = imports.filter(
      (spec) => PAGE_HEAVY.some((d) => spec.endsWith(`/${d}`)) || PAGE_HEAVY_MODULES.some((mod) => spec.endsWith(`/${mod}`)),
    );
    check(`${rel} が全件の本文データ・算定用モジュールを静的importしていない（ビルド時算出の値を使う）`, offenders.length === 0, offenders.join(", "));
  }
  check("GeneralQuestionsPage.tsx は virtual:questions-archive を読む", /from\s+"virtual:questions-archive"/.test(read("src/pages/GeneralQuestionsPage.tsx")));
  check(
    "vite.config.ts が questionsArchivePlugin・memberDetailPlugin を登録している",
    /plugins:\s*\[[^\]]*questionsArchivePlugin\(\)[^\]]*memberDetailPlugin\(\)/.test(read("vite.config.ts")),
  );
}

// --- 4. プリレンダリングは全URLを詳細ページ用の導出で処理する ---
check(
  "src/entry-server.tsx は seoDetail の getSeoForPath を公開する（プリレンダリングで詳細ページのSEOを導出するため）",
  /export\s*\{\s*getSeoForPath\s*\}\s*from\s*"\.\/lib\/seoDetail"/.test(read("src/entry-server.tsx")),
);

// --- 5. トップページの集計値はビルド時算出の仮想モジュールから読む ---
check("HomePage.tsx は virtual:home-summary から集計値を読む", /from\s+"virtual:home-summary"/.test(read("src/pages/HomePage.tsx")));
check("vite.config.ts が homeSummaryPlugin を登録している", /plugins:\s*\[[^\]]*homeSummaryPlugin\(\)/.test(read("vite.config.ts")));

if (failures.length > 0) {
  console.error(`[test-seo-module-split] ${failures.length} 件の不合格:`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`[test-seo-module-split] ${checks} check(s) passed.`);
