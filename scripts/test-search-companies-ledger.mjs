/**
 * サイト内検索での企業・会議録の収録台帳（2026-12-08、TASK-244・258・266）。
 * 本番の /search と同じ分割索引（public/search-index/）と検索関数で、企業名・法人番号・旧商号・
 * 会期名で見つかること、台帳は「本文は検索できない」と明記していることを確かめる。
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const readJson = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
execFileSync(process.execPath, [join(ROOT, "scripts/generate-search-index.mjs")], { stdio: "ignore" });
const { searchEntries } = await import("../src/lib/search.ts");
const manifest = readJson("public/search-index/manifest.json");
const index = [];
for (const f of manifest.files) {
  const bodies = f.bodyFile ? readJson(`public/search-index/${f.bodyFile}`) : {};
  for (const e of readJson(`public/search-index/${f.file}`)) index.push(bodies[e.id] ? { ...e, content: bodies[e.id] } : e);
}
const top = (q, n = 5) => searchEntries(index, q).slice(0, n).map((r) => r.entry.url);
let n = 0;
const ok = (c, m) => {
  n += 1;
  assert.ok(c, m);
};

const companies = readJson("src/data/companies.json").companies;
ok(index.filter((e) => e.url.startsWith("/companies/")).length === companies.length, "企業マスターの全社が索引にある");
ok(top("河野印刷").includes("/companies/co-005"), "企業名（法人格なし）で見つかる");
ok(top("3350002011916").includes("/companies/co-005"), "法人番号で見つかる");
ok(top("合資会社山本建装").some((u) => u.startsWith("/companies/")), "旧商号で見つかる");
const ledgerYears = new Set(readJson("src/data/minutesLedger.json").sessions.map((s) => s.year));
const ledgerEntries = index.filter((e) => e.url.startsWith("/council-minutes#year-"));
ok(ledgerEntries.length === ledgerYears.size, "台帳は年ごとに1件");
ok(ledgerEntries.every((e) => e.description.includes("本文は当サイトでは検索できません")), "台帳は本文を検索できないことを明記");
ok(top("平成30年 臨時会", 10).includes("/council-minutes#year-2018"), "年と会期の区分で台帳が見つかる");
console.log(`[test-search-companies-ledger] ${n} checks passed`);
