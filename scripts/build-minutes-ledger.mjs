/**
 * 会議録の収録台帳（src/data/minutesLedger.json、TASK-258）を作る。
 *
 * 入力：延岡市議会 会議録検索システムの会期・本会議日の一覧（scripts/discover-nobeoka-minutes.mjs の出力、
 *       年ごとの discovery-<年>.json）。会議録の**本文は取得していない**（利用条件の照会中。TASK-257）。
 * 出力：会期名・区分・回次・本会議日・公式会議録への直接リンク（ResultFrame.exe）・当サイトの会期ページとの対応。
 *
 * 当サイトの会期（councilSessions.json）との対応は、本会議日のファイル名（例 H301127A）が一致する場合だけ付ける
 * （名称や月の推測では結び付けない）。会期の期間（開会〜閉会）は一覧からは分からないため持たない。
 *
 *   node scripts/discover-nobeoka-minutes.mjs --year=2018 --from=2000-01-01 --output=<dir>/discovery-2018.json
 *   node scripts/build-minutes-ledger.mjs --input=<dir> [--retrieved-at=2026-12-08]
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
if (!args.input) throw new Error("--input=<discovery-*.json のあるフォルダ> を指定してください");
const retrievedAt = args["retrieved-at"] ?? new Date().toISOString().slice(0, 10);

const sessions = JSON.parse(readFileSync(join(root, "src/data/councilSessions.json"), "utf8"));
const siteByFile = new Map();
for (const s of sessions) for (const d of s.meetingDays ?? []) siteByFile.set(d.fileName, s.id);

const out = [];
const seenFiles = new Set();
for (let year = 2000; year <= 2100; year += 1) {
  const p = join(args.input, `discovery-${year}.json`);
  if (!existsSync(p)) continue;
  const d = JSON.parse(readFileSync(p, "utf8"));
  for (const s of d.sessions) {
    const days = s.meetingDays
      .filter((m) => /^[HR]\d{6}A$/.test(m.fileName) && /^\d{4}-\d{2}-\d{2}$/.test(m.date))
      .filter((m) => !seenFiles.has(m.fileName))
      .sort((a, b) => a.date.localeCompare(b.date));
    for (const m of days) seenFiles.add(m.fileName);
    if (days.length === 0) continue;
    const siteIds = [...new Set(days.map((m) => siteByFile.get(m.fileName)).filter(Boolean))];
    const numberMatch = s.sessionNumber?.match(/第\s*(\d+)\s*回/);
    const eraMatch = s.title.match(/^(平成|令和)\s*(\d+|元)年/);
    out.push({
      id: `${days[0].fileName.slice(0, 3)}-${numberMatch ? numberMatch[1].padStart(2, "0") : days[0].fileName.slice(3, 7)}`,
      title: s.title.replace(/\s+/g, " ").replace(/第\s+(\d)/, "第$1").trim(),
      eraYear: eraMatch ? `${eraMatch[1]}${eraMatch[2]}年` : null,
      year: Number(days[0].date.slice(0, 4)),
      sessionType: s.sessionType === "定例会" || s.sessionType === "臨時会" ? s.sessionType : null,
      sessionNumber: numberMatch ? `第${Number(numberMatch[1])}回` : null,
      firstMeetingDate: days[0].date,
      lastMeetingDate: days.at(-1).date,
      meetingDays: days.map((m) => ({
        fileName: m.fileName,
        date: m.date,
        label: m.label.replace(/\s+/g, ""),
        // 公式会議録のURLは fileName から組み立てる（src/lib/minutesLedger.ts の minutesUrlOf）
      })),
      // 当サイトに会期ページがある場合だけ（本会議日のファイル名が一致したもの）
      siteSessionId: siteIds.length === 1 ? siteIds[0] : null,
    });
  }
}
out.sort((a, b) => a.firstMeetingDate.localeCompare(b.firstMeetingDate));
const ids = new Set();
for (const s of out) {
  if (ids.has(s.id)) throw new Error(`id 重複：${s.id}`);
  ids.add(s.id);
}
const file = {
  description:
    "延岡市議会 会議録検索システムの会期・本会議日の一覧から作った収録台帳。会議録の本文は取得・保存していない（利用条件の照会中）。公式会議録へのリンクと、当サイトの会期ページとの対応（本会議日のファイル名が一致するものだけ）を持つ。",
  source: "https://www.kensakusystem.jp/nobeoka/",
  retrievedAt,
  bodyStored: false,
  sessions: out,
};
writeFileSync(join(root, "src/data/minutesLedger.json"), `${JSON.stringify(file, null, 2)}\n`);
console.log(
  `[build-minutes-ledger] 会期 ${out.length}件・本会議日 ${out.reduce((a, s) => a + s.meetingDays.length, 0)}日（当サイトの会期ページと対応 ${out.filter((s) => s.siteSessionId).length}件）`,
);
