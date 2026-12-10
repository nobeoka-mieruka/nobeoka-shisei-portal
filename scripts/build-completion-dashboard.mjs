#!/usr/bin/env node
/**
 * 6大重点項目の進捗・総合評価（docs/master-roadmap-2027-04.md「総合評価100点の採点基準」）を、
 * 実測データとリポジトリの状態だけから集計して reports/completion-dashboard.json に書く。
 *
 *   node scripts/build-completion-dashboard.mjs
 *
 * - 測定結果のファイルがない基準は「未測定」として0点にする（未検査の項目に点を与えない）。
 * - 自己申告の値は使わない。各基準に、判定に使ったファイル（evidence）を記録する。
 */
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const latest = (dir, re) => (existsSync(dir) ? readdirSync(dir).filter((f) => re.test(f)).sort().at(-1) : undefined);
const C = (id, label, points, state) => ({ id, label, points, ...state });
// state: { status: "met" | "partial" | "unmet" | "unmeasured", ratio (0..1), value, target, evidence }
const met = (value, evidence, target) => ({ status: "met", ratio: 1, value, target, evidence });
const unmet = (value, evidence, target, ratio = 0) => ({ status: ratio > 0 ? "partial" : "unmet", ratio, value, target, evidence });
const unmeasured = (target, note) => ({ status: "unmeasured", ratio: 0, value: null, target, evidence: null, note });
// 2026-12-10 採点基準の監査：目標値に届かない実測値への按分（例：98%目標で92%なら94%の点）は、完了条件の達成数と点数が
// 大きく乖離するため廃止。目標未達は0点。部分点は「対象のうち達成した件数の割合」で数える基準（ページ数など）だけに残す。
const atLeast = (value, target, evidence, prorate = false) =>
  value === null || value === undefined ? unmeasured(`${target}以上`) : value >= target ? met(value, evidence, `${target}以上`) : unmet(value, evidence, `${target}以上`, prorate ? Math.max(0, Math.min(1, value / target)) : 0);

// ---- W1 UI・UX ----
const uiStaticFile = latest("reports/ui-audit", /^static-.*\.json$/);
const uiTplFile = latest("reports/ui-audit", /^templates-after.*\.json$/) ?? latest("reports/ui-audit", /^templates-.*\.json$/);
const uiStatic = uiStaticFile ? read(`reports/ui-audit/${uiStaticFile}`).summary : null;
const uiTpl = uiTplFile ? read(`reports/ui-audit/${uiTplFile}`).summary : null;
const W1 = [
  C("w1-static", "全公開URLの静的監査で title・h1・main・lang・alt の欠落0件", 4, uiStatic ? (uiStatic.problemPages === 0 ? met(0, uiStaticFile, "0件") : unmet(uiStatic.problemPages, uiStaticFile, "0件", Math.max(0, 1 - uiStatic.problemPages / Math.max(1, uiStatic.pages)))) : unmeasured("0件")),
  C("w1-templates", "全テンプレートの実ブラウザ検査（8画面幅）", 3, uiTpl ? (uiTpl.errors === 0 ? met(`${uiTpl.templates}テンプレート×${uiTpl.pageLoads / uiTpl.templates}幅`, uiTplFile, "全テンプレート") : unmet(`読み込み失敗${uiTpl.errors}件`, uiTplFile, "全テンプレート", 0.5)) : unmeasured("全テンプレート")),
  C("w1-overflow", "意図しない横スクロール0件", 4, uiTpl ? (uiTpl.overflowPages.length === 0 ? met(0, uiTplFile, "0件") : unmet(uiTpl.overflowPages.length, uiTplFile, "0件")) : unmeasured("0件")),
  C("w1-targets", "44px未満の操作要素（文中リンクを除く）がテンプレート平均5個以下", 3, uiTpl ? (uiTpl.avgSmallTargets <= 5 ? met(uiTpl.avgSmallTargets, uiTplFile, "5以下") : unmet(uiTpl.avgSmallTargets, uiTplFile, "5以下")) : unmeasured("5以下")),
  C("w1-design-system", "デザイントークン・共通部品の統一", 3, existsSync("docs/design-system.md") ? unmet("仕様書あり（全ページへの適用は未確認）", "docs/design-system.md", "全ページに適用", 0.3) : unmeasured("全ページに適用")),
  C("w1-compare", "改善前後の比較資料", 3, latest("reports/ui-audit", /^templates-before.*\.json$/) && latest("reports/ui-audit", /^templates-after.*\.json$/) ? met("改善前後の検査結果あり", "reports/ui-audit", "前後の比較") : unmeasured("前後の比較")),
];

