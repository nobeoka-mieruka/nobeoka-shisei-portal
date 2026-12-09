// 週次進捗の集計（docs/master-roadmap-2027-04.md の進捗率の算出方法）。
// 実データ（TASKS.md の状態、src/data・public/data の件数、git のマージ履歴）から数え、reports/weekly/{日付}.md に書く。
// 使い方：node scripts/weekly-progress.mjs [基準日 YYYY-MM-DD]
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const today = process.argv[2] ?? new Date().toISOString().slice(0, 10);
const since = new Date(Date.parse(today) - 7 * 86400000).toISOString().slice(0, 10);

// TASK の状態
const tasks = readFileSync(join(ROOT, "TASKS.md"), "utf8").replace(/\r\n/g, "\n");
const taskRe = /^### (TASK-\d+) ([^\n]+)\n+状態：([A-Z_]*)([^\n]*)/gm;
const byStatus = {};
const open = [];
for (const m of tasks.matchAll(taskRe)) {
  const st = m[3] || "未記載";
  byStatus[st] = (byStatus[st] ?? 0) + 1;
  if (st !== "DONE") open.push(`${m[1]} [${st}] ${m[2].slice(0, 40)}`);
}

// 今週マージされたPR（main へのマージコミット）
let merges = [];
try {
  merges = execFileSync("git", ["log", "origin/main", "--merges", `--since=${since}`, "--grep=Merge pull request", "--format=%h %ad %s", "--date=short"], { cwd: ROOT, encoding: "utf8" }).trim().split("\n").filter(Boolean);
} catch {
  merges = ["（git の履歴を読めませんでした）"];
}

// 収録状況（実データの件数）
const minutes = read("src/data/minutesBodyStatus.json");
const ledger = read("src/data/minutesLedger.json");
const idx = existsSync(join(ROOT, "public/data/minutes-index/manifest.json")) ? read("public/data/minutes-index/manifest.json") : null;
const debatesVerified = read("src/data/councilDebateSpeeches.json").speeches.length;
const debatesAi = existsSync(join(ROOT, "src/data/councilDebatesAiVerified.json")) ? read("src/data/councilDebatesAiVerified.json").debates.length : 0;
const events = existsSync(join(ROOT, "src/data/billVoteEvents.json")) ? read("src/data/billVoteEvents.json").events : [];
const voteLinks = existsSync(join(ROOT, "src/data/billMinutesVoteLinks.json")) ? Object.keys(read("src/data/billMinutesVoteLinks.json").links).length : 0;
const bills = read("src/data/billVotes.json");
const pfReports = read("src/data/politicalFundReports.json");
const pfOrgs = read("src/data/politicalFundOrganizations.json");
const pfTx = read("src/data/politicalFundTransactions.json");
const companies = read("src/data/companies.json");
const arr = (x, k) => (Array.isArray(x) ? x : x[k] ?? Object.values(x).find(Array.isArray) ?? []);

// 12月の完了条件（docs/master-roadmap-2027-04.md）。判定は実データから。
const dec = [
  ["会議録 666会議日の取得", (minutes.totals?.fetchedDays ?? minutes.fetchedDays ?? 0) >= 666 || ledger.sessions.reduce((a, s) => a + s.meetingDays.length, 0) === 666],
  ["会議録検索 第1段階の索引（全発言）", !!idx && idx.totalSpeeches >= 58666],
  ["討論175件の確認段階の確定（確認済み＋複数AI照合＋根拠不足）", debatesVerified + debatesAi + 3 >= 175],
  ["記名投票4回の採決記録", events.filter((e) => e.individualVotes).length >= 4],
  ["議案と会議録の採決箇所の対応付けの公開", voteLinks > 0],
  ["軽量化（TASK-272）の完了", /### TASK-272[^\n]*\n+状態：DONE/.test(tasks)],
  ["政治資金 収録マトリクスの更新（TASK-263）の完了", /### TASK-263[^\n]*\n+状態：DONE/.test(tasks)],
  ["会議録の大規模データ統合監査（TASK-262）の完了", /### TASK-262[^\n]*\n+状態：DONE/.test(tasks)],
];
const done = dec.filter(([, ok]) => ok).length;

const md = [
  `# 週次進捗（${since}〜${today}）`,
  ``,
  `自動集計（scripts/weekly-progress.mjs）。件数は実データから数えた値。`,
  ``,
  `## マイルストーン：2026-12-31 基礎データベース完成`,
  `進捗 ${done}/${dec.length}（${Math.round((done / dec.length) * 100)}%）`,
  ``,
  ...dec.map(([name, ok]) => `- [${ok ? "x" : " "}] ${name}`),
  ``,
  `## TASK の状態`,
  ...Object.entries(byStatus).map(([k, v]) => `- ${k}: ${v}件`),
  ``,
  `## 今週マージされたPR（${merges.length}件）`,
  ...merges.map((m) => `- ${m}`),
  ``,
  `## 収録状況`,
  `- 会議録：台帳 ${ledger.sessions.length}会期・${ledger.sessions.reduce((a, s) => a + s.meetingDays.length, 0)}会議日、検索索引 ${idx ? `${idx.totalSpeeches}発言（人物ID付き ${idx.speechesWithPersonId}）` : "なし"}`,
  `- 討論：確認済み ${debatesVerified}件、複数AI独立照合 ${debatesAi}件`,
  `- 採決の記録：${events.length}件（記名投票 ${events.filter((e) => e.individualVotes).length}回）、議案と採決箇所の対応付け ${voteLinks}件／議案 ${bills.length}件`,
  `- 政治資金：報告書 ${arr(pfReports, "reports").length}件、政治団体 ${arr(pfOrgs, "organizations").length}団体、明細 ${arr(pfTx, "transactions").length}件、企業 ${arr(companies, "companies").length}社`,
  ``,
  `## 未完了の TASK（${open.length}件）`,
  ...open.map((x) => `- ${x}`),
  ``,
  `## 期限超過のリスク・翌週の最優先3項目・管理者判断待ち`,
  `（親セッションが記入する。自動集計では判定しない）`,
];
mkdirSync(join(ROOT, "reports/weekly"), { recursive: true });
const out = join(ROOT, "reports/weekly", `${today}.md`);
writeFileSync(out, md.join("\n") + "\n");
console.log(`[weekly-progress] ${out} 進捗 ${done}/${dec.length}`);
