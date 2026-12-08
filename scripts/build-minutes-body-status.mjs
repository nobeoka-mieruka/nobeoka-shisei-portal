/**
 * 会議録本文の取得状況（会議日ごとの発言数・討論数・採決の宣告数）を、公開用の件数データにまとめる（2026-12-08、TASK-258）。
 *
 * 入力：内部データのフォルダ（Git管理外。例：E:/nobeoka-gikai/.claude/minutes-raw）
 *   - speeches/<fileName>.jsonl … 会議録システムの「ダウンロード」機能で取得した本文を発言単位に分割したもの（機械抽出）
 *   - debates.jsonl / votes.jsonl … 討論・採決の宣告の機械抽出
 * 出力：src/data/minutesBodyStatus.json（件数だけ。本文・発言者名・抜粋は含めない）
 *
 * 本文の公開・全文検索は、会議録の二次利用の条件を確認するまで行わない（reports/minutes-body-2026-12-08.md）。
 * 使い方：node scripts/build-minutes-body-status.mjs <minutes-raw のフォルダ>
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const rawDir = process.argv[2];
if (!rawDir || !existsSync(join(rawDir, "speeches"))) {
  console.error("使い方: node scripts/build-minutes-body-status.mjs <minutes-raw のフォルダ>");
  process.exit(1);
}
const ledger = JSON.parse(readFileSync("src/data/minutesLedger.json", "utf8"));
const ledgerDays = new Set(ledger.sessions.flatMap((s) => s.meetingDays.map((d) => d.fileName)));
const readJsonl = (p) => (existsSync(p) ? readFileSync(p, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const debates = readJsonl(join(rawDir, "debates.jsonl"));
const votes = readJsonl(join(rawDir, "votes.jsonl"));
const countBy = (list, key) => list.reduce((m, x) => m.set(x[key], (m.get(x[key]) ?? 0) + 1), new Map());
const debatesByDay = countBy(debates, "meetingFileName");
const votesByDay = countBy(votes, "meetingId");
const days = {};
const agendaOnlyDays = [];
let speeches = 0;
for (const f of readdirSync(join(rawDir, "speeches")).filter((x) => x.endsWith(".jsonl")).sort()) {
  const fileName = f.replace(/\.jsonl$/, "");
  if (!ledgerDays.has(fileName)) continue;
  const list = readJsonl(join(rawDir, "speeches", f));
  // 公式の会議録システム上、議事日程だけで本文（発言）が無い日は、取得失敗と区別して記録する
  if (list.length === 0) {
    agendaOnlyDays.push(fileName);
    continue;
  }
  days[fileName] = {
    speechCount: list.length,
    debateCount: debatesByDay.get(fileName) ?? 0,
    voteStatementCount: votesByDay.get(fileName) ?? 0,
  };
  speeches += list.length;
}
const fetchLog = readJsonl(join(rawDir, "fetch-log.jsonl")).filter((l) => l.kind === "GetPerson" && l.status === 200);
const lastFetched = fetchLog.map((l) => l.at).sort().at(-1) ?? null;
const out = {
  note: "延岡市議会 会議録検索システムの本文を、管理者の判断（2026-12-08）により当サイト内部で取得し、発言単位に機械的に分割した結果の件数。本文・発言者名は公開データに含めない。発言数・討論数・採決の宣告数は機械抽出で、人による原本照合はしていない。",
  method: "会議録検索システムの「ダウンロード」機能で1会議日ずつ取得（逐次・5秒以上の間隔）。発言は「○役職（氏名君）」の行で区切る。討論は議長が「討論に入ります」と宣告してから「討論を終わります」と述べるまでの議員の発言。採決の宣告は議長の発言中の「起立全員」「起立多数」「異議なしと認め」「記名投票」等。",
  retrievedThrough: lastFetched ? lastFetched.slice(0, 10) : null,
  totals: { ledgerDays: ledgerDays.size, fetchedDays: Object.keys(days).length, agendaOnlyDays: agendaOnlyDays.length, speeches, debates: Object.values(days).reduce((a, d) => a + d.debateCount, 0) },
  agendaOnlyDays,
  days,
};
writeFileSync("src/data/minutesBodyStatus.json", JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out.totals));
