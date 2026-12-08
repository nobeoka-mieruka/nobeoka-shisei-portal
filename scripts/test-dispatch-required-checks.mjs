/**
 * 自動更新PRの必須チェック起動（2026-12-08、PR #40 の再発防止）のテスト。
 * - 自動PRを作る4つのワークフローが、checks・workflow-lint の両方を起動する共通スクリプトを使う
 * - pr-checks.yml・workflow-lint.yml は expected_sha を受け取り、検査対象とPRの最新コミットを照合する（読み取り権限のみ）
 * - scripts/ci/verify-dispatch-sha.sh・scripts/auto-update/bot-pr/dispatch-required-checks.sh の動作（偽の gh で確認）
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

let checks = 0;
const ok = (cond, msg) => {
  checks += 1;
  assert.ok(cond, msg);
};
const read = (p) => readFileSync(p, "utf8");

// --- 静的な確認 ---
for (const w of ["update-council-documents", "sync-council-data", "civic-archive-sync", "auto-update-dryrun"]) {
  const s = read(`.github/workflows/${w}.yml`);
  ok(/bash scripts\/auto-update\/bot-pr\/dispatch-required-checks\.sh/.test(s), `${w}.yml: 必須チェックを共通スクリプトで起動する`);
  ok(!/gh workflow run pr-checks\.yml/.test(s), `${w}.yml: pr-checks.yml だけを直接起動しない（workflow-lint の起動漏れを防ぐ）`);
  ok(/actions:\s*write/.test(s), `${w}.yml: workflow_dispatch に必要な actions: write がある`);
}
const dispatch = read("scripts/auto-update/bot-pr/dispatch-required-checks.sh");
ok(/for wf in pr-checks\.yml workflow-lint\.yml/.test(dispatch), "dispatch スクリプトが checks と workflow-lint の両方を起動する");
ok(/-f "expected_sha=\$\{head_sha\}"/.test(dispatch), "dispatch スクリプトが botブランチの先頭コミットを expected_sha として渡す");
for (const w of ["pr-checks", "workflow-lint"]) {
  const s = read(`.github/workflows/${w}.yml`);
  ok(/workflow_dispatch:\s*\r?\n\s+inputs:\s*\r?\n\s+expected_sha:/.test(s), `${w}.yml: workflow_dispatch の入力 expected_sha`);
  ok(/run: bash scripts\/ci\/verify-dispatch-sha\.sh/.test(s), `${w}.yml: 検査対象のコミットを照合する`);
  ok(/pull-requests: read/.test(s) && !/pull-requests: write/.test(s) && !/contents: write/.test(s), `${w}.yml: 権限は読み取りのみ`);
  const verifyAt = s.indexOf("verify-dispatch-sha.sh");
  const firstWork = Math.min(...["npm ci", "Install pinned"].map((k) => (s.indexOf(k) < 0 ? Infinity : s.indexOf(k))));
  ok(verifyAt > 0 && verifyAt < firstWork, `${w}.yml: 照合は検査の前に行う`);
}
const pc = read(".github/workflows/pr-checks.yml");
ok(/\n  checks:\r?\n/.test(pc), "pr-checks.yml のジョブ名は必須チェック名 checks のまま");
ok(/\n  workflow-lint:\r?\n/.test(read(".github/workflows/workflow-lint.yml")), "workflow-lint.yml のジョブ名は必須チェック名 workflow-lint のまま");

// --- 動作の確認（偽の gh） ---
const bashOk = spawnSync("bash", ["-c", "echo ok"], { encoding: "utf8" }).stdout?.trim() === "ok";
if (bashOk) {
  const dir = mkdtempSync(join(tmpdir(), "dispatch-test-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const log = join(dir, "gh.log");
  // 偽の gh：呼び出しを記録し、環境変数で決めた値を返す
  writeFileSync(
    join(bin, "gh"),
    [
      "#!/usr/bin/env bash",
      'echo "$*" >> "$FAKE_GH_LOG"',
      'case "$1 $2" in',
      '  "api repos/"*) ;;',
      "esac",
      'if [ "$1" = "api" ]; then',
      '  case "$2" in',
      '    *"/git/ref/heads/"*) [ -n "${FAKE_REF_SHA:-}" ] && echo "$FAKE_REF_SHA" || exit 1 ;;',
      '    *"/pulls?"*) echo "${FAKE_PR_HEAD:-}" ;;',
      "  esac",
      "  exit 0",
      "fi",
      'if [ "$1" = "workflow" ] && [ "$2" = "run" ]; then exit "${FAKE_DISPATCH_EXIT:-0}"; fi',
      "exit 0",
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "gh"), 0o755);
  const A = "a".repeat(40);
  const B = "b".repeat(40);
  const run = (script, env) => {
    writeFileSync(log, "");
    const r = spawnSync("bash", [script], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, FAKE_GH_LOG: log, GITHUB_REPOSITORY: "owner/repo", GITHUB_OUTPUT: "", ...env },
    });
    return { code: r.status, out: `${r.stdout}${r.stderr}`, calls: readFileSync(log, "utf8") };
  };
  const verify = "scripts/ci/verify-dispatch-sha.sh";
  ok(run(verify, { EVENT_NAME: "pull_request", ACTUAL_SHA: A, REF_NAME: "x" }).code === 0, "verify：pull_request は照合しない");
  ok(run(verify, { EVENT_NAME: "workflow_dispatch", ACTUAL_SHA: A, EXPECTED_SHA: A, REF_NAME: "bot/x", FAKE_PR_HEAD: A }).code === 0, "verify：起動指定・PR最新と一致すれば合格");
  ok(run(verify, { EVENT_NAME: "workflow_dispatch", ACTUAL_SHA: A, EXPECTED_SHA: B, REF_NAME: "bot/x", FAKE_PR_HEAD: A }).code === 1, "verify：起動指定と違えば失敗");
  ok(run(verify, { EVENT_NAME: "workflow_dispatch", ACTUAL_SHA: A, EXPECTED_SHA: A, REF_NAME: "bot/x", FAKE_PR_HEAD: B }).code === 1, "verify：PRの最新コミットと違えば失敗（古いコミットの検査）");
  ok(run(verify, { EVENT_NAME: "workflow_dispatch", ACTUAL_SHA: A, REF_NAME: "bot/x", FAKE_PR_HEAD: "" }).code === 0, "verify：PRが無い手動実行は合格");

  const disp = "scripts/auto-update/bot-pr/dispatch-required-checks.sh";
  const r1 = run(disp, { BOT_BRANCH: "bot/x", FAKE_REF_SHA: A });
  ok(r1.code === 0, "dispatch：両方の起動に成功すれば0");
  ok(r1.calls.includes(`workflow run pr-checks.yml --ref bot/x -f expected_sha=${A}`), "dispatch：pr-checks.yml を先頭コミット指定で起動");
  ok(r1.calls.includes(`workflow run workflow-lint.yml --ref bot/x -f expected_sha=${A}`), "dispatch：workflow-lint.yml を先頭コミット指定で起動");
  const r2 = run(disp, { BOT_BRANCH: "bot/x", FAKE_REF_SHA: "" });
  ok(r2.code === 1 && !r2.calls.includes("workflow run"), "dispatch：先頭コミットを取得できなければ起動せず失敗");
  const r3 = run(disp, { BOT_BRANCH: "bot/x", FAKE_REF_SHA: A, FAKE_DISPATCH_EXIT: "1" });
  ok(r3.code === 1, "dispatch：起動に失敗したら1");
  rmSync(dir, { recursive: true, force: true });
} else {
  console.log("[test-dispatch-required-checks] bash が無いため動作の確認を省略");
}

console.log(`[test-dispatch-required-checks] ${checks} checks passed`);
