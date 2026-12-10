#!/usr/bin/env node
/**
 * UI・UX監査（Phase A）：ページテンプレートごとの代表URLを、実ブラウザ（Chrome、エミュレーション）で複数の画面幅で検査する。
 *
 *   node scripts/audit-ui-templates.mjs --base=https://nobeoka-shisei-portal.pages.dev --label=before [--widths=320,375,...] [--shots=dir]
 *
 * 測るもの（すべて機械的に数える。見た目の良し悪しの主観評価はしない）：
 *  - 横スクロール（document の scrollWidth - 画面幅）
 *  - 44×44px 未満の操作要素の数（表示されている a・button・input・select・summary。文中のリンクは inline として別に数える）
 *  - 16px 未満の文字の割合（表示されている文字を含む要素の、文字数の割合）
 *  - h1 の数、main・nav・skip link（本文へ移動）の有無、パンくず（aria-label に「パンくず」）の有無
 *  - axe-core（WCAG 2.0/2.1/2.2 A・AA のルール）の違反数（重大度別）… 390px と 1280px のみ
 *  - 読み込み時間（load まで）・JavaScript の転送量
 * 自動検査で違反0件でも WCAG に適合したとは言えない（キーボード操作・読み上げ等は別に確認する）。
 * エミュレーションの結果であり、実機での検査ではない。
 */
import { chromium } from "playwright-core";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { getIndexableRoutes } from "./lib/public-routes.mjs";

const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => { const [k, ...v] = a.slice(2).split("="); return [k, v.join("=") || true]; }));
const base = String(opt.base ?? "https://nobeoka-shisei-portal.pages.dev").replace(/\/$/, "");
const label = String(opt.label ?? "audit");
const widths = String(opt.widths ?? "320,375,390,430,768,1024,1280,1920").split(",").map(Number);
const AXE_WIDTHS = new Set([390, 1280]);
const shotDir = opt.shots ? String(opt.shots) : null;
const axeSource = existsSync("node_modules/axe-core/axe.min.js") ? readFileSync("node_modules/axe-core/axe.min.js", "utf8") : null;

// テンプレート＝パスの1段目（詳細ページは /x/* としてまとめる）。各テンプレートの先頭のURLを代表にする
const routes = getIndexableRoutes().map((r) => (typeof r === "string" ? r : r.path));
const templates = new Map();
for (const p of routes) {
  const segs = p.split("/").filter(Boolean);
  const key = segs.length <= 1 ? `/${segs[0] ?? ""}` : `/${segs[0]}/*${segs.length > 2 ? "/*" : ""}`;
  if (!templates.has(key)) templates.set(key, p);
}
const SHOT_PAGES = new Set(["/", "/search", "/members", "/members/*", "/mayor", "/bills/*", "/political-funds", "/finance", "/bids", "/audits", "/council-minutes", "/data-status"]);

