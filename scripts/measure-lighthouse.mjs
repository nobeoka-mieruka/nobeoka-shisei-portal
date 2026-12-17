#!/usr/bin/env node
/**
 * Lighthouse（ラボ測定、モバイル設定）で重点ページを測る。利用者の実測データ（フィールドデータ）とは別物。
 *
 *   CHROME_PATH=... node scripts/measure-lighthouse.mjs --base=https://nobeoka-shisei-portal.pages.dev --label=before
 *
 * 出力：reports/performance/lighthouse-<label>.json
 *  - 各ページの Performance・Accessibility・SEO・Best Practices の点数、LCP・CLS・TBT（ラボでは INP を測れないため TBT を参考値にする）
 *  - performanceMin・seoMin・cwvPass（全ページで LCP≤2.5秒・CLS≤0.1・TBT≤200ms）
 * 前提：npx で lighthouse を実行できること（CI の quality-audit.yml で使う。package.json の依存には入れない）。
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";

const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => { const [k, ...v] = a.slice(2).split("="); return [k, v.join("=") || true]; }));
const base = String(opt.base ?? "https://nobeoka-shisei-portal.pages.dev").replace(/\/$/, "");
const label = String(opt.label ?? "audit");
const PAGES = ["/", "/search", "/members", "/members/m01", "/mayor", "/political-funds", "/finance", "/data-status", "/bids", "/audits", "/subsidies", "/council-minutes", "/bills/votes"];

mkdirSync("reports/performance", { recursive: true });
const pages = [];
for (const path of PAGES) {
  const tmp = `reports/performance/.lh-tmp.json`;
  try {
    execFileSync("npx", ["-y", "lighthouse@12", base + path, "--quiet", "--output=json", `--output-path=${tmp}`, "--only-categories=performance,accessibility,seo,best-practices", "--chrome-flags=--headless=new --no-sandbox"], { stdio: "ignore", timeout: 180000 });
    const r = JSON.parse(readFileSync(tmp, "utf8"));
    const a = r.audits;
    pages.push({
      path,
      performance: Math.round(r.categories.performance.score * 100),
      accessibility: Math.round(r.categories.accessibility.score * 100),
      seo: Math.round(r.categories.seo.score * 100),
      bestPractices: Math.round(r.categories["best-practices"].score * 100),
      lcpMs: Math.round(a["largest-contentful-paint"].numericValue),
      cls: Math.round(a["cumulative-layout-shift"].numericValue * 1000) / 1000,
      tbtMs: Math.round(a["total-blocking-time"].numericValue),
      transferKB: Math.round((a["total-byte-weight"]?.numericValue ?? 0) / 1024),
    });
    console.log(path, pages.at(-1).performance);
  } catch (e) {
    pages.push({ path, error: String(e.message).slice(0, 120) });
  } finally {
    rmSync(tmp, { force: true });
  }
}
const ok = pages.filter((p) => !p.error);
const out = {
  label,
  base,
  measuredAt: new Date().toISOString(),
  note: "Lighthouse のラボ測定（モバイル設定、GitHub Actions のランナー）。利用者の実測データではない。INP はラボで測れないため TBT を参考値にしている",
  performanceMin: ok.length ? Math.min(...ok.map((p) => p.performance)) : null,
  // /search は検索結果のページのため意図的に noindex にしている（検索エンジンの推奨）。Lighthouse の SEO はクロール不可として減点するため、
  // SEO の最低点は検索エンジンに登録するページだけで数え、/search の点は別に記録する（基準を緩めるのではなく対象を正す）
  seoMin: ok.filter((p) => p.path !== "/search").length ? Math.min(...ok.filter((p) => p.path !== "/search").map((p) => p.seo)) : null,
  seoNoindexSearchPage: ok.find((p) => p.path === "/search")?.seo ?? null,
  accessibilityMin: ok.length ? Math.min(...ok.map((p) => p.accessibility)) : null,
  cwvPass: ok.length ? ok.every((p) => p.lcpMs <= 2500 && p.cls <= 0.1 && p.tbtMs <= 200) : undefined,
  pages,
};
writeFileSync(`reports/performance/lighthouse-${label}.json`, JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify({ performanceMin: out.performanceMin, seoMin: out.seoMin, cwvPass: out.cwvPass }));
