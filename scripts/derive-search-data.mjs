#!/usr/bin/env node
/**
 * 検索・AI回答用の派生データを、正しい順序で生成し直す。
 *   1. サイト内検索インデックス（src/data/searchIndex.json・searchIndexMeta.json、public/search-index/）
 *   2. 検索対象の収録状況（src/data/searchCoverage.json）
 *   3. AI回答の根拠の指紋（public/data/answer-evidence.json）— 1 の検索インデックスから作るので必ず最後
 * 政治資金・議案などのデータを変更したら、コミット前に `npm run data:derive` を実行する。
 * `--check` を付けると、生成し直した結果がコミット済みの内容と違う場合に失敗する（CI 用）。
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const FILES = ["src/data/searchIndex.json", "src/data/searchIndexMeta.json", "src/data/searchCoverage.json", "public/data/answer-evidence.json"];
// 生成日など、内容と無関係に変わる項目は比較から除く
const IGNORE_KEYS = { "src/data/searchCoverage.json": ["generatedAt"] };

function normalized(path) {
  let text;
  try { text = readFileSync(path, "utf8"); } catch { return null; }
  const ignore = IGNORE_KEYS[path];
  if (!ignore) return text.replace(/\r\n/g, "\n");
  const data = JSON.parse(text);
  for (const k of ignore) delete data[k];
  return JSON.stringify(data);
}

const check = process.argv.includes("--check");
const before = check ? Object.fromEntries(FILES.map((f) => [f, normalized(f)])) : null;
const steps = [
  ["scripts/generate-search-index.mjs"],
  ["scripts/build-search-coverage.mjs"],
  ["--experimental-strip-types", "scripts/build-answer-evidence.mjs"],
];
for (const args of steps) execFileSync(process.execPath, args, { stdio: ["ignore", "ignore", "inherit"] });

if (check) {
  const stale = FILES.filter((f) => normalized(f) !== before[f]);
  if (stale.length > 0) {
    console.error("[derive-search-data] コミットされた派生データが古くなっています（元データの変更後に生成し直していません）:");
    for (const f of stale) console.error(`  - ${f}`);
    console.error("  対処：`npm run data:derive` を実行し、上のファイルをコミットしてください。古い根拠の指紋のまま公開しないための検査です。");
    process.exit(1);
  }
  console.log(`[derive-search-data] 派生データは最新です（${FILES.length}ファイル）`);
} else {
  console.log("[derive-search-data] 検索インデックス → 収録状況 → 根拠の指紋 の順に生成しました");
}
