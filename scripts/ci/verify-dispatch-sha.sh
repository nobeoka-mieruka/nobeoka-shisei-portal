#!/usr/bin/env bash
# workflow_dispatch で起動された必須チェック（pr-checks.yml・workflow-lint.yml）が、
# 検査すべきコミット（botブランチの先頭＝PRの最新コミット）を検査していることを確かめる。
# 一致しない場合は失敗させ、古いコミットの検査結果をPRの合格扱いにしない。
#
# - pull_request イベントでは何もしない（GitHub がPRの先頭コミットを検査する）。
# - EXPECTED_SHA（起動時の入力）があれば、検査対象（ACTUAL_SHA＝github.sha）と一致すること。
# - 同じブランチを head とする未マージのPRがあれば、その最新コミットと一致すること。
#
# 必要な環境変数：EVENT_NAME、ACTUAL_SHA、REF_NAME、GITHUB_REPOSITORY、GH_TOKEN（読み取りのみ）
# 任意：EXPECTED_SHA
set -euo pipefail

if [ "${EVENT_NAME:-}" != "workflow_dispatch" ]; then
  echo "pull_request などの起動のため、コミットの照合は不要です（${EVENT_NAME:-unknown}）。"
  exit 0
fi

: "${ACTUAL_SHA:?ACTUAL_SHA is required}"
: "${REF_NAME:?REF_NAME is required}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"

if [ -n "${EXPECTED_SHA:-}" ] && [ "$EXPECTED_SHA" != "$ACTUAL_SHA" ]; then
  echo "::error::検査対象のコミット（${ACTUAL_SHA}）が、起動時に指定されたコミット（${EXPECTED_SHA}）と一致しません。ブランチが更新された可能性があります。最新のコミットに対して再実行してください。"
  exit 1
fi

owner="${GITHUB_REPOSITORY%%/*}"
pr_head="$(gh api "repos/${GITHUB_REPOSITORY}/pulls?head=${owner}:${REF_NAME}&state=open&per_page=1" --jq '.[0].head.sha // ""')"
if [ -n "$pr_head" ] && [ "$pr_head" != "$ACTUAL_SHA" ]; then
  echo "::error::検査対象のコミット（${ACTUAL_SHA}）が、PRの最新コミット（${pr_head}）と一致しません。最新のコミットに対して再実行してください。"
  exit 1
fi

if [ -n "$pr_head" ]; then
  echo "検査対象のコミット ${ACTUAL_SHA} は、PRの最新コミットと一致しています。"
else
  echo "同じブランチのPRはありません。検査対象のコミット: ${ACTUAL_SHA}"
fi
