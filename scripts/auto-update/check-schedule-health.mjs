// 定期実行（GitHub Actions の schedule）の遅延・未実行・失敗を集計する（読むだけ。再実行はしない）。
//
// GitHub の schedule は数時間遅れることがあり、遅れだけを理由に同じ処理を繰り返し起動してはならない。
// このスクリプトは、予定時刻と実際の開始時刻の差・最終成功日時・未実行・連続失敗を記録し、
// 同期処理（sync-council-data）の「120時間間隔による巡回スキップ」を失敗と区別する。
//
// 使い方：node scripts/auto-update/check-schedule-health.mjs [--now 2026-12-09T06:00:00Z]
// 出力：reports/schedule-health.json と reports/schedule-health.md
// 必要：gh CLI（GH_TOKEN または gh auth）。認証情報は出力しない。
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const nowArg = process.argv.indexOf("--now");
const now = nowArg > 0 ? new Date(process.argv[nowArg + 1]) : new Date();
const DELAY_WARN_H = 6; // GitHub の schedule の遅れとして通常見られる範囲を超えたら注意
const MISSED_H = 36; // 予定時刻からこれだけ過ぎても実行が無ければ未実行

const WORKFLOWS = [
  { file: "sync-council-data.yml", label: "市議会データの同期（03:30 JST）", gateStep: "Classify fetch errors and structure changes (重要度判定)" },
  { file: "update-council-documents.yml", label: "議会資料の更新（06:00 JST）" },
  { file: "auto-update-dryrun.yml", label: "自動更新の dry-run 監査（18:00 JST）" },
  { file: "civic-archive-sync.yml", label: "市政アーカイブの巡回（04:00 JST）" },
];

const gh = (args) => JSON.parse(execFileSync("gh", args, { cwd: ROOT, encoding: "utf8" }));
const cronOf = (file) => {
  const m = readFileSync(join(ROOT, ".github/workflows", file), "utf8").match(/cron:\s*"([^"]+)"/);
  return m ? m[1] : null;
};
/** "M H * * *" の毎日の予定時刻のうち、t 以前で最も新しいもの（UTC） */
function lastSlot(cron, t) {
  const [mi, h] = cron.split(/\s+/).map(Number);
  const d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), h, mi));
  if (d > t) d.setUTCDate(d.getUTCDate() - 1);
  return d;
}
const hours = (a, b) => Math.round(((a - b) / 3600000) * 10) / 10;

const rows = [];
for (const w of WORKFLOWS) {
  const cron = cronOf(w.file);
  let runs = [];
  try {
    runs = gh(["run", "list", "--workflow", w.file, "--event", "schedule", "--limit", "10", "--json", "databaseId,status,conclusion,createdAt,headSha"]);
  } catch {
    rows.push({ ...w, cron, state: "UNKNOWN", note: "実行履歴を取得できませんでした" });
    continue;
  }
  const slot = cron ? lastSlot(cron, now) : null;
  const latest = runs[0] ?? null;
  const lastSuccess = runs.find((r) => r.conclusion === "success") ?? null;
  let consecutiveFailures = 0;
  for (const r of runs) { if (r.conclusion === "failure") consecutiveFailures++; else if (r.status === "completed") break; }
  // 最新の予定時刻に対応する実行（予定時刻以降に開始したもの）
  const forSlot = slot ? runs.filter((r) => new Date(r.createdAt) >= slot).at(-1) ?? null : null;
  const delayH = forSlot && slot ? hours(new Date(forSlot.createdAt), slot) : null;
  let state = "OK";
  let note = "";
  if (!forSlot) {
    const waited = slot ? hours(now, slot) : null;
    state = waited !== null && waited >= MISSED_H ? "MISSED" : "WAITING";
    note = `最新の予定時刻（${slot?.toISOString()}）の実行はまだありません（経過 ${waited}時間）`;
  } else if (forSlot.status !== "completed") {
    state = "RUNNING";
  } else if (forSlot.conclusion === "failure") {
    state = "FAILED";
  } else if (delayH !== null && delayH > DELAY_WARN_H) {
    state = "DELAYED";
    note = `予定時刻から ${delayH}時間遅れて開始（GitHub の schedule の遅れ。再起動は不要）`;
  }
  // 同期処理：120時間間隔のゲートで巡回をしなかった実行は、失敗ではなく「巡回スキップ」
  if (w.gateStep && forSlot?.conclusion === "success") {
    try {
      const jobs = gh(["run", "view", String(forSlot.databaseId), "--json", "jobs"]).jobs;
      const step = jobs.flatMap((j) => j.steps).find((s) => s.name === w.gateStep);
      if (step && step.conclusion === "skipped") note = (note ? note + "／" : "") + "前回の正常な巡回から120時間未満のため巡回をスキップ（設計どおり。失敗ではない）";
    } catch { /* 詳細を取れなくても判定は変えない */ }
  }
  rows.push({
    ...w,
    cron,
    expectedAt: slot?.toISOString() ?? null,
    startedAt: forSlot?.createdAt ?? null,
    delayHours: delayH,
    latestConclusion: latest?.conclusion ?? null,
    lastSuccessAt: lastSuccess?.createdAt ?? null,
    consecutiveFailures,
    headSha: forSlot?.headSha?.slice(0, 8) ?? null,
    state,
    note,
  });
}

const out = { checkedAt: now.toISOString(), thresholds: { delayWarnHours: DELAY_WARN_H, missedHours: MISSED_H }, rows };
writeFileSync(join(ROOT, "reports/schedule-health.json"), JSON.stringify(out, null, 1) + "\n");
const md = [
  `# 定期実行の状況（${now.toISOString()}）`,
  "",
  "読むだけの集計（scripts/auto-update/check-schedule-health.mjs）。GitHub の schedule は数時間遅れることがあるため、遅れだけを理由に再起動しない。未実行（MISSED）や連続失敗（FAILED）のときだけ、原因を確認してから手動で1回だけ再実行する（gh workflow run <file>）。同時実行は各ワークフローの concurrency で防いでいる。",
  "",
  "| 処理 | 予定（UTC） | 開始 | 遅れ | 最新の結果 | 最終成功 | 連続失敗 | 状態 | メモ |",
  "|---|---|---|---|---|---|---|---|---|",
  ...rows.map((r) => `| ${r.label} | ${r.expectedAt ?? "-"} | ${r.startedAt ?? "-"} | ${r.delayHours ?? "-"}h | ${r.latestConclusion ?? "-"} | ${r.lastSuccessAt ?? "-"} | ${r.consecutiveFailures ?? "-"} | ${r.state} | ${r.note ?? ""} |`),
];
writeFileSync(join(ROOT, "reports/schedule-health.md"), md.join("\n") + "\n");
console.log(rows.map((r) => `${r.state.padEnd(8)} ${r.file} 遅れ${r.delayHours ?? "-"}h ${r.note ?? ""}`).join("\n"));