// ---- W2 AI総合検索 ----
const hoFile = latest("reports/ai-answer-eval", /^search-only-holdout2-.*\.json$/);
const ho = hoFile ? read(`reports/ai-answer-eval/${hoFile}`).summary : null;
const ansFile = existsSync("reports/ai-answer-eval/summary.json") ? "reports/ai-answer-eval/summary.json" : null;
const ans = ansFile ? read(ansFile) : null;
const reviewFile = latest("reports/ai-answer-eval", /^ai-review-.*\.json$/);
const review = reviewFile ? read(`reports/ai-answer-eval/${reviewFile}`) : null;
const W2 = [
  C("w2-found", "独立評価：正解資料の検索 98%以上", 3, atLeast(ho?.foundRate ?? null, 98, hoFile)),
  C("w2-top8", "独立評価：上位8件 95%以上", 4, atLeast(ho?.top8Rate ?? null, 95, hoFile)),
  C("w2-top1", "独立評価：1位 85%以上", 3, atLeast(ho?.top1Rate ?? null, 85, hoFile)),
  C("w2-citation", "出典一致 100%", 2, ans ? (ans.citationMatchRate === 100 ? met(100, ansFile, "100%") : unmet(ans.citationMatchRate, ansFile, "100%")) : unmeasured("100%")),
  C("w2-number", "数値一致 100%", 2, ans ? (ans.numberMatchRate === 100 ? met(100, ansFile, "100%") : unmet(ans.numberMatchRate, ansFile, "100%")) : unmeasured("100%")),
  C("w2-accuracy", "回答正確率 98%以上（複数AIの独立判定。人による確認ではない）", 4, review ? atLeast(Math.round((review.correct / review.reviewed) * 1000) / 10, 98, reviewFile) : unmeasured("98%以上")),
  C("w2-serious", "重大な誤回答0件", 2, review ? (review.seriousErrors === 0 ? met(0, reviewFile, "0件") : unmet(review.seriousErrors, reviewFile, "0件")) : unmeasured("0件")),
];
const answerEvaluated = ans?.questions ?? 0;

// ---- W3 データ収録 ----
const cov = read("src/data/searchCoverage.json");
const idx = read("src/data/searchIndex.json");
const withSource = idx.filter((e) => (e.sourceRefs ?? []).length > 0 || /^\/(updates|search|about)/.test(e.url)).length;
const pkg = readFileSync("package.json", "utf8");
const ci = readFileSync(".github/workflows/pr-checks.yml", "utf8");
const W3 = [
  C("w3-coverage", "検索対応 27/27分類", 5, cov.totals.searchableSources >= cov.totals.sources ? met(`${cov.totals.searchableSources}/${cov.totals.sources}`, "src/data/searchCoverage.json", "全分類") : unmet(`${cov.totals.searchableSources}/${cov.totals.sources}`, "src/data/searchCoverage.json", "全分類", cov.totals.searchableSources / cov.totals.sources)),
  C("w3-source", "検索データの出典管理（出典の付いた件数の割合）", 3, (() => { const r = Math.round((withSource / idx.length) * 1000) / 10; return r >= 95 ? met(`${r}%`, "src/data/searchIndex.json", "95%以上") : unmet(`${r}%`, "src/data/searchIndex.json", "95%以上"); })()),
  C("w3-original-summary", "原本と要旨の区別（政治資金の sourceDocumentKind）", 3, read("src/data/politicalFundReports.json").some((r) => r.sourceDocumentKind === "要旨") ? met("要旨を区別して登録", "src/data/politicalFundReports.json", "区別") : unmet("区別なし", "src/data/politicalFundReports.json", "区別")),
  C("w3-uncovered", "未収録範囲の明示（収録状況の各分類に説明）", 2, cov.sources.every((s) => s.level) ? met("全分類に説明", "src/data/searchCoverage.json", "全分類") : unmet("説明のない分類あり", "src/data/searchCoverage.json", "全分類")),
  // 2026-12-10 採点基準の監査で追加：仕組みの基準だけでは、未収録が残っていても満点になるため
  C("w3-gaps", "既知の未収録・未確認項目の解消（項目ごとの解消率の平均）", 4, (() => {
    if (!existsSync("reports/data-gaps.json")) return unmeasured("100%");
    const g = read("reports/data-gaps.json").items;
    const r = g.reduce((a, x) => a + x.resolved / x.total, 0) / g.length;
    const pctv = Math.round(r * 1000) / 10;
    return r >= 1 ? met(`${pctv}%`, "reports/data-gaps.json", "100%") : unmet(`${pctv}%（${g.length}項目）`, "reports/data-gaps.json", "100%", r);
  })()),
  C("w3-auto", "検索インデックスの自動登録と鮮度検査（data:derive・CI）", 3, /"data:derive"/.test(pkg) && /check:derived-fresh/.test(ci) ? met("data:derive と CI の鮮度検査", "package.json, .github/workflows/pr-checks.yml", "あり") : unmet("なし", "package.json", "あり")),
];

