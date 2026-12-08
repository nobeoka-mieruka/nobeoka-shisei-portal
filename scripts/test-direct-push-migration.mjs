#!/usr/bin/env node
/**
 * 2026-12-04：自動更新ワークフローの「main への直接push」を廃止し、自動PRへ移行したことの回帰テスト。
 *
 * 【背景】
 * update-council-documents.yml（日次）と civic-archive-sync.yml（BLOCKED監視）は、差分があると
 * main へ直接 commit・push していた。この経路では npm test が走らないため、2026-12-03 の自動コミット
 * （ef083dde）で main が npm test 失敗の状態になった。現在は両方とも、sync-council-data.yml と同じ
 * 自動PR方式（固定botブランチ・1本のPRへ集約・書き込み権限はPR作成ジョブだけ・PR checks で npm test）。
 *
 * 【このテストが守るルール】（静的検査。GitHubへは接続しない）
 *  A. どのワークフロー・自動PRスクリプトも main へ push しない。
 *  B. どのワークフロー・自動PRスクリプトも自動マージ・自動承認をしない（gh pr merge / gh pr review / --auto）。
 *  C. 書き込み権限（contents/pull-requests/actions: write）はPR作成ジョブだけにあり、そのジョブは
 *     BOT_PULL_REQUESTS_ENABLED で保護され、npm ci 等を実行しない。npm を実行するジョブは
 *     persist-credentials: false でトークンを残さない（移行した2本）。
 *  D. 移行した2本は固定botブランチ・共通スクリプト（data-pr.mjs・apply-data-pr.sh）・PR checks 起動・履歴記録を使う。
 *  E. 「実質的な変更」の判定（確認日時・試行回数だけの変化ではPRを作らない）が期待どおりに動く。
 *  F. package.json の test にこのテストが含まれている。
 *
 * Windows（core.autocrlf=true）でも同じ結果になるよう、読み込んだ文字列の \r\n は \n へ揃える。
 */
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  classifyChanges,
  decideDataPrAction,
  isSubstantive,
  normalizeForComparison,
} from "./auto-update/bot-pr/data-pr.mjs";

const WORKFLOW_DIR = ".github/workflows";
const BOT_PR_DIR = "scripts/auto-update/bot-pr";
const OPT_IN = "vars.BOT_PULL_REQUESTS_ENABLED == 'true'";
const MIGRATED = {
  "update-council-documents.yml": { branch: "bot/update-council-documents", crawlJob: "update", artifact: "update-council-documents-pr-payload" },
  "civic-archive-sync.yml": { branch: "bot/civic-archive-sync", crawlJob: "crawl", artifact: "civic-archive-sync-pr-payload" },
};

