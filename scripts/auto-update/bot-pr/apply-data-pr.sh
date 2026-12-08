#!/usr/bin/env bash
# 自動更新の結果（data-pr.mjs が作った payload）を、固定botブランチへコミットし、PRを1本だけ作成・更新する。
# update-council-documents.yml・civic-archive-sync.yml・auto-update-dryrun.yml（2026-12-07〜）の open-pr ジョブ（書き込み権限を持つ唯一のジョブ）から呼ぶ。
# sync-council-data.yml の open-pr ジョブと同じ手順を、許可パス（allow-list）方式で共通化したもの。
#
# 安全上の約束：
#  - main へは決して push しない（push先は $BOT_BRANCH だけ。bot/ で始まらないブランチ名は拒否する）。
#  - --force は使わない。PRの自動承認・自動マージはしない。
#  - payload は許可パス配下のファイルと本文・メタ情報だけを受け付ける（それ以外が含まれていれば中止）。
#  - npm ci 等の依存パッケージは実行しない（書き込みトークンを持つ環境で外部コードを動かさない）。
#
# 入力（環境変数）：BOT_BRANCH, PAYLOAD_DIR, ALLOWED_PATHS（空白区切り）, GH_TOKEN, GITHUB_OUTPUT
set -euo pipefail

: "${BOT_BRANCH:?BOT_BRANCH is required}"
: "${PAYLOAD_DIR:?PAYLOAD_DIR is required}"
: "${ALLOWED_PATHS:?ALLOWED_PATHS is required}"
GITHUB_OUTPUT="${GITHUB_OUTPUT:-/dev/null}"

