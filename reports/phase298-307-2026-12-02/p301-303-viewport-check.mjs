// Phase301〜303：変更したページを 375/390/430/768/1280px で開き、横スクロール・コンソールエラー・
// ハイドレーション後の操作（一般質問の検索・絞り込み、議員詳細のテーマ絞り込み・年表の全件表示）を確認する。
// 一般質問の検索件数は、改善前distに対して同じスクリプトを実行した結果と照合する
// （遅延読み込みにした検索用本文が、改善前と同じ判定で使われているかの確認）。
// 使い方: node p301-303-viewport-check.mjs <distDir> <outJson>
import http from "node:http";
import { readFileSync, existsSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire("E:/nobeoka-gikai/package.json");
const { chromium } = require("playwright-core");

const [, , distDir, outJson] = process.argv;
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg" };
const server = http.createServer((req, res) => {
  let file = path.join(distDir, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!existsSync(file)) file = path.join(distDir, "404.html");
  res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(4440, r));

const VIEWPORTS = [375, 390, 430, 768, 1280];
const PAGES = ["/questions/", "/members/m01/", "/members/m17/", "/members/fm01/", "/"];
const browser = await chromium.launch({ headless: true });
const results = [];
for (const w of VIEWPORTS) {
  for (const p of PAGES) {
    const mobile = w < 768;
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 });
    const pg = await ctx.newPage();
    const errors = [];
    pg.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    pg.on("pageerror", (e) => errors.push(String(e)));
    await pg.goto(`http://localhost:4440${p}`, { waitUntil: "networkidle", timeout: 120000 });
    await pg.waitForTimeout(800);
    const layout = await pg.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      h1: document.querySelector("h1")?.textContent ?? null,
      fontFamily: getComputedStyle(document.body).fontFamily,
    }));
    const row = { width: w, page: p, horizontalScroll: layout.scrollWidth > layout.innerWidth, ...layout, errors: [...errors] };
    if (p === "/questions/" && (w === 375 || w === 1280)) {
      const checks = {};
      // 確認済みアーカイブの検索欄（2つ目の SearchBar）
      const inputs = pg.locator('input[type="search"], input[placeholder="質問内容、議員名、テーマで検索"]');
      const archiveInput = inputs.nth(1);
      for (const q of ["防災", "給食", "下水道", "答弁", "市長"]) {
        await archiveInput.fill(q);
        await pg.waitForTimeout(600);
        const text = await pg.locator('p[aria-live="polite"]').nth(1).textContent();
        const shown = Number((text.match(/^(\d+)件/) ?? [])[1] ?? 0);
        checks[q] = { shown, text };
      }
      await archiveInput.fill("");
      // 答弁者の絞り込み
      row.interaction = checks;
    }
    if (p.startsWith("/members/m") && w === 375) {
      const topicButtons = pg.locator('button[aria-pressed]');
      const n = await topicButtons.count();
      let topicResult = null;
      if (n > 0) {
        await topicButtons.first().click();
        await pg.waitForTimeout(400);
        topicResult = { url: pg.url(), pressed: await topicButtons.first().getAttribute("aria-pressed") };
      }
      // 議員活動年表の「すべて表示」（aria-expanded を持たない方。もう一方は議会活動の記録の開閉）
      const showAll = pg.locator("button:not([aria-expanded])", { hasText: /すべて表示（\d+件）/ }).first();
      let timelineExpanded = null;
      if (await showAll.count()) {
        const before = await pg.locator("ol.border-l-2 > li").count();
        await showAll.click();
        await pg.waitForTimeout(300);
        timelineExpanded = { before, after: await pg.locator("ol.border-l-2 > li").count() };
      }
      row.interaction = { topicButtons: n, topicResult, timelineExpanded };
    }
    row.errors = [...errors];
    results.push(row);
    await ctx.close();
  }
}
await browser.close();
server.close();

writeFileSync(outJson, JSON.stringify(results, null, 2));
const bad = results.filter((r) => r.horizontalScroll || r.errors.length > 0);
console.log(JSON.stringify({ checked: results.length, problems: bad.map((r) => ({ w: r.width, p: r.page, hs: r.horizontalScroll, sw: r.scrollWidth, errors: r.errors.slice(0, 2) })), questions: results.filter((r) => r.page === "/questions/" && r.interaction).map((r) => ({ w: r.width, ...Object.fromEntries(Object.entries(r.interaction).map(([k, v]) => [k, v.shown])) })), members: results.filter((r) => r.page.startsWith("/members/m") && r.interaction).map((r) => ({ p: r.page, ...r.interaction })) }, null, 1));