let checks = 0;
let failures = 0;
function ok(label, condition, detail) {
  checks++;
  if (!condition) {
    failures++;
    console.error(`  [FAIL] ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

const read = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const stripComments = (text) =>
  text
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");

/** トップレベル（jobs: より前）と、ジョブごとの本文（コメント行を除く）に分ける。 */
function splitJobs(text) {
  const lines = text.split("\n");
  const jobsLine = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  const topLevel = stripComments(lines.slice(0, jobsLine).join("\n"));
  const jobs = {};
  let current = null;
  for (const line of lines.slice(jobsLine + 1)) {
    const m = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (m) {
      current = m[1];
      jobs[current] = [];
    } else if (current) {
      jobs[current].push(line);
    }
  }
  return { topLevel, jobs: Object.fromEntries(Object.entries(jobs).map(([k, v]) => [k, stripComments(v.join("\n"))])) };
}

const PUSH_TO_MAIN = /git\s+push\b[^\n]*(HEAD:main\b|HEAD:refs\/heads\/main\b|:refs\/heads\/main\b|\sorigin\s+main\b|\sorigin\s+["']?refs\/heads\/main\b)/;
const AUTO_MERGE = /gh\s+pr\s+merge|gh\s+pr\s+[^\n]*--auto\b|enable-?auto-?merge|gh\s+pr\s+review|reviews[^\n]*APPROVE/i;
const WRITE_PERMISSION = /^\s+(contents|pull-requests|actions|issues|packages|deployments|statuses|checks):\s*write\b/m;

console.log("[test-direct-push-migration] 開始");

/* ---------------------------------------------------------------- A・B：全ワークフロー＋自動PRスクリプト */
const workflowFiles = readdirSync(WORKFLOW_DIR).filter((f) => /\.ya?ml$/.test(f));
ok("ワークフローファイルが見つかる", workflowFiles.length >= 5);
for (const file of workflowFiles) {
  const code = stripComments(read(join(WORKFLOW_DIR, file)));
  ok(`${file}: main へ直接pushしない`, !PUSH_TO_MAIN.test(code), code.match(PUSH_TO_MAIN)?.[0]);
  ok(`${file}: 自動マージ・自動承認をしない`, !AUTO_MERGE.test(code), code.match(AUTO_MERGE)?.[0]);
  ok(`${file}: git push に --force / -f を使わない`, !/git push[^\n]*(--force|\s-f(\s|$))/.test(code));
  ok(`${file}: permissions: write-all を使わない`, !/write-all/.test(code));
}
const botScripts = readdirSync(BOT_PR_DIR).filter((f) => /\.(sh|mjs)$/.test(f));
ok("自動PRスクリプトが見つかる", botScripts.includes("apply-data-pr.sh") && botScripts.includes("data-pr.mjs"));
for (const file of botScripts) {
  const code = read(join(BOT_PR_DIR, file))
    .split("\n")
    .filter((l) => !/^\s*(#|\*|\/\/)/.test(l))
    .join("\n");
  ok(`${BOT_PR_DIR}/${file}: main へpushしない`, !PUSH_TO_MAIN.test(code), code.match(PUSH_TO_MAIN)?.[0]);
  ok(`${BOT_PR_DIR}/${file}: 自動マージ・自動承認をしない`, !AUTO_MERGE.test(code), code.match(AUTO_MERGE)?.[0]);
  ok(`${BOT_PR_DIR}/${file}: --force を使わない`, !/git push[^\n]*(--force|\s-f(\s|$))/.test(code));
}

/* ---------------------------------------------------------------- C：書き込み権限はPR作成ジョブだけ（全ワークフロー） */
for (const file of workflowFiles) {
  const { topLevel, jobs } = splitJobs(read(join(WORKFLOW_DIR, file)));
  ok(`${file}: ワークフロー全体の既定権限に write が無い`, !WRITE_PERMISSION.test(topLevel));
  for (const [name, body] of Object.entries(jobs)) {
    const runsNpm = /npm ci|npm install/.test(body);
    if (WRITE_PERMISSION.test(body)) {
      ok(`${file}: write権限を持つジョブ「${name}」は依存パッケージ（npm ci）を実行しない`, !runsNpm);
      ok(
        `${file}: write権限を持つジョブ「${name}」はジョブ単位で BOT_PULL_REQUESTS_ENABLED により保護されている`,
        new RegExp(`^ {4}if:.*${OPT_IN.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "m").test(body),
      );
    }
  }
}

