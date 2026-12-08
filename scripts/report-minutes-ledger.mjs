/**
 * 会議録の収録台帳（TASK-258）。会議録の本文は取得せず、既存のデータ（councilSessions.json の会期・会議日・
 * 公式会議録URL、billVotes.json の議案、generalQuestions.json の一般質問）だけから、年ごとの収録状況を集計する。
 *
 *   node scripts/report-minutes-ledger.mjs            # 表（Markdown）を表示
 *   node scripts/report-minutes-ledger.mjs --json     # JSON で出力
 *
 * 「台帳に無い会期」は「会議が無かった」ではなく「当サイトに未登録」と表示する。
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));
const arr = (d) => (Array.isArray(d) ? d : Object.values(d).find(Array.isArray));
const sessions = arr(read("src/data/councilSessions.json"));
const bills = arr(read("src/data/billVotes.json"));
const questions = arr(read("src/data/generalQuestions.json"));

const FIRST_YEAR = 2000; // 会議録検索システムの収録開始（平成12年の臨時会以降）
const thisYear = Math.max(...sessions.map((s) => s.year));

const rows = sessions
  .map((s) => {
    const days = s.meetingDays ?? [];
    return {
      id: s.id,
      year: s.year,
      title: s.title,
      sessionType: s.sessionType,
      startDate: s.startDate ?? null,
      endDate: s.endDate ?? null,
      meetingDays: days.length,
      meetingDaysWithOfficialMinutesUrl: days.filter((d) => d.minutesUrl).length,
      officialSessionUrl: s.officialSessionUrl ?? null,
      // 本文は取得していない（利用条件の照会中。TASK-257）
      bodyStored: false,
      bills: bills.filter((b) => b.sessionId === s.id).length,
      generalQuestions: questions.filter((q) => q.sessionName && s.title && q.sessionName.includes(s.title.replace(/^延岡市議会\s*/, ""))).length,
    };
  })
  .sort((a, b) => (a.startDate ?? a.id).localeCompare(b.startDate ?? b.id));

const byYear = [];
for (let y = thisYear; y >= FIRST_YEAR; y -= 1) {
  const rs = rows.filter((r) => r.year === y);
  byYear.push({
    year: y,
    sessions: rs.length,
    regular: rs.filter((r) => r.sessionType === "定例会").length,
    extraordinary: rs.filter((r) => r.sessionType === "臨時会").length,
    meetingDays: rs.reduce((a, r) => a + r.meetingDays, 0),
    withMinutesUrl: rs.reduce((a, r) => a + r.meetingDaysWithOfficialMinutesUrl, 0),
    bills: rs.reduce((a, r) => a + r.bills, 0),
  });
}

const summary = {
  sessions: rows.length,
  meetingDays: rows.reduce((a, r) => a + r.meetingDays, 0),
  meetingDaysWithOfficialMinutesUrl: rows.reduce((a, r) => a + r.meetingDaysWithOfficialMinutesUrl, 0),
  bodyStored: 0,
  yearsWithoutRegisteredSessions: byYear.filter((y) => y.sessions === 0).map((y) => y.year),
};

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ summary, byYear, sessions: rows }, null, 2));
} else {
  console.log(`# 会議録の収録台帳（既存データからの集計）\n`);
  console.log(`- 会期 ${summary.sessions}件・会議日 ${summary.meetingDays}日（公式会議録への直接リンクあり ${summary.meetingDaysWithOfficialMinutesUrl}日）`);
  console.log(`- 会議録本文の保存：${summary.bodyStored}件（利用条件の照会中のため取得していない）`);
  console.log(`- 当サイトに会期が未登録の年：${summary.yearsWithoutRegisteredSessions.join("、") || "なし"}（会議が無かったという意味ではない）\n`);
  console.log("| 年 | 会期（定例会／臨時会） | 会議日 | 会議録リンク | 議案 |");
  console.log("|---|---|---|---|---|");
  for (const y of byYear) console.log(`| ${y.year} | ${y.sessions}（${y.regular}／${y.extraordinary}） | ${y.meetingDays} | ${y.withMinutesUrl} | ${y.bills} |`);
}
