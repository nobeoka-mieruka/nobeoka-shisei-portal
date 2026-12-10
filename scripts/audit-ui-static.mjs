#!/usr/bin/env node
/**
 * UI・UX監査（全公開URL、静的）：dist/ の全プリレンダリング済みHTMLを走査し、ページの基本構造の欠落を数える。
 *
 *   npm run build && node scripts/audit-ui-static.mjs --label=after
 *
 * 検査：title（空でない・重複）、meta description、h1 がちょうど1つ、main、html の lang、
 *       本文へ移動するリンク（スキップリンク）、alt のない img、パンくず（トップページ以外）。
 * 出力：reports/ui-audit/static-<label>.json（problemPages＝1つ以上の欠落があるページ数）
 */
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";

const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => { const [k, ...v] = a.slice(2).split("="); return [k, v.join("=") || true]; }));
const label = String(opt.label ?? "audit");
const DIST = path.resolve("dist");
if (!existsSync(DIST)) { console.error("dist/ がありません。先に npm run build を実行してください。"); process.exit(1); }

const files = [];
const walk = (d) => { for (const n of readdirSync(d)) { const p = path.join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n === "index.html") files.push(p); } };
walk(DIST);

const titles = new Map();
const pages = [];
for (const f of files) {
  const html = readFileSync(f, "utf8");
  const route = "/" + path.relative(DIST, path.dirname(f)).split(path.sep).join("/");
  if (/<meta[^>]+name="robots"[^>]+noindex/i.test(html) && route !== "/404") { /* noindex のページも構造は検査する */ }
  const title = (html.match(/<title>([^<]*)<\/title>/) ?? [])[1]?.trim() ?? "";
  titles.set(title, (titles.get(title) ?? 0) + 1);
  const body = html.replace(/<script[\s\S]*?<\/script>/g, "");
  const problems = [];
  if (!title) problems.push("title なし");
  if (!/<meta[^>]+name="description"[^>]+content="[^"]+"/.test(html)) problems.push("description なし");
  const h1 = (body.match(/<h1[\s>]/g) ?? []).length;
  if (h1 !== 1) problems.push(`h1 が${h1}個`);
  if (!/<main[\s>]/.test(body)) problems.push("main なし");
  if (!/<html[^>]+lang="ja"/.test(html)) problems.push("lang なし");
  if (!/<a[^>]+href="#[^"]*"[^>]*>[^<]*(本文|メイン)/.test(body)) problems.push("スキップリンクなし");
  const imgsNoAlt = [...body.matchAll(/<img\b[^>]*>/g)].filter((m) => !/\balt="/.test(m[0])).length;
  if (imgsNoAlt) problems.push(`alt のない img ${imgsNoAlt}`);
  if (route !== "/" && !/aria-label="パンくず/.test(body)) problems.push("パンくずなし");
  pages.push({ route, title, problems });
}
const duplicateTitles = [...titles.entries()].filter(([t, n]) => t && n > 1);
const problemPages = pages.filter((p) => p.problems.length);
const byProblem = {};
for (const p of problemPages) for (const x of p.problems) { const k = x.replace(/\d+/g, "N"); byProblem[k] = (byProblem[k] ?? 0) + 1; }
const summary = {
  label,
  auditedAt: new Date().toISOString(),
  pages: pages.length,
  problemPages: problemPages.length,
  byProblem,
  duplicateTitleGroups: duplicateTitles.length,
  duplicateTitleExamples: duplicateTitles.slice(0, 10).map(([t, n]) => `${t}（${n}ページ）`),
};
mkdirSync("reports/ui-audit", { recursive: true });
writeFileSync(`reports/ui-audit/static-${label}.json`, JSON.stringify({ summary, problemPages: problemPages.slice(0, 300) }, null, 1) + "\n");
console.log(JSON.stringify(summary, null, 2));