// ---- W4 パフォーマンス ----
const perfFile = latest("reports/performance", /^page-js-.*\.json$/);
const perf = perfFile ? read(`reports/performance/${perfFile}`) : null;
const lhFile = latest("reports/performance", /^lighthouse-.*\.json$/);
const lh = lhFile ? read(`reports/performance/${lhFile}`) : null;
const W4 = [
  C("w4-js", "重点ページの JavaScript が基準から削減（削減できたページの割合）", 5, perf ? (() => { const pages = perf.pages ?? []; const reduced = pages.filter((p) => p.afterKB < p.beforeKB).length; return reduced === pages.length && pages.length ? met(`${reduced}/${pages.length}ページ`, perfFile, "全ページ") : unmet(`${reduced}/${pages.length}ページ`, perfFile, "全ページ", pages.length ? reduced / pages.length : 0); })() : unmeasured("全ページ")),
  C("w4-lh-perf", "Lighthouse Performance 90以上（ラボ値）", 4, lh ? atLeast(lh.performanceMin, 90, lhFile) : unmeasured("90以上")),
  C("w4-lh-seo", "Lighthouse SEO 95以上（ラボ値）", 2, lh ? atLeast(lh.seoMin, 95, lhFile) : unmeasured("95以上")),
  C("w4-cwv", "LCP 2.5秒・CLS 0.1・INP 200ms 以内（ラボ値）", 4, lh?.cwvPass !== undefined ? (lh.cwvPass ? met("目標内", lhFile, "目標内") : unmet("目標外あり", lhFile, "目標内")) : unmeasured("目標内")),
];

// ---- W5 アクセシビリティ ----
const axeSerious = uiTpl ? (uiTpl.axeViolationNodes.critical ?? 0) + (uiTpl.axeViolationNodes.serious ?? 0) : null;
const kbFile = latest("reports/accessibility", /^keyboard-.*\.json$/);
const W5 = [
  C("w5-axe", "axe-core の重大（critical・serious）違反0件", 6, axeSerious === null ? unmeasured("0件") : axeSerious === 0 ? met(0, uiTplFile, "0件") : unmet(axeSerious, uiTplFile, "0件")),
  C("w5-text", "16px未満の文字の割合が10%以下（テンプレート平均）", 3, uiTpl ? (uiTpl.avgSmallTextRatio <= 10 ? met(`${uiTpl.avgSmallTextRatio}%`, uiTplFile, "10%以下") : unmet(`${uiTpl.avgSmallTextRatio}%`, uiTplFile, "10%以下")) : unmeasured("10%以下")),
  C("w5-keyboard", "キーボード操作・フォーカスの検査", 3, kbFile ? (read(`reports/accessibility/${kbFile}`).pass ? met("合格", kbFile, "合格") : unmet("不合格あり", kbFile, "合格")) : unmeasured("合格")),
  C("w5-zoom", "200%拡大・reduced-motion の検査", 3, kbFile && read(`reports/accessibility/${kbFile}`).zoomPass !== undefined ? (read(`reports/accessibility/${kbFile}`).zoomPass ? met("合格", kbFile, "合格") : unmet("不合格あり", kbFile, "合格")) : unmeasured("合格")),
];

