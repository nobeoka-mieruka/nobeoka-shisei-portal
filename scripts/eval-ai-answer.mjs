#!/usr/bin/env node
/**
 * 生成AIによる出典付き回答（/api/answer）の評価。Workers AI のバインディングが有効な環境（本番またはプレビュー）に対して実行する。
 *
 *   node --experimental-strip-types scripts/eval-ai-answer.mjs --base=https://nobeoka-shisei-portal.pages.dev [--limit=20]
 *
 * サイト内検索と同じ searchEntries で上位8件の根拠を作り、画面の「根拠から要約する」と同じ形で送る。
 * 測るもの（すべて機械的に数える。AIの自己申告は使わない）：
 *   - 回答率：ok で回答が返った割合（unavailable・rejected・error を別に数える）
 *   - 出典一致率：回答中の [n] がすべて送った根拠の範囲内にある回答の割合
 *   - 数値一致率：回答中の数字がすべて根拠の本文・題名・日付に含まれる回答の割合（サーバーの検査を手元で再検査）
 *   - 応答時間：中央値と最大（キャッシュに当たった回答は別に数える）
 *   - 利用量の目安：入力・出力の文字数から推定したトークン数と Neurons（qwen3-30b-a3b-fp8 の公表単価で概算）
 * 回答の正確さ（内容が根拠に照らして正しいか）は自動では判定しない。結果ファイルの回答と根拠を人が読んで確認する。
 * 1回の実行は最大 --limit 問（既定20）。1日の上限（既定200回）と1時間あたりの上限（20回/IP）を超えないこと。
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { searchEntries } from "../src/lib/search.ts";
import { checkAnswer, numbersIn, ANSWER_MAX_EVIDENCE, ANSWER_EVIDENCE_BODY_CHARS } from "../src/lib/answerCore.ts";

const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => { const [k, ...v] = a.slice(2).split("="); return [k, v.join("=") || true]; }));
const base = String(opt.base ?? "").replace(/\/$/, "");
if (!/^https:\/\//.test(base)) { console.error("--base=https://... を指定してください"); process.exit(2); }
const limit = Math.min(Number(opt.limit ?? 20), 20);

const QUESTIONS = [
  "令和7年度の一般会計の予算額は",
  "議員の報酬の月額はいくら",
  "延岡市の市長は誰",
  "令和6年12月定例会で可決された議案",
  "指定管理者の指定の議案",
  "政治資金収支報告書の繰越額",
  "延岡市議会の定数は",
  "市長の公約の進捗",
  "一般質問で防災について質問した議員",
  "延岡市の人口",
  "期末手当を含む議員の年収",
  "令和5年の市議会議員選挙の投票率",
  "財政力指数",
  "議案の賛否が分かれた議案",
  "政務活動費",
  "市役所の窓口で住民票を取るには",
  "子育て支援の議案",
  "延岡市の市債残高",
  "副市長の選任の同意",
  "請願の結果",
];

const entries = JSON.parse(readFileSync("src/data/searchIndex.json", "utf8"));
// 公開の本文ファイル（*.body.json）を読み込み、画面と同じく本文を根拠に含める
const bodies = {};
for (const f of ["bill", "council-document", "finance", "former-member"]) {
  try { Object.assign(bodies, JSON.parse(readFileSync(`public/search-index/${f}.body.json`, "utf8"))); } catch { /* 無い種類は飛ばす */ }
}

const rows = [];
for (const question of QUESTIONS.slice(0, limit)) {
  const results = searchEntries(entries, question).slice(0, ANSWER_MAX_EVIDENCE);
  const evidence = results.map((r) => ({
    id: r.entry.id,
    title: r.entry.title ?? "",
    description: r.entry.description ?? "",
    date: r.entry.date ?? "",
    body: String(r.entry.content ?? bodies[r.entry.id] ?? "").slice(0, ANSWER_EVIDENCE_BODY_CHARS * 2),
    url: r.entry.url,
  }));
  if (evidence.length === 0) { rows.push({ question, status: "no-evidence" }); continue; }
  const t0 = Date.now();
  let p;
  try {
    const res = await fetch(`${base}/api/answer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question, evidence }) });
    p = await res.json();
  } catch (e) { p = { ok: false, status: "error", message: String(e) }; }
  const ms = Date.now() - t0;
  const row = { question, status: p.ok ? "ok" : p.status ?? "error", ms, cached: !!p.cached, evidenceCount: evidence.length, answer: p.answer ?? null, message: p.ok ? null : p.message ?? null, evidence: evidence.map((e) => ({ id: e.id, title: e.title, url: e.url })) };
  if (p.ok && p.answer) {
    const chk = checkAnswer(p.answer, evidence);
    row.citationsInRange = chk.citations.length > 0 && chk.citations.every((n) => n >= 1 && n <= evidence.length);
    row.numbersMatch = chk.ok;
    row.numbers = numbersIn(p.answer);
    const inChars = JSON.stringify(evidence).length + question.length + 600;
    row.estTokens = { input: Math.round(inChars / 1.5), output: Math.round(p.answer.length / 1.5) };
  }
  rows.push(row);
  console.log(`${row.status}\t${ms}ms\t${question}`);
}

const ok = rows.filter((r) => r.status === "ok");
const fresh = ok.filter((r) => !r.cached).map((r) => r.ms).sort((a, b) => a - b);
const pct = (n, d) => (d === 0 ? null : Math.round((n / d) * 1000) / 10);
const inTok = ok.reduce((s, r) => s + (r.estTokens?.input ?? 0), 0);
const outTok = ok.reduce((s, r) => s + (r.estTokens?.output ?? 0), 0);
const summary = {
  evaluatedAt: new Date().toISOString(),
  base,
  questions: rows.length,
  byStatus: rows.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {}),
  answerRate: pct(ok.length, rows.length),
  citationMatchRate: pct(ok.filter((r) => r.citationsInRange).length, ok.length),
  numberMatchRate: pct(ok.filter((r) => r.numbersMatch).length, ok.length),
  latencyMs: { median: fresh.length ? fresh[Math.floor(fresh.length / 2)] : null, max: fresh.length ? fresh[fresh.length - 1] : null, cachedHits: ok.length - fresh.length },
  // qwen3-30b-a3b-fp8：入力 4,625 / 出力 30,475 Neurons（100万トークンあたり、Cloudflare 公表値）。推定トークン数による概算
  estimatedNeurons: Math.round((inTok * 4625 + outTok * 30475) / 1e6),
  accuracyNote: "回答内容の正確さは自動判定していない。rows の answer と evidence を人が読んで確認する（AIによる確認を人による確認として扱わない）",
};
mkdirSync("reports", { recursive: true });
const out = `reports/ai-answer-eval-${summary.evaluatedAt.slice(0, 10)}.json`;
writeFileSync(out, JSON.stringify({ summary, rows }, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
console.log(`[eval-ai-answer] ${out}`);
