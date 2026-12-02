// p301-303-measure-perf.mjs の出力JSONから、改善前後の比較表（Markdown）を作る。
// 使い方: node p301-303-make-table.mjs <perf.json>
import { readFileSync } from "node:fs";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const cols = [
  ["fcp", "FCP"],
  ["lcp", "LCP"],
  ["cls", "CLS"],
  ["dcl", "DCL"],
  ["load", "load"],
  ["pageChunkStartMs", "ページチャンク取得開始"],
  ["jsDoneMs", "JS取得完了"],
  ["tbt", "TBT近似"],
  ["scriptMs", "JS実行"],
  ["longFrameMs", "長いフレーム計"],
  ["transferKB", "転送KB"],
  ["jsTransferKB", "JS転送KB"],
  ["fontTransferKB", "フォント転送KB"],
  ["errors", "エラー"],
];
console.log(`| ページ | 幅 | 版 | ${cols.map((c) => c[1]).join(" | ")} |`);
console.log(`|---|---|---|${cols.map(() => "---").join("|")}|`);
for (const r of d.results) {
  console.log(`| ${r.page} | ${r.viewport.split("x")[0]} | ${r.label} | ${cols.map(([k]) => r.median[k]).join(" | ")} |`);
}