// ---- W6 自動更新・安定運用 ----
let runs = null;
try {
  runs = JSON.parse(execFileSync("gh", ["run", "list", "--event", "schedule", "--limit", "60", "--json", "name,conclusion,createdAt"], { encoding: "utf8" }));
} catch { runs = null; }
const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
const recent = runs?.filter((r) => r.createdAt >= weekAgo) ?? null;
const failedRecent = recent?.filter((r) => r.conclusion && r.conclusion !== "success") ?? null;
const W6 = [
  C("w6-schedule", "定期実行が直近7日間で失敗なし", 3, recent === null ? unmeasured("失敗0件") : failedRecent.length === 0 ? met(`${recent.length}回すべて成功`, "gh run list", "失敗0件") : unmet(`${recent.length}回中 失敗${failedRecent.length}回`, "gh run list", "失敗0件", Math.max(0, 1 - failedRecent.length / Math.max(1, recent.length)))),
  C("w6-detect", "遅延・失敗の検知（定期実行の健全性チェック）", 2, existsSync(".github/workflows") && readdirSync(".github/workflows").some((f) => /health|schedule/i.test(f)) ? met("健全性チェックのワークフローあり", ".github/workflows", "あり") : unmeasured("あり")),
  C("w6-shrink", "データ消失防止（縮小ガードのテスト）", 2, existsSync("scripts/test-shrink-guard.mjs") && /test-shrink-guard/.test(pkg) ? met("縮小ガードのテストが CI で実行", "scripts/test-shrink-guard.mjs", "あり") : unmet("なし", "package.json", "あり")),
  C("w6-restore", "バックアップ復元試験", 2, existsSync("reports/operations/restore-test.json") ? met("実施", "reports/operations/restore-test.json", "合格") : unmeasured("合格")),
  C("w6-runbook", "障害時の復旧手順", 1, existsSync("docs/incident-runbook.md") ? met("手順書あり", "docs/incident-runbook.md", "あり") : unmeasured("あり")),
];

const WS = [
  { id: "W1", name: "UI・UX全面改善", max: 20, criteria: W1 },
  { id: "W2", name: "AI総合検索の品質向上", max: 20, criteria: W2 },
  { id: "W3", name: "データ収録の拡充", max: 20, criteria: W3 },
  { id: "W4", name: "パフォーマンス", max: 15, criteria: W4 },
  { id: "W5", name: "アクセシビリティ", max: 15, criteria: W5 },
  { id: "W6", name: "自動更新・安定運用", max: 10, criteria: W6 },
].map((w) => {
  const score = Math.round(w.criteria.reduce((s, c) => s + c.points * c.ratio, 0) * 10) / 10;
  const achieved = w.criteria.filter((c) => c.status === "met").length;
  return { ...w, score, achievedCriteria: achieved, totalCriteria: w.criteria.length, progressRate: Math.round((achieved / w.criteria.length) * 1000) / 10, unmeasured: w.criteria.filter((c) => c.status === "unmeasured").map((c) => c.label) };
});
const dashboard = {
  generatedAt: new Date().toISOString(),
  rubric: "docs/master-roadmap-2027-04.md「総合評価100点の採点基準」",
  note: "実測データとリポジトリの状態だけから集計。未測定の基準は0点。AIによる判定は人による確認ではない。",
  totalScore: Math.round(WS.reduce((s, w) => s + w.score, 0) * 10) / 10,
  answerQuestionsEvaluated: answerEvaluated,
  workstreams: WS,
};
mkdirSync("reports", { recursive: true });
writeFileSync("reports/completion-dashboard.json", JSON.stringify(dashboard, null, 2) + "\n");
console.log(`総合 ${dashboard.totalScore}/100`);
for (const w of WS) console.log(`${w.id} ${w.name}: ${w.score}/${w.max}（達成 ${w.achievedCriteria}/${w.totalCriteria}、未測定 ${w.unmeasured.length}）`);

// 週次進捗（6項目ごとの完了条件・達成・未達成・進捗率・実測評価）
const md = [
  `# 週次進捗（6大重点項目）`,
  ``,
  `生成：${dashboard.generatedAt.slice(0, 10)}（scripts/build-completion-dashboard.mjs が reports/completion-dashboard.json から作成）。採点基準：${dashboard.rubric}。未測定の基準は0点。`,
  ``,
  `**総合 ${dashboard.totalScore}/100**（生成AIで評価した質問 ${dashboard.answerQuestionsEvaluated}問）`,
  ``,
  `| 項目 | 実測評価 | 進捗率（達成した完了条件） | 未測定 |`,
  `|---|---:|---:|---:|`,
  ...WS.map((w) => `| ${w.id} ${w.name} | ${w.score}/${w.max} | ${w.progressRate}%（${w.achievedCriteria}/${w.totalCriteria}） | ${w.unmeasured.length} |`),
  ``,
  ...WS.flatMap((w) => [
    `## ${w.id} ${w.name}`,
    ``,
    `| 基準 | 配点 | 状態 | 実測値 | 目標 | 根拠 |`,
    `|---|---:|---|---|---|---|`,
    ...w.criteria.map((c) => `| ${c.label} | ${Math.round(c.points * c.ratio * 10) / 10}/${c.points} | ${{ met: "達成", partial: "一部", unmet: "未達", unmeasured: "未測定" }[c.status]} | ${c.value ?? "－"} | ${c.target ?? "－"} | ${c.evidence ?? "－"} |`),
    ``,
  ]),
];
writeFileSync("reports/weekly-progress.md", md.join("\n") + "\n");
