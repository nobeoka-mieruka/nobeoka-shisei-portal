#!/usr/bin/env node
/**
 * 検索改善用の質問・第2版（議案・市長公約）。scripts/ai-eval/questions-improve2.json
 * 独立評価（questions-holdout2.json）とは別の言い回し・乱数で作る。規則の調整はこの質問の結果だけを見て行う。
 */
import { readFileSync, writeFileSync } from "node:fs";

const entries = JSON.parse(readFileSync("src/data/searchIndex.json", "utf8"));
let seed = 31337;
const rand = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rand() * a.length)];
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const out = [];
const add = (category, q, target) => out.push({ id: `j${String(out.length + 1).padStart(3, "0")}`, category, question: q, target });
const bills = shuffle(entries.filter((e) => e.type === "bill" && /／/.test(e.description))).slice(0, 80);
for (const e of bills) {
  const no = e.description.split("／")[0];
  const y = e.date?.slice(0, 4);
  add("bill", pick([`${e.title}の議決結果`, `${y}年の${no}`, `${e.title}は可決した？`, `${no}（${y}年）${e.title}`]), e.id);
}
for (const e of entries.filter((e) => e.type === "promise")) {
  add("promise", pick([`${e.title.slice(0, 25)}の進捗`, `公約 ${e.title.slice(0, 20)}`, `市長の公約で${e.title.slice(0, 18)}はどうなった`]), e.id);
}
writeFileSync("scripts/ai-eval/questions-improve2.json", JSON.stringify({ note: "検索改善用・第2版（独立評価には使わない）。scripts/build-ai-eval-improve2.mjs で生成。", count: out.length, questions: out }, null, 1) + "\n");
console.log(out.length);