// 途中保存と再開：テンプレートごとに結果を checkpoint に書き、再実行時は済んだテンプレートを飛ばす。
// 各テンプレートの前に利用可能メモリ（Windows の「利用可能」＝Available MBytes）を測り、下限未満なら保存して安全に止める（終了コード3）
const { execFileSync } = await import("node:child_process");
const CHECKPOINT = `reports/ui-audit/.checkpoint-templates-${label}.json`;
const MIN_FREE_GB = Number(opt["min-free-gb"] ?? 5);
const availableGB = () => {
  try {
    return Number(execFileSync("powershell", ["-NoProfile", "-c", "(Get-Counter '\\Memory\\Available MBytes').CounterSamples[0].CookedValue"], { encoding: "utf8" }).trim()) / 1024;
  } catch { return Infinity; }
};
mkdirSync("reports/ui-audit", { recursive: true });
const results = existsSync(CHECKPOINT) ? JSON.parse(readFileSync(CHECKPOINT, "utf8")) : [];
const doneTemplates = new Set(results.map((r) => r.template));
if (doneTemplates.size) console.log(`途中から再開：${doneTemplates.size}テンプレート済み`);
// --browser=chromium：GitHub Actions など、Chrome が入っていない環境では Playwright の Chromium を使う
const browser = await chromium.launch(opt.browser === "chromium" ? { headless: true } : { channel: "chrome", headless: true });
let stoppedForMemory = null;
for (const [key, path] of templates) {
  if (doneTemplates.has(key)) continue;
  const free = availableGB();
  if (free < MIN_FREE_GB) { stoppedForMemory = Math.round(free * 100) / 100; break; }
  for (const w of widths) {
    // bypassCSP：検査用の axe-core を読み込むため、検査するブラウザの中だけでサイトの CSP を無視する（サイトの設定は変えない）
    const page = await browser.newPage({ viewport: { width: w, height: w < 768 ? 844 : 900 }, bypassCSP: true });
    let jsBytes = 0;
    page.on("response", async (res) => { if (/\.js(\?|$)/.test(res.url())) { try { jsBytes += (await res.body()).length; } catch {} } });
    const t0 = Date.now();
    let status = 0;
    try {
      const resp = await page.goto(base + path, { waitUntil: "load", timeout: 45000 });
      status = resp?.status() ?? 0;
      await page.waitForTimeout(800);
    } catch (e) {
      results.push({ template: key, path, width: w, error: String(e.message).slice(0, 120) });
      await page.close();
      continue;
    }
    const loadMs = Date.now() - t0;
    const m = await page.evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
      const controls = [...document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary")].filter(vis);
      let small = 0, smallInline = 0;
      for (const el of controls) {
        const r = el.getBoundingClientRect();
        if (r.width >= 44 && r.height >= 44) continue;
        // 文中のリンク（段落の中の a）は WCAG 2.5.8 の例外。別に数える
        if (el.tagName === "A" && getComputedStyle(el).display === "inline" && el.closest("p, li, dd, td")) smallInline++;
        else small++;
      }
      let chars = 0, smallChars = 0;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const t = walker.currentNode.textContent.trim();
        const el = walker.currentNode.parentElement;
        if (!t || !el || !vis(el) || el.closest("script, style, noscript")) continue;
        chars += t.length;
        if (parseFloat(getComputedStyle(el).fontSize) < 16) smallChars += t.length;
      }
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        controls: controls.length,
        smallTargets: small,
        smallInlineLinks: smallInline,
        smallTextRatio: chars ? Math.round((smallChars / chars) * 1000) / 10 : null,
        h1: document.querySelectorAll("h1").length,
        hasMain: !!document.querySelector("main"),
        hasNav: !!document.querySelector("nav"),
        hasSkipLink: !![...document.querySelectorAll("a[href^='#']")].find((a) => /本文|メイン|skip/i.test(a.textContent ?? "")),
        hasBreadcrumbs: !!document.querySelector("[aria-label*='パンくず'], nav[aria-label*='breadcrumb' i]"),
        title: document.title,
      };
    });
    let axe = null;
    if (axeSource && AXE_WIDTHS.has(w)) {
      await page.addScriptTag({ content: axeSource });
      axe = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
        const by = {};
        for (const v of r.violations) by[v.impact ?? "unknown"] = (by[v.impact ?? "unknown"] ?? 0) + v.nodes.length;
        return { violations: r.violations.length, nodes: by, rules: r.violations.map((v) => `${v.id}(${v.nodes.length})`) };
      });
    }
    if (shotDir && SHOT_PAGES.has(key) && (w === 390 || w === 1280)) {
      mkdirSync(shotDir, { recursive: true });
      await page.screenshot({ path: `${shotDir}/${key.replace(/[/*]/g, "_") || "_top"}-${w}.png`, fullPage: false });
    }
    results.push({ template: key, path, width: w, status, loadMs, jsKB: Math.round(jsBytes / 1024), ...m, axe });
    await page.close();
  }
  writeFileSync(CHECKPOINT, JSON.stringify(results) + "\n");
  console.log(`${key} 完了（${results.length}件）`);
}
await browser.close();
if (stoppedForMemory !== null) {
  console.log(`利用可能メモリが ${stoppedForMemory}GB（下限 ${MIN_FREE_GB}GB）のため安全に停止しました。結果は ${CHECKPOINT} に保存済みで、再実行すると続きから検査します。`);
  process.exit(3);
}

// 集計
const ok = results.filter((r) => !r.error);
const summary = {
  label,
  base,
  auditedAt: new Date().toISOString(),
  templates: templates.size,
  pageLoads: results.length,
  errors: results.filter((r) => r.error).length,
  overflowPages: ok.filter((r) => r.overflowX > 1).map((r) => `${r.template}@${r.width}(+${r.overflowX})`),
  avgSmallTargets: Math.round((ok.reduce((s, r) => s + r.smallTargets, 0) / ok.length) * 10) / 10,
  avgSmallTextRatio: Math.round((ok.reduce((s, r) => s + (r.smallTextRatio ?? 0), 0) / ok.length) * 10) / 10,
  h1Not1: [...new Set(ok.filter((r) => r.h1 !== 1).map((r) => r.template))],
  noSkipLink: [...new Set(ok.filter((r) => !r.hasSkipLink).map((r) => r.template))].length,
  noBreadcrumbs: [...new Set(ok.filter((r) => !r.hasBreadcrumbs && r.template !== "/").map((r) => r.template))],
  axeViolationNodes: ok.filter((r) => r.axe).reduce((m, r) => { for (const [k, v] of Object.entries(r.axe.nodes)) m[k] = (m[k] ?? 0) + v; return m; }, {}),
  axeTopRules: Object.entries(ok.filter((r) => r.axe).flatMap((r) => r.axe.rules).reduce((m, x) => { const id = x.replace(/\(\d+\)$/, ""); m[id] = (m[id] ?? 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 12),
  medianLoadMs: ok.map((r) => r.loadMs).sort((a, b) => a - b)[Math.floor(ok.length / 2)],
  maxJsKB: Math.max(...ok.map((r) => r.jsKB)),
};
mkdirSync("reports/ui-audit", { recursive: true });
writeFileSync(`reports/ui-audit/templates-${label}.json`, JSON.stringify({ summary, results }, null, 1) + "\n");
console.log("\n" + JSON.stringify(summary, null, 2));
