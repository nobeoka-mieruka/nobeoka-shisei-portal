#!/usr/bin/env node
/**
 * 検索改善用の質問（独立評価には使わない）。scripts/ai-eval/questions-improve.json
 * 独立評価（questions-holdout*.json）とは別の言い回し・乱数で作り、規則の調整はこの質問の結果だけを見て行う。
 * 重点：会期・歴代市長・政治資金。
 */
import { readFileSync, writeFileSync } from "node:fs";

const entries = JSON.parse(readFileSync("src/data/searchIndex.json", "utf8"));
let seed = 424242;
const rand = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rand() * a.length)];
const byType = (t) => entries.filter((e) => e.type === t);
const strip = (s) => String(s ?? "").replace(/（[^）]*）$/, "").trim();
const toSeireki = (title) => {
  const m = title.match(/(令和|平成)(元|\d+)年/);
  if (!m) return null;
  return (m[1] === "令和" ? 2018 : 1988) + (m[2] === "元" ? 1 : Number(m[2]));
};
const out = [];
const add = (category, q, target) => out.push({ id: `i${String(out.length + 1).padStart(3, "0")}`, category, question: q, target });
for (const e of byType("session")) {
  const y = toSeireki(e.title);
  const month = e.title.match(/(\d+)月/)?.[1];
  const kind = /臨時会/.test(e.title) ? "臨時会" : "定例会";
  add("session", pick([`${e.title}の日程を知りたい`, `${e.title}はいつからいつまで`, `${y}年${month}月の${kind}の会期`, `${e.title}で何が審議されたか`]), e.id);
}
for (const e of byType("mayor")) {
  const name = strip(e.title);
  add("mayor", pick([`${name}元市長の経歴`, `${name.replace(/\s/g, "")}はいつ市長だったか`, `${name}市長の在任期間を教えて`, `延岡市長だった${name.replace(/\s/g, "")}について`]), e.id);
}
for (const e of byType("political-fund").filter((x) => !/^company-/.test(x.id))) {
  const org = e.title.replace(/（政治資金収支報告書）$/, "");
  const pol = e.description.match(/関連する政治家：([^（]+)（/)?.[1];
  add("political-fund", pick([`${org}の政治資金`, pol ? `${pol.replace(/\s/g, "")}の後援会の収支報告書` : `${org}の収支`, `${org}の収入と支出を知りたい`, pol ? `${pol}議員の政治団体はどこ` : `${org}はどんな団体`]), e.id);
}
writeFileSync("scripts/ai-eval/questions-improve.json", JSON.stringify({ note: "検索改善用（独立評価には使わない）。scripts/build-ai-eval-improve.mjs で生成。", count: out.length, questions: out }, null, 1) + "\n");
console.log(out.length);
