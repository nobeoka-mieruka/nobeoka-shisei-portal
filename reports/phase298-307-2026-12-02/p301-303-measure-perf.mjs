// Phase301〜303 計測用（Phase294 の p294-measure-perf.mjs と同一条件・同一ハーネスに、CLS・フォント転送量・
// ページ追加・実行回数の指定を足したもの）。元の説明：
// distを brotli 圧縮付きの簡易静的サーバーで配信し、
// headless Chromium（playwright-core）で CPU 4倍遅延＋低速4G相当のネットワーク制限をかけて
// FCP / LCP / DOMContentLoaded / load / 転送量 / Long Task 合計を各3回計測し中央値を出す。
// 使い方: node reports/phase298-307-2026-12-02/p301-303-measure-perf.mjs <改善前distDir> <改善後distDir> <outJson> [runs=3]
// （改善前・改善後を別ポートで配信し、各ページ・各幅で交互に計測する。npm run build 後の dist を改善後として使う）
import http from "node:http";
import { readFileSync, existsSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { createRequire } from "node:module";

const require = createRequire("E:/nobeoka-gikai/package.json");
const { chromium } = require("playwright-core");

const [, , distA, distB, outJson, runsArg] = process.argv;
const PORTS = { before: 4411, after: 4412 };
const cache = new Map();
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ico": "image/x-icon", ".jpg": "image/jpeg" };

const makeServer = (distDir) => http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let file = path.join(distDir, p);
  if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!existsSync(file)) { res.writeHead(404); res.end("nf"); return; }
  const ext = path.extname(file);
  const compressible = [".html", ".js", ".css", ".json", ".svg"].includes(ext);
  let body = cache.get(file);
  if (!body) {
    const raw = readFileSync(file);
    body = compressible ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }) : raw;
    cache.set(file, body);
  }
  const headers = { "content-type": types[ext] ?? "application/octet-stream", "cache-control": "no-store" };
  if (compressible) headers["content-encoding"] = "br";
  res.writeHead(200, headers);
  res.end(body);
});
const servers = [makeServer(distA), makeServer(distB)];
await new Promise((r) => servers[0].listen(PORTS.before, r));
await new Promise((r) => servers[1].listen(PORTS.after, r));

const PAGES = ["/", "/questions/", "/members/m01/", "/members/m17/", "/members/fm01/", "/bills/votes/", "/finance/"];
// 各ページの遅延読み込みチャンク（ページ本体）。取得完了＝そのページのハイドレーションに必要なJSが揃った時点。
const PAGE_CHUNK = { "/": "index-", "/questions/": "GeneralQuestionsPage-", "/finance/": "FinancePage-", "/members/m01/": "MemberDetailPage-", "/members/m17/": "MemberDetailPage-", "/members/fm01/": "MemberDetailPage-", "/bills/votes/": "BillVotesPage-" };
const VIEWPORTS = [{ w: 375, h: 812, mobile: true }, { w: 1280, h: 800, mobile: false }];
const RUNS = Number(runsArg ?? 3);

const browser = await chromium.launch({ headless: true });
const results = [];
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

