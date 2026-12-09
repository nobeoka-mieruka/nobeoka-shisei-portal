/**
 * 会議録本文の取得状況（会議日ごとの発言数・討論数・採決の宣告数）を、公開用の件数データにまとめる（2026-12-08、TASK-258）。
 *
 * 入力：内部データのフォルダ（Git管理外。例：E:/nobeoka-gikai/.claude/minutes-raw）
 *   - speeches/<fileName>.jsonl … 会議録システムの「ダウンロード」機能で取得した本文を発言単位に分割したもの（機械抽出）
 *   - debates-v2.jsonl / vote-events-v2.jsonl / rollcalls-v2.json / bill-links-v2.json / audit-labels.json … 討論・採決の単位・記名投票・議案との照合・発言一覧との照合（機械抽出、2026-12-09 v2）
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
const debates = readJsonl(join(rawDir, "debates-v2.jsonl"));
// 採決の単位のうち、会期の決定・休会・付託の省略などの議事手続を除いたもの（議案数・個人別投票の数ではない）
const votes = readJsonl(join(rawDir, "vote-events-v2.jsonl")).filter((v) => !v.procedural);
const rollcalls = JSON.parse(readFileSync(join(rawDir, "rollcalls-v2.json"), "utf8"));
const billLinks = JSON.parse(readFileSync(join(rawDir, "bill-links-v2.json"), "utf8")).summary;
const labelCheck = JSON.parse(readFileSync(join(rawDir, "audit-labels.json"), "utf8"));
const verified = JSON.parse(readFileSync("src/data/councilDebateSpeeches.json", "utf8")).speeches;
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
    voteEventCount: votesByDay.get(fileName) ?? 0,
  };
  speeches += list.length;
}
const fetchLog = readJsonl(join(rawDir, "fetch-log.jsonl")).filter((l) => l.kind === "GetPerson" && l.status === 200);
const lastFetched = fetchLog.map((l) => l.at).sort().at(-1) ?? null;
const out = {
  note: "延岡市議会 会議録検索システムの本文を、管理者の判断（2026-12-08）により当サイト内部で取得し、発言単位に機械的に分割した結果の件数。本文・発言者名は公開データに含めない。発言数・討論数・採決の単位の数は機械抽出で、人による原本照合はしていない（討論のうち人が確認したものは councilDebateSpeeches.json の分だけ）。",
  method: "会議録検索システムの「ダウンロード」機能で1会議日ずつ取得（逐次・5秒以上の間隔）。発言は「○役職（氏名君）」の行で区切る。討論は議長が「討論に入ります」と宣告してから「討論を終わります」と述べるまでの議員の発言。採決の単位は、議長の「よって、〜可決されました」等の宣告1つを1件とし、会期の決定・休会・付託の省略などの議事手続を除いたもの（一括採決は1件。議案数や個人別の投票数ではない）。",
  retrievedThrough: lastFetched ? lastFetched.slice(0, 10) : null,
  totals: { ledgerDays: ledgerDays.size, fetchedDays: Object.keys(days).length, agendaOnlyDays: agendaOnlyDays.length, speeches, debates: Object.values(days).reduce((a, d) => a + d.debateCount, 0) },
  agendaOnlyDays,
  analysis: {
    note: "機械抽出による解析の件数（人による確認前）。個人別の賛否は、記名投票の会議録に氏名が記載されたものだけを対象とし、起立採決・異議なしの採決から個人別の賛否は作らない。討論の立場は人による確認前のため公開しない。",
    speakerListMatch: { speeches: labelCheck.total, matched: labelCheck.match },
    debates: { detected: debates.length, humanVerified: verified.length, humanVerifiedMatched: debates.filter((d) => verified.some((v) => v.sourceUrl.split("/").slice(-6, -4).join("/") === d.sourceUrl.split("/").slice(-6, -4).join("/"))).length },
    voteEvents: { substantive: votes.length, byMethod: Object.fromEntries(countBy(votes, "method")), byResult: Object.fromEntries(countBy(votes, "resultCategory")) },
    billLinks: { billsWithVotingDate: billLinks.inMinutesRange, linked: billLinks.linked, resultMatch: billLinks.resultMatch, methodMatch: billLinks.methodMatch },
    rollCalls: { count: rollcalls.length, individualVotes: rollcalls.reduce((a, r) => a + r.yes.length + r.no.length, 0) },
  },
  days,
};
writeFileSync("src/data/minutesBodyStatus.json", JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out.totals));