case "$BOT_BRANCH" in
  bot/*) ;;
  *) echo "::error::botブランチ名は bot/ で始まる必要があります: $BOT_BRANCH"; exit 1 ;;
esac

is_allowed() {
  local p="$1" a
  case "$p" in /*|*..*) return 1 ;; esac
  for a in $ALLOWED_PATHS; do
    if [ "$p" = "$a" ] || [ "${p#"$a"/}" != "$p" ]; then return 0; fi
  done
  return 1
}

# --- payload の検証 ---
node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$PAYLOAD_DIR/pr-meta.json"
test -s "$PAYLOAD_DIR/pr-body.md"
if [ -n "$(find "$PAYLOAD_DIR" -type l)" ]; then
  echo "::error::PR用データにシンボリックリンクが含まれています。"; exit 1
fi
UNEXPECTED_TOP="$(cd "$PAYLOAD_DIR" && find . -mindepth 1 -maxdepth 1 ! -name files ! -name deleted-files.txt ! -name pr-body.md ! -name pr-meta.json)"
if [ -n "$UNEXPECTED_TOP" ]; then
  echo "::error::PR用データに想定外のファイルが含まれています: $UNEXPECTED_TOP"; exit 1
fi
mapfile -t PAYLOAD_FILES < <(cd "$PAYLOAD_DIR/files" 2>/dev/null && find . -type f | sed 's|^\./||' | sort)
DELETED_FILES=()
if [ -f "$PAYLOAD_DIR/deleted-files.txt" ]; then
  mapfile -t DELETED_FILES < <(grep -v '^$' "$PAYLOAD_DIR/deleted-files.txt" || true)
fi
for f in "${PAYLOAD_FILES[@]}" "${DELETED_FILES[@]}"; do
  [ -z "$f" ] && continue
  if ! is_allowed "$f"; then
    echo "::error::PR用データに想定外のファイルが含まれています: $f"; exit 1
  fi
  case "$f" in
    *.json) [ -f "$PAYLOAD_DIR/files/$f" ] && node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$PAYLOAD_DIR/files/$f" ;;
  esac
done
# 2026-12-08：src/data のデータファイルの削除は自動では行わない（確認済みデータの消失を防ぐ。shrink-guard.mjs と同じ方針）。
for f in "${DELETED_FILES[@]}"; do
  case "$f" in
    src/data/*) echo "::error::PR用データに src/data のファイル削除が含まれています（自動では削除しません）: $f"; exit 1 ;;
  esac
done
if [ "${#PAYLOAD_FILES[@]}" -eq 0 ] && [ "${#DELETED_FILES[@]}" -eq 0 ]; then
  echo "::error::PR用データに対象ファイルがありません。"; exit 1
fi

apply_payload() {
  local f
  for f in "${PAYLOAD_FILES[@]}"; do
    [ -z "$f" ] && continue
    mkdir -p "$(dirname "$f")"
    cp "$PAYLOAD_DIR/files/$f" "$f"
    git add -- "$f"
  done
  for f in "${DELETED_FILES[@]}"; do
    [ -z "$f" ] && continue
    if git ls-files --error-unmatch -- "$f" > /dev/null 2>&1; then git rm -q -- "$f"; fi
  done
}

open_pr_number() {
  gh pr list --head "$BOT_BRANCH" --base main --state open \
    --json number,isCrossRepository --jq '[.[] | select(.isCrossRepository == false)][0].number // empty'
}

# --- botブランチの準備 ---
TITLE="$(node -p 'require(process.argv[1]).title' "$PAYLOAD_DIR/pr-meta.json")"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git fetch --no-tags origin "+refs/heads/main:refs/remotes/origin/main"
PR_NUMBER="$(open_pr_number)"
CREATED_BRANCH=false
if git ls-remote --exit-code --heads origin "$BOT_BRANCH" > /dev/null; then
  git fetch --no-tags origin "+refs/heads/$BOT_BRANCH:refs/remotes/origin/$BOT_BRANCH"
  if [ -z "$PR_NUMBER" ]; then
    # 開いているPRが無いのにブランチが残っている。main に取り込み済み（祖先）なら main から作り直す
    # （早送りになるため --force は不要）。取り込まれていない＝PRが却下・クローズされた内容なので、
    # それを復活させないよう中止する（人がブランチを削除してから再実行する）。
    if git merge-base --is-ancestor "origin/$BOT_BRANCH" origin/main; then
      git checkout -B "$BOT_BRANCH" origin/main
    else
      echo "::error::ブランチ $BOT_BRANCH に main へ取り込まれていないコミットが残っていますが、開いているPRがありません（PRがクローズされた可能性）。内容を確認し、不要ならブランチを削除してから再実行してください。"
      exit 1
    fi
  else
    git checkout -B "$BOT_BRANCH" "origin/$BOT_BRANCH"
    if ! git merge --no-edit origin/main; then
      # 衝突が許されるのは、このPRが扱う許可パスのファイルだけ（今回の結果で置き換える）。
      apply_payload
      if git diff --name-only --diff-filter=U | grep -q .; then
        git merge --abort
        echo "::error::自動PRブランチ $BOT_BRANCH と main の統合で、対象外のファイルが衝突しました。手動で確認してください。"
        exit 1
      fi
      git commit --no-edit
    fi
  fi
else
  git checkout -B "$BOT_BRANCH" origin/main
  CREATED_BRANCH=true
fi

apply_payload
ACTION=updated
if git diff --cached --quiet; then
  ACTION=unchanged
else
  git commit -m "$TITLE"
fi
if [ "$CREATED_BRANCH" = "true" ] || [ "$(git rev-parse HEAD)" != "$(git rev-parse "origin/$BOT_BRANCH")" ]; then
  git push origin "HEAD:refs/heads/$BOT_BRANCH"
  # main との統合コミット（衝突解消で今回の結果を取り込んだ場合を含む）だけでも、ブランチは更新されている。
  ACTION=updated
fi
PUSHED_SHA="$(git rev-parse HEAD)"
echo "commit=$PUSHED_SHA" >> "$GITHUB_OUTPUT"

# --- PRの作成・更新（1ブランチ1PR。既存PRがあれば本文だけ更新） ---
if [ -n "$PR_NUMBER" ]; then
  gh pr edit "$PR_NUMBER" --title "$TITLE" --body-file "$PAYLOAD_DIR/pr-body.md"
else
  set +e
  gh pr create --title "$TITLE" --body-file "$PAYLOAD_DIR/pr-body.md" --base main --head "$BOT_BRANCH"
  PR_STATUS=$?
  set -e
  if [ "$PR_STATUS" -ne 0 ]; then
    if [ "$CREATED_BRANCH" = "true" ]; then
      REMOTE_SHA="$(git ls-remote origin "refs/heads/$BOT_BRANCH" | awk '{print $1}')"
      if [ "$REMOTE_SHA" = "$PUSHED_SHA" ]; then
        git push origin --delete "$BOT_BRANCH"
        echo "::warning::PR作成に失敗したため、このジョブが作成したブランチ $BOT_BRANCH を削除しました（内容はArtifactsに残っています）。"
      else
        echo "::warning::PR作成に失敗しましたが、ブランチ $BOT_BRANCH の内容がpush時から変化しているため削除しませんでした。手動で確認してください。"
      fi
    fi
    exit "$PR_STATUS"
  fi
  ACTION=created
  PR_NUMBER="$(open_pr_number)"
fi
PR_URL="$(gh pr view "$PR_NUMBER" --json url --jq .url)"
{
  echo "action=$ACTION"
  echo "pr_number=$PR_NUMBER"
  echo "pr_url=$PR_URL"
} >> "$GITHUB_OUTPUT"
echo "[apply-data-pr] action=$ACTION pr=$PR_URL commit=$PUSHED_SHA"