for (const page of PAGES) {
  for (const vp of VIEWPORTS) {
    const runsBy = { before: [], after: [] };
    for (let i = 0; i < RUNS * 2; i++) {
      const label = i % 2 === 0 ? "before" : "after"; const runs = runsBy[label];
      const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: vp.mobile ? 2 : 1, isMobile: vp.mobile, hasTouch: vp.mobile });
      const pg = await ctx.newPage();
      const cdp = await ctx.newCDPSession(pg);
      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      // Lighthouse モバイル相当（低速4G：RTT150ms・1.6Mbps下り・750kbps上り）＋CPU 4倍遅延
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1638.4 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      let encoded = 0, jsEncoded = 0, fontEncoded = 0;
      const reqUrl = new Map();
      cdp.on("Network.requestWillBeSent", (e) => reqUrl.set(e.requestId, e.request.url));
      cdp.on("Network.loadingFinished", (e) => { if (/fonts.(gstatic|googleapis).com/.test(reqUrl.get(e.requestId) ?? "")) fontEncoded += e.encodedDataLength; });
      cdp.on("Network.loadingFinished", (e) => { encoded += e.encodedDataLength; });
      const reqType = new Map();
      cdp.on("Network.responseReceived", (e) => reqType.set(e.requestId, e.type));
      cdp.on("Network.loadingFinished", (e) => { if (reqType.get(e.requestId) === "Script") jsEncoded += e.encodedDataLength; });
      const errors = [];
      pg.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      pg.on("pageerror", (e) => errors.push(String(e)));
      await pg.addInitScript(() => {
        window.__lcp = 0; window.__tbt = 0; window.__lt = 0; window.__cls = 0;
        new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
        new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
        window.__js=0;window.__loaf=0;new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (e.duration > 50) window.__loaf += e.duration; for (const x of e.scripts || []) window.__js += x.duration; } }).observe({ type: "long-animation-frame", buffered: true });new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__lt += e.duration; window.__tbt += Math.max(0, e.duration - 50); } }).observe({ type: "longtask", buffered: true });
      });
      await pg.addInitScript((pc) => { window.__pc = pc; }, PAGE_CHUNK[page]);
      await pg.goto(`http://localhost:${PORTS[label]}${page}`, { waitUntil: "load", timeout: 120000 });
      await pg.waitForFunction((prefix) => performance.getEntriesByType("resource").some((r) => r.name.split("/").pop().startsWith(prefix) && r.responseEnd > 0), PAGE_CHUNK[page], { timeout: 180000, polling: 200 });
      await pg.waitForLoadState("networkidle", { timeout: 180000 }).catch(() => {});
      await pg.waitForTimeout(1500);
      const m = await pg.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0];
        const fcp = performance.getEntriesByName("first-contentful-paint")[0];
        const pageChunk = performance.getEntriesByType("resource").find((r) => r.name.split("/").pop().startsWith(window.__pc));
        const jsEnd = Math.max(0, ...performance.getEntriesByType("resource").filter((r) => r.name.endsWith(".js")).map((r) => r.responseEnd));
        return { pageChunkStartMs: pageChunk ? pageChunk.startTime : 0, jsDoneMs: jsEnd, fcp: fcp ? fcp.startTime : null, lcp: window.__lcp, dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd, tbt: window.__tbt, scriptMs: window.__js, longFrameMs: window.__loaf, longTaskTotal: window.__lt, cls: window.__cls };
      });
      runs.push({ ...m, transferKB: encoded / 1024, jsTransferKB: jsEncoded / 1024, fontTransferKB: fontEncoded / 1024, errors: errors.length, errorTexts: errors.slice(0, 3) });
      await ctx.close();
    }
    const keys = ["fcp", "lcp", "cls", "dcl", "load", "pageChunkStartMs", "jsDoneMs", "tbt", "scriptMs", "longFrameMs", "longTaskTotal", "transferKB", "jsTransferKB", "fontTransferKB", "errors"];
    for (const label of ["before", "after"]) {
      const runs = runsBy[label];
      const med = Object.fromEntries(keys.map((k) => [k, k === "cls" ? Math.round(median(runs.map((r) => r[k] ?? 0)) * 10000) / 10000 : Math.round(median(runs.map((r) => r[k] ?? 0)) * 10) / 10]));
      results.push({ label, page, viewport: `${vp.w}x${vp.h}`, median: med, runs });
      console.log(label, page, vp.w, JSON.stringify(med));
    }
  }
}
await browser.close();
servers.forEach((x) => x.close());
writeFileSync(outJson, JSON.stringify({ mode: "interleaved A/B (before, after alternately per run)", conditions: { network: "latency 150ms, down 1638.4kbps, up 750kbps (Lighthouse mobile slow 4G相当)", cpu: "4x slowdown", cache: "disabled, fresh context per run", compression: "brotli q9 (Cloudflare相当の圧縮配信を模擬)", runs: RUNS, waitAfter: "ページ本体の遅延チャンク取得完了→networkidle→1500ms" }, results }, null, 2));