/* ---------------------------------------------------------------- C・D：移行した2本 */
const applyScript = read(join(BOT_PR_DIR, "apply-data-pr.sh"));
for (const [file, spec] of Object.entries(MIGRATED)) {
  const text = read(join(WORKFLOW_DIR, file));
  const code = stripComments(text);
  const { topLevel, jobs } = splitJobs(text);
  const crawl = jobs[spec.crawlJob] ?? "";
  const openPr = jobs["open-pr"] ?? "";
  ok(`${file}: 既定権限は contents: read`, /^permissions:\s*\n\s+contents:\s*read\s*$/m.test(topLevel));
  ok(`${file}: 巡回ジョブ「${spec.crawlJob}」がある`, crawl.length > 0);
  ok(`${file}: 巡回ジョブに write 権限が無い`, !WRITE_PERMISSION.test(crawl));
  ok(`${file}: 巡回ジョブはトークンを.git/configへ残さない（persist-credentials: false）`, /persist-credentials:\s*false/.test(crawl));
  ok(`${file}: 巡回ジョブで commit・push・ブランチ作成をしない`, !/git (push|commit|checkout -b)/.test(crawl));
  ok(`${file}: PR作成専用ジョブ（open-pr）がある`, openPr.length > 0);
  ok(`${file}: open-pr は巡回ジョブの結果を待つ`, new RegExp(`needs:\\s*${spec.crawlJob}\\b`).test(openPr));
  ok(`${file}: open-pr に contents/pull-requests/actions の write がある`, /contents:\s*write/.test(openPr) && /pull-requests:\s*write/.test(openPr) && /actions:\s*write/.test(openPr));
  ok(`${file}: 固定botブランチ名（${spec.branch}）`, new RegExp(`^ {2}BOT_BRANCH:\\s*${spec.branch.replace("/", "\\/")}\\s*$`, "m").test(code));
  ok(`${file}: 日時付きブランチを毎回作らない`, !/bot\/[a-z-]+-\$\(date/.test(code));
  ok(`${file}: PR作成が無効な場合は、ブランチを作らずジョブ要約に残す`, /BOT_PULL_REQUESTS_ENABLED != 'true'[\s\S]{0,1500}?GITHUB_STEP_SUMMARY/.test(crawl));
  ok(`${file}: 判定は data-pr.mjs（実質的な変更のみ）で行う`, /scripts\/auto-update\/bot-pr\/data-pr\.mjs/.test(crawl));
  ok(`${file}: 未マージの自動PRを探す（fork のPRは除外）`, /gh pr list[\s\S]{0,200}?--state open/.test(crawl) && /isCrossRepository == false/.test(crawl));
  ok(`${file}: payload Artifact を巡回ジョブから open-pr へ渡す`, crawl.includes(`name: ${spec.artifact}`) && openPr.includes(`name: ${spec.artifact}`));
  ok(`${file}: open-pr は共通スクリプト apply-data-pr.sh でブランチ・PRを作成／更新する`, /bash scripts\/auto-update\/bot-pr\/apply-data-pr\.sh/.test(openPr));
  ok(`${file}: PR作成・更新後に必須チェック（checks・workflow-lint）を bot ブランチで起動する（dispatch-required-checks.sh）`, /bash scripts\/auto-update\/bot-pr\/dispatch-required-checks\.sh/.test(openPr));
  ok(`${file}: 自動PRの履歴を記録する`, /record-history\.mjs/.test(openPr) && /record-history\.mjs/.test(crawl) && /bot-pr-history-/.test(openPr));
  ok(`${file}: open-pr ステップも BOT_PULL_REQUESTS_ENABLED で保護`, openPr.split("- name:").some((s) => s.includes("apply-data-pr.sh") && s.includes(OPT_IN)));
  ok(`${file}: 許可パス（ALLOWED_PATHS）を open-pr へ渡している`, /ALLOWED_PATHS:/.test(code));
}
{
  const daily = stripComments(read(join(WORKFLOW_DIR, "update-council-documents.yml")));
  ok("update-council-documents.yml: 定期実行（毎日 UTC 21:00）を維持", /cron:\s*"0 21 \* \* \*"/.test(daily));
  ok("update-council-documents.yml: 会議録公開監視の通知ステップを維持", /check-question-transcript-publication\.mjs/.test(daily) && /UPDATE_CANDIDATE/.test(daily));
  ok("update-council-documents.yml: 検証（validate:data・typecheck・lint・build・release-check）を維持", ["npm run validate:data", "npm run typecheck", "npm run lint", "npm run build", "release-check.mjs"].every((c) => daily.includes(c)));
  const civic = stripComments(read(join(WORKFLOW_DIR, "civic-archive-sync.yml")));
  ok("civic-archive-sync.yml: BLOCKED監視（check-blocked-resume.mjs）を維持", /check-blocked-resume\.mjs/.test(civic));
  ok("civic-archive-sync.yml: 巡回・AI候補データは create_pr=true のときだけPRへ含める", /CREATE_PR" = "true" \] && \[ "\$ARCHIVE_CHANGED" = "true"/.test(civic));
  ok("civic-archive-sync.yml: BLOCKED監視の変化は常にPRへ含める", /BLOCKED_CHANGED" = "true" \]; then\s*\n\s*PR_PATHS="\$BLOCKED_PATHS"/.test(civic));
}

/* apply-data-pr.sh：push先は固定botブランチだけ */
{
  const pushes = applyScript.split("\n").filter((l) => /git push/.test(l) && !/^\s*#/.test(l));
  ok("apply-data-pr.sh: push 行がある", pushes.length > 0);
  for (const l of pushes) {
    ok(`apply-data-pr.sh: push先は $BOT_BRANCH だけ（${l.trim()}）`, /git push origin ("HEAD:refs\/heads\/\$BOT_BRANCH"|--delete "\$BOT_BRANCH")/.test(l));
  }
  ok("apply-data-pr.sh: bot/ で始まらないブランチ名を拒否する", /case "\$BOT_BRANCH" in\s*\n\s*bot\/\*\)/.test(applyScript));
  ok("apply-data-pr.sh: 許可パス以外を含む payload を拒否する", /is_allowed/.test(applyScript) && /想定外のファイル/.test(applyScript));
  ok("apply-data-pr.sh: シンボリックリンクを拒否する", /find "\$PAYLOAD_DIR" -type l/.test(applyScript));
  ok("apply-data-pr.sh: PR作成失敗時はSHA一致の場合だけ自分のブランチを削除する", /if \[ "\$REMOTE_SHA" = "\$PUSHED_SHA" \]/.test(applyScript));
  ok("apply-data-pr.sh: クローズされた未マージのbotブランチを復活させない", /merge-base --is-ancestor/.test(applyScript));
  ok("apply-data-pr.sh: 既存PRは本文を更新する（新しいPRを作らない）", /gh pr edit/.test(applyScript));
}

/* ---------------------------------------------------------------- E：実質的な変更の判定 */
const buf = (s) => Buffer.from(s, "utf8");
{
  const base = JSON.stringify([{ id: "a", lastCheckedAt: "2026-11-30", attemptCount: 112, status: "WAITING_EXTERNAL" }], null, 2);
  const tsOnly = JSON.stringify([{ id: "a", lastCheckedAt: "2026-12-01", attemptCount: 113, status: "WAITING_EXTERNAL" }], null, 2);
  const real = JSON.stringify([{ id: "a", lastCheckedAt: "2026-12-01", attemptCount: 113, status: "RESOLVED" }], null, 2);
  const c1 = classifyChanges({ changes: [{ path: "src/data/x.json", base: buf(base), current: buf(tsOnly) }] });
  ok("確認日時・試行回数だけのJSON変更は checkOnly", c1.checkOnly.length === 1 && !isSubstantive(c1));
  const c2 = classifyChanges({ changes: [{ path: "src/data/x.json", base: buf(base), current: buf(real) }] });
  ok("status が変わったJSONは実質的な変更", c2.changed.length === 1 && isSubstantive(c2));
  const c3 = classifyChanges({ changes: [{ path: "src/data/x.json", base: buf(base), current: buf(base.replace(/\n/g, "\r\n")) }] });
  ok("改行コード（CRLF/LF）だけの違いは変更なし", c3.checkOnly.length + c3.changed.length === 0);
  const c4 = classifyChanges({
    changes: [{ path: "reports/x.md", base: buf("生成日: 2026-11-30\n- 確認日時: 2026-11-30T02:18:27.699Z\n| TASK-004 | 待ち | 2026-11-30 |\n"), current: buf("生成日: 2026-12-01\n- 確認日時: 2026-12-01T09:38:35.654Z\n| TASK-004 | 待ち | 2026-12-01 |\n") }],
  });
  ok("Markdownレポートの日付だけの変更は checkOnly", c4.checkOnly.length === 1 && !isSubstantive(c4));
  const c5 = classifyChanges({
    changes: [{ path: "public/sitemap.xml", base: buf("<url><loc>/a</loc><lastmod>2026-11-30</lastmod></url>"), current: buf("<url><loc>/a</loc><lastmod>2026-12-01</lastmod></url>") }],
  });
  ok("sitemap.xml の lastmod だけの変更は checkOnly", c5.checkOnly.length === 1);
  const c6 = classifyChanges({ changes: [{ path: "public/council-documents/2026/x.pdf", base: null, current: Buffer.from([0x25, 0x50, 0x44, 0x46]) }] });
  ok("新しいPDFは実質的な変更（新規）", c6.added.length === 1 && isSubstantive(c6));
  const c7 = classifyChanges({ changes: [{ path: "src/data/x.json", base: buf(base), current: null }] });
  ok("削除は実質的な変更", c7.removed.length === 1 && isSubstantive(c7));
  const c8 = classifyChanges({ changes: [{ path: "src/data/x.json", base: buf(base), current: buf(real), pending: buf(real.replace("2026-12-01", "2026-12-02")) }] });
  ok("未マージPRと確認日時だけ違う場合は、PRへ追加しない（sincePending が空）", c8.changed.length === 1 && c8.sincePending.length === 0);
  const c9 = classifyChanges({ changes: [{ path: "src/data/x.json", base: buf(base), current: buf(real), pending: buf(base) }] });
  ok("未マージPRから実質的に変わった場合は、PRへ追加する（sincePending あり）", c9.sincePending.length === 1);
  ok("壊れたJSONは全文比較（実質的な変更扱い）", normalizeForComparison("a.json", buf("{")) === "{");
}
{
  const d = (o) => decideDataPrAction({ botEnabled: true, prMode: "auto", prOpen: false, prConflicting: false, anyChange: true, substantiveVsMain: false, substantiveVsPending: null, ...o });
  ok("BOT無効ならPRを作らない", d({ botEnabled: false, substantiveVsMain: true }).openPr === false);
  ok("preview ならPRを作らない", d({ prMode: "preview", substantiveVsMain: true }).openPr === false);
  ok("確認日時だけならPRを作らない", d({}).openPr === false);
  ok("実質的な変更があればPRを作る", d({ substantiveVsMain: true }).openPr === true);
  ok("既存PRから実質的な変更が無ければ追加コミットしない", d({ prOpen: true, substantiveVsMain: true, substantiveVsPending: false }).openPr === false);
  ok("既存PRから実質的な変更があれば同じPRへ追加する", d({ prOpen: true, substantiveVsMain: true, substantiveVsPending: true }).openPr === true);
  ok("既存PRが main と衝突していれば取り込み直す", d({ prOpen: true, prConflicting: true, substantiveVsMain: true, substantiveVsPending: false }).openPr === true);
  ok("always でも変更が無ければ作らない", d({ prMode: "always", anyChange: false }).openPr === false);
  ok("always なら確認日時だけでも作る", d({ prMode: "always" }).openPr === true);
}

/* 実際の自動コミットで判定を確かめる（履歴が無い浅いcloneではスキップ）。 */
function gitShow(ref, path) {
  try {
    return execFileSync("git", ["show", `${ref}:${path}`], { stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return null;
  }
}
function classifyCommit(sha) {
  const files = execFileSync("git", ["diff-tree", "--no-commit-id", "--name-only", "-r", sha], { stdio: ["ignore", "pipe", "ignore"] })
    .toString("utf8")
    .split("\n")
    .filter(Boolean);
  return classifyChanges({ changes: files.map((path) => ({ path, base: gitShow(`${sha}^`, path), current: gitShow(sha, path) })) });
}
const hasCommit = (sha) => {
  try {
    execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], { stdio: "ignore" });
    execFileSync("git", ["cat-file", "-e", `${sha}^^{commit}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};
const HISTORY_CASES = [
  { sha: "2f291f2d", substantive: false, label: "2026-12-01 の日次自動コミット（確認日時・試行回数のみ）" },
  { sha: "b4ed2fec", substantive: false, label: "2026-11-30 の日次自動コミット（確認日時・試行回数のみ）" },
  { sha: "c4b9f8f1", substantive: true, label: "2026-12-02 の日次自動コミット（会期概要の変更あり）" },
  { sha: "ef083dde", substantive: true, label: "2026-12-03 の日次自動コミット（第27回会議録の公開検知）" },
  { sha: "b1d2c634", substantive: true, label: "2026-12-03 のBLOCKED監視コミット（review_required 遷移）" },
];
for (const c of HISTORY_CASES) {
  if (!hasCommit(c.sha)) {
    console.log(`  [skip] ${c.label}：履歴が無いため確認しません`);
    continue;
  }
  const r = classifyCommit(c.sha);
  ok(`${c.label} → ${c.substantive ? "PRを作る" : "PRを作らない"}`, isSubstantive(r) === c.substantive, JSON.stringify({ changed: r.changed, added: r.added }));
}

/* ---------------------------------------------------------------- F：npm test に含まれている */
{
  const pkg = JSON.parse(read("package.json"));
  ok("package.json の test にこのテストが含まれている", /scripts\/test-direct-push-migration\.mjs/.test(pkg.scripts?.test ?? ""));
  const prChecks = stripComments(read(join(WORKFLOW_DIR, "pr-checks.yml")));
  ok("pr-checks.yml が npm test を実行する（自動PRの検証）", prChecks.includes("npm test") && /workflow_dispatch/.test(prChecks));
}

console.log(`[test-direct-push-migration] ${checks} checks, ${failures} failures`);
if (failures > 0) process.exit(1);
