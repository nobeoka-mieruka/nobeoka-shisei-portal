#!/usr/bin/env bash
# 自動更新のbotブランチに対して、main の必須チェック（checks・workflow-lint）を workflow_dispatch で起動する。
#
# 背景（2026-12-08、PR #40）：GITHUB_TOKEN で作成・更新したPRでは pull_request イベントのワークフローが
# 承認待ち（action_required）になり、必須チェックの workflow-lint が付かなかった（pr-checks.yml だけを起動していた）。
#
# - 起動時に、botブランチの先頭コミットのSHAを expected_sha として渡す。受け側（pr-checks.yml・workflow-lint.yml）は、
#   検査対象のコミットが expected_sha・PRの最新コミットと一致しない場合に失敗する（古いコミットの成功結果を使わない）。
# - どちらか一方でも起動できなければ終了コード1（呼び出し側で警告とPRコメントに反映する）。
# - 書き込み操作は workflow_dispatch の起動だけ（actions: write）。push・マージ・承認はしない。
#
# 必要な環境変数：GH_TOKEN、BOT_BRANCH、GITHUB_REPOSITORY（Actions が設定）
# 出力（GITHUB_OUTPUT があれば）：head_sha、checks（dispatched/failed）、workflow_lint（dispatched/failed）
set -uo pipefail

: "${BOT_BRANCH:?BOT_BRANCH is required}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"

out() {
  if [ -n "${GITHUB_OUTPUT:-}" ]; then echo "$1" >> "$GITHUB_OUTPUT"; fi
}

head_sha="$(gh api "repos/${GITHUB_REPOSITORY}/git/ref/heads/${BOT_BRANCH}" --jq '.object.sha' 2>/dev/null || true)"
if ! printf '%s' "$head_sha" | grep -Eq '^[0-9a-f]{40}$'; then
  echo "::error::botブランチ ${BOT_BRANCH} の先頭コミットを取得できませんでした。必須チェックを起動していません。"
  out "checks=failed"
  out "workflow_lint=failed"
  exit 1
fi
out "head_sha=${head_sha}"
echo "botブランチ ${BOT_BRANCH} の先頭コミット: ${head_sha}"

status=0
for wf in pr-checks.yml workflow-lint.yml; do
  key="checks"
  [ "$wf" = "workflow-lint.yml" ] && key="workflow_lint"
  if gh workflow run "$wf" --ref "$BOT_BRANCH" -f "expected_sha=${head_sha}"; then
    echo "${wf} を起動しました（expected_sha=${head_sha}）"
    out "${key}=dispatched"
  else
    echo "::warning::${wf} の起動に失敗しました。Actions画面から ${wf} を ${BOT_BRANCH} に対して手動実行してください（expected_sha=${head_sha}）。"
    out "${key}=failed"
    status=1
  fi
done
exit "$status"
