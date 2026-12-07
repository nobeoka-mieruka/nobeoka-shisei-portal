/**
 * 令和3・4年分の政治資金収支報告書のうち、本年の収入・支出のいずれかが0円でない報告書の
 * インターネットアーカイブ保存版URLを、年分を交互に並べた取得キュー（queue.txt）として出力する。
 * 出典は src/data/politicalFundReports.json の sourceUrl。保存元が宮崎県ホームページでないURLは除外する。
 *
 * 使い方：node scripts/pf-archive/build-queue.mjs <出力フォルダ>
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const outDir = process.argv[2];
if (!outDir) {
  console.error("使い方：node scripts/pf-archive/build-queue.mjs <出力フォルダ>");
  process.exit(1);
}
const reports = JSON.parse(readFileSync(join(root, "src/data/politicalFundReports.json"), "utf8"));
const ARCHIVE_RE = /^https:\/\/web\.archive\.org\/web\/\d+\/https:\/\/www\.pref\.miyazaki\.lg\.jp\//;
const nonzero = (fy) =>
  reports.filter((r) => r.fiscalYear === fy && !(r.totalIncome === 0 && r.totalExpenditure === 0) && ARCHIVE_RE.test(r.sourceUrl));
const r4 = nonzero("令和4年分");
const r3 = nonzero("令和3年分");
const lines = [];
for (let i = 0; i < Math.max(r4.length, r3.length); i++) {
  if (r4[i]) lines.push(`${r4[i].id} ${r4[i].sourceUrl}`);
  if (r3[i]) lines.push(`${r3[i].id} ${r3[i].sourceUrl}`);
}
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "queue.txt"), lines.join("\n") + "\n");
console.log(`queue.txt：${lines.length}件（令和4年分 ${r4.length}件・令和3年分 ${r3.length}件）`);
