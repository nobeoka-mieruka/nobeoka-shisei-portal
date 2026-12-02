// Phase301 解析用：headless Chromium で Performance トレースを取り、50ms 超のトップレベルタスクを
// 内訳（スタイル再計算・レイアウト・スクリプト・HTML解析・CSS解析など）付きで出力する。
// 計測条件は p294-measure-perf.mjs と同一（RTT150ms・1.6Mbps・CPU4倍・brotli・キャッシュ無効）。
// 使い方: node p301-trace-longtasks.mjs <distDir> <path> [width] [--block-fonts] [--out=file.json]
import http from "node:http";
import { readFileSync, existsSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { createRequire } from "node:module";
const require = createRequire("E:/nobeoka-gikai/package.json");
const { chromium } = require("playwright-core");

const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith("--"));
const [distDir, pagePath = "/", widthArg = "375"] = args.filter((a) => !a.startsWith("--"));
const width = Number(widthArg);
const blockFonts = flags.includes("--block-fonts");
const outFile = flags.find((f) => f.startsWith("--out="))?.slice(6);
// --variant=two-weights … Google Fontsの読込ウェイトを400/700の2種に減らしたHTMLで計測（比較検証用）
// --variant=system … Google Fontsの<link>群を外し、CSSのfont-familyを（本変更と同じ）システムフォント優先に差し替えて計測
const variant = flags.find((f) => f.startsWith("--variant="))?.slice(10);
const SYSTEM_STACK = "\"Noto Sans JP\", \"Noto Sans CJK JP\", \"Hiragino Sans\", \"Hiragino Kaku Gothic ProN\", \"BIZ UDPGothic\", \"Yu Gothic UI\", \"Yu Gothic\", Meiryo, Roboto, system-ui, sans-serif";
function transform(file, raw) {
  if (!variant) return raw;
  const ext = path.extname(file);
  let s = raw.toString("utf8");
  if (ext === ".html" && variant === "two-weights") s = s.replaceAll("wght@400;500;600;700", "wght@400;700");
  if (ext === ".html" && variant === "system") s = s.replace(/<link rel="preconnect" href="https:\/\/fonts[\s\S]*?<\/noscript>/, "");
  if (ext === ".css" && variant === "system") s = s.replace(/--font-sans:[^;]+;/, "--font-sans:" + SYSTEM_STACK + ";");
  // --variant=cv / system+cv … 画面外のカード（li.shadow-e1）・section に content-visibility:auto を当てた場合の試算
  if (ext === ".html" && variant.includes("cv")) s = s.replace("</head>", "<style>li.shadow-e1,section{content-visibility:auto;contain-intrinsic-size:auto 400px}</style></head>");
  if (variant.startsWith("system+") && ext === ".html") s = s.replace(/<link rel="preconnect" href="https:\/\/fonts[\s\S]*?<\/noscript>/, "");
  if (variant.startsWith("system+") && ext === ".css") s = s.replace(/--font-sans:[^;]+;/, "--font-sans:" + SYSTEM_STACK + ";");
  return Buffer.from(s);
}
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const cache = new Map();
const server = http.createServer((req, res) => {
  let file = path.join(distDir, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!existsSync(file)) { res.writeHead(404); res.end(); return; }
  const ext = path.extname(file);
  const comp = [".html", ".js", ".css", ".json", ".svg"].includes(ext);
  let body = cache.get(file);
  if (!body) { const raw = transform(file, readFileSync(file)); body = comp ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }) : raw; cache.set(file, body); }
  const h = { "content-type": types[ext] ?? "application/octet-stream", "cache-control": "no-store" };
  if (comp) h["content-encoding"] = "br";
  res.writeHead(200, h); res.end(body);
});
await new Promise((r) => server.listen(4420, r));
const browser = await chromium.launch({ headless: true });
const mobile = width < 768;
const ctx = await browser.newContext({ viewport: { width, height: mobile ? 812 : 800 }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
const pg = await ctx.newPage();
if (blockFonts) await pg.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
const cdp = await ctx.newCDPSession(pg);
await cdp.send("Network.enable");
await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1638.4 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
const events = [];
cdp.on("Tracing.dataCollected", (e) => events.push(...e.value));
const done = new Promise((r) => cdp.once("Tracing.tracingComplete", r));
await cdp.send("Tracing.start", { categories: "devtools.timeline,disabled-by-default-devtools.timeline,blink,loading", transferMode: "ReportEvents" });
await pg.goto(`http://localhost:4420${pagePath}`, { waitUntil: "load", timeout: 180000 });
await pg.waitForLoadState("networkidle", { timeout: 180000 }).catch(() => {});
await pg.waitForTimeout(2500);
await cdp.send("Tracing.end");
await done;

const nav = events.find((e) => e.name === "navigationStart") ?? events.find((e) => e.name === "TracingStartedInBrowser");
const t0 = nav.ts;
// メインスレッド（CrRendererMain）を特定
const mainThread = events.find((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain" && events.some((x) => x.pid === e.pid && x.name === "ParseHTML"));
const main = events.filter((e) => e.pid === mainThread.pid && e.tid === mainThread.tid && e.ph === "X" && e.dur != null);
const tops = main.filter((e) => e.name === "RunTask" && e.dur > 50000).sort((a, b) => a.ts - b.ts);
const childNames = ["UpdateLayoutTree", "Layout", "ParseAuthorStyleSheet", "ParseHTML", "EvaluateScript", "v8.compile", "FunctionCall", "v8.evaluateModule", "Paint", "PrePaint", "Layerize", "TimerFire", "FireAnimationFrame", "EventDispatch", "v8.run", "MajorGC", "MinorGC", "HitTest", "UpdateLayer", "IntersectionObserverController::computeIntersections", "ScheduleStyleRecalculation", "InvalidateLayout", "FontLoading"];
const rows = tops.map((t) => {
  const kids = main.filter((e) => e !== t && e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur);
  const sum = {};
  for (const n of childNames) {
    // 同名イベントの入れ子を二重計上しないよう、同名の祖先を持たないものだけを合計
    const evs = kids.filter((e) => e.name === n);
    const tops2 = evs.filter((e) => !evs.some((p) => p !== e && p.ts <= e.ts && p.ts + p.dur >= e.ts + e.dur));
    const v = tops2.reduce((s, e) => s + e.dur, 0) / 1000;
    if (v >= 1) sum[n] = Math.round(v);
  }
  const urls = [...new Set(kids.filter((e) => e.name === "EvaluateScript" || e.name === "v8.evaluateModule" || e.name === "FunctionCall").map((e) => (e.args?.data?.url ?? "").split("/").pop()).filter(Boolean))].slice(0, 4);
  const layoutObjs = kids.filter((e) => e.name === "Layout").map((e) => e.args?.beginData?.dirtyObjects ?? 0);
  const styleEls = kids.filter((e) => e.name === "UpdateLayoutTree").map((e) => e.args?.elementCount ?? 0);
  return { startMs: Math.round((t.ts - t0) / 1000), durMs: Math.round(t.dur / 1000), breakdown: sum, scripts: urls, layoutDirtyObjects: layoutObjs.slice(0, 5), styleElementCounts: styleEls.slice(0, 5) };
});
const fontReqs = events.filter((e) => e.name === "ResourceSendRequest" && /fonts\.(googleapis|gstatic)/.test(e.args?.data?.url ?? "")).length;
const summary = { distDir, pagePath, width, blockFonts, fontRequests: fontReqs, longTasks: rows, tbtApprox: rows.reduce((s, r) => s + Math.max(0, r.durMs - 50), 0) };
console.log(JSON.stringify(summary, null, 1));
if (outFile) writeFileSync(outFile, JSON.stringify(summary, null, 2));
await browser.close(); server.close();
