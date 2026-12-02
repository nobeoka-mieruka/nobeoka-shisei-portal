// Phase301 解析用：改善前（Google Fonts、display=optional）の初回訪問で、Noto Sans JP（Webフォント）が
// 実際に描画に使われたかを CDP の CSS.getPlatformFontsForNode で確認し、フォント関連の転送量を集計する。
// 使い方: node p301-font-usage.mjs <distDir> <path> <width> [--no-throttle]
import http from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { brotliCompressSync } from "node:zlib";
import { createRequire } from "node:module";
const require = createRequire("E:/nobeoka-gikai/package.json");
const { chromium } = require("playwright-core");
const args = process.argv.slice(2);
const [distDir, pagePath = "/", w = "375"] = args.filter((a) => !a.startsWith("--"));
const throttle = !args.includes("--no-throttle");
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp" };
const server = http.createServer((req, res) => {
  let file = path.join(distDir, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!existsSync(file)) { res.writeHead(404); res.end(); return; }
  const ext = path.extname(file); const comp = [".html", ".js", ".css", ".json", ".svg"].includes(ext);
  const raw = readFileSync(file);
  res.writeHead(200, { "content-type": types[ext] ?? "application/octet-stream", ...(comp ? { "content-encoding": "br" } : {}) });
  res.end(comp ? brotliCompressSync(raw) : raw);
});
await new Promise((r) => server.listen(4430, r));
const browser = await chromium.launch({ headless: true });
const width = Number(w); const mobile = width < 768;
const ctx = await browser.newContext({ viewport: { width, height: 812 }, isMobile: mobile, deviceScaleFactor: mobile ? 2 : 1 });
const pg = await ctx.newPage();
const cdp = await ctx.newCDPSession(pg);
await cdp.send("Network.enable");
await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
if (throttle) {
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1638.4 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
}
const urls = new Map(); let fontBytes = 0, fontReq = 0;
cdp.on("Network.requestWillBeSent", (e) => urls.set(e.requestId, e.request.url));
cdp.on("Network.loadingFinished", (e) => { if (/fonts\.(gstatic|googleapis)\.com/.test(urls.get(e.requestId) ?? "")) { fontBytes += e.encodedDataLength; fontReq++; } });
await pg.goto(`http://localhost:4430${pagePath}`, { waitUntil: "load", timeout: 180000 });
await pg.waitForLoadState("networkidle", { timeout: 180000 }).catch(() => {});
await pg.waitForTimeout(2000);
await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
const result = {};
for (const sel of ["h1", "main p", "header a"]) {
  const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: sel });
  if (!nodeId) continue;
  const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
  result[sel] = fonts.map((f) => `${f.familyName}${f.isCustomFont ? "(Webフォント)" : ""}×${f.glyphCount}`);
}
const loadedFaces = await pg.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").length);
console.log(JSON.stringify({ pagePath, width, throttle, fontRequests: fontReq, fontTransferKB: Math.round(fontBytes / 1024), loadedWebFontFaces: loadedFaces, renderedFonts: result }));
await browser.close(); server.close();
