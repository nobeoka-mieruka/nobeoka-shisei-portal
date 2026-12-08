/**
 * 自動更新の安全性レビュー（2026-12-08）の追加修正の確認。
 * - sync-council-data.mjs：一覧に戻った資料は、自動で付けた消失の疑い（url-change-suspected・removed-confirmed-suspected）を
 *   解除する。人が確定した removed-confirmed は自動で戻さない
 * - run-archive-crawler.mjs：取得エラー・スキップ時に前回のハッシュを消さない
 * - 検索インデックスの件数情報（searchIndexMeta.json）を自動PRの対象パスに含める
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let n = 0;
const ok = (c, m) => {
  n += 1;
  assert.ok(c, m);
};
const sync = readFileSync("scripts/sync-council-data.mjs", "utf8");
const m = sync.match(/if \(existing && \[([^\]]+)\]\.includes\(existing\.status\)\) \{\s*existing\.status = "published";/);
ok(m, "復帰判定の条件がある");
const states = m[1].split(",").map((s) => s.trim().replace(/"/g, ""));
for (const s of ["url-change-suspected", "removed-confirmed-suspected"]) ok(states.includes(s), `${s} から published に戻す`);
ok(!states.includes("removed-confirmed"), "人が確定した removed-confirmed は自動で戻さない");
for (const s of ["url-change-suspected", "removed-confirmed-suspected"]) ok(sync.includes(`"${s}"`) && sync.includes(`status = "${s}"`), `${s} は実際に付く状態名`);

const crawler = readFileSync("scripts/run-archive-crawler.mjs", "utf8");
ok(/lastContentHash: result\.contentHash \?\? prev\?\.lastContentHash \?\? null/.test(crawler), "エラー・スキップ時も前回のハッシュを保持");

for (const f of ["update-council-documents", "civic-archive-sync"]) {
  const y = readFileSync(`.github/workflows/${f}.yml`, "utf8");
  ok(/src\/data\/searchIndex\.json\r?\n\s+src\/data\/searchIndexMeta\.json/.test(y), `${f}.yml：searchIndexMeta.json を対象パスに含める`);
}
console.log(`[test-autoupdate-followups] ${n} checks passed`);
