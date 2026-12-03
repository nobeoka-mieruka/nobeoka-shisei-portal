# Phase300：自動PR作成機能の有効化（ローカル実装）

基準日：2026-12-02　対象：`.github/workflows/sync-council-data.yml`（5日ごとの議会資料巡回）

> 実際のPR作成の検証は、ワークフローファイルの push 後に親セッションが行う（このフェーズでは commit・push・設定変更・workflow 実行をしていない）。

## 1. 現状確認（読み取りのみ）

| 項目 | 確認結果（2026-12-02、gh api GET） |
|---|---|
| リポジトリ | public、`allow_auto_merge=false`、`delete_branch_on_merge=false`、main のブランチ保護なし |
| Actions 既定権限 | `default_workflow_permissions=read`、`can_approve_pull_request_reviews=false`（＝Actions は PR を作成できない） |
| リポジトリ変数 | `BOT_PULL_REQUESTS_ENABLED` 未設定（`gh variable list` は空） |
| 既存の bot ブランチ | `bot/*` は 0 本 |
| 既存の仕組み | Phase253 で「変数が無ければブランチを作らない」方式、Phase271 で dry-run の PR 作成を書き込み専用ジョブへ分離済み。ローカルの未コミット案内文1行（`node scripts/sync-council-data.mjs --force`）は保持した |

## 2. 設計

### 2.1 ブランチと重複防止
- ブランチ名は固定：`bot/sync-council-data`（従来の `bot/sync-council-data-<日時>` を廃止）。
- 開いている自動PR（同一リポジトリ、`isCrossRepository == false`）があれば、新しいPRは作らず同じブランチへ追加コミットし、`gh pr edit` で題名・本文を最新化、PRへ集約コメントを追加する。
- 巡回の基準データ：開いている自動PRがあれば、そのブランチの `councilWatchedDocuments.json` を使う（初回検出日・削除検知の連続回数を引き継ぐ）。ただしPR作成後に main 側で同ファイルが変更されていれば main を優先（人の修正を巻き戻さない）。
- 既存ブランチは `git merge origin/main` で最新化（force push はしない）。衝突は対象2ファイルなら今回の巡回結果で解決、それ以外のファイルなら中止して失敗通知。
- 新しいPRを作るのは「実質的な変更」（新規・内容変更・削除）がある時だけ。確認日時（lastCheckedAt）だけの更新では作らない（PRが既に開いていれば集約する）。
- 同一資料の重複登録防止は既存の仕組み（`種別＋原文URL` の照合と SHA-256 ハッシュ比較、`scripts/sync-council-data.mjs`）をそのまま使う。

### 2.2 PR本文（`scripts/auto-update/bot-pr/build-sync-pr-body.mjs`）
1. 「自動承認・自動マージされません」の明記
2. 実行情報（巡回日時・前回正常実行・基準データ・実行ログURL）
3. 更新差分の要約（main 比較：新規／内容変更／記録から削除／確認日時のみ、実質的な変更の有無）
4. 新規・変更された資料の表（種別・資料名・状態・変更項目・公式資料リンク、最大60行）
5. カテゴリ別の巡回結果、HTTP 429/403/5xx 件数
6. 取得失敗・構造変化の疑い（要人手確認）
7. 公式出典URL（巡回した一覧ページ・詳細ページ。許可ドメインのURLのみ）
8. データ検証結果（`npm run check`＝validate:data・typecheck・lint・build）と PR checks の案内
9. 対象外・未確認カテゴリ、変更対象ファイル、マージ前チェックリスト

外部由来の文字列は `|`・改行・HTMLタグ・`@`（メンション）・バッククォートを無効化し、本文は 60,000 文字で打ち切る。

### 2.3 権限（job 単位・最小権限）
| ジョブ | 権限 | 備考 |
|---|---|---|
| ワークフロー既定 | contents: read | |
| `sync`（巡回・検証） | contents: read, pull-requests: read | npm ci・ビルドを実行するため書き込み権限なし。`persist-credentials: false` |
| `open-pr`（PR作成・更新） | contents: write, pull-requests: write, actions: write | ジョブ単位で `vars.BOT_PULL_REQUESTS_ENABLED == 'true'` を要求。npm ci は実行しない。受け取るのは許可2ファイル＋本文・メタ情報のみ（他のファイルがあれば失敗） |
| `pr-checks.yml` | contents: read | Secrets 不使用、pull_request_target 不使用 |

### 2.4 CI の起動方式
- 新規 `.github/workflows/pr-checks.yml`：`pull_request`（人のPR）と `workflow_dispatch`（botのPR）で、validate:data → typecheck → lint → test → build を実行。
- GITHUB_TOKEN で作成・push したPRでは pull_request / push イベントのワークフローは起動しないが、workflow_dispatch は起動できるため、`open-pr` ジョブが PR 作成・更新後に `gh workflow run pr-checks.yml --ref bot/sync-council-data` を実行する。結果はブランチ先頭コミットのチェックとして PR に表示される想定（親の実地検証で `gh pr checks` により確認すること）。起動失敗時は警告と手動実行の案内を出す。

### 2.5 エラー通知・履歴
- 巡回スクリプトの異常終了：`set -o pipefail` で tee による握りつぶしを解消し、ジョブ失敗として通知（以前は失敗しても成功扱いだった）。
- 取得失敗・構造変化の疑い：`::warning::` 注釈＋PR本文の専用セクション。
- PR作成・更新の失敗：`::error::`＋ジョブ要約に復旧手順の参照先。今回新規作成したブランチは push 時 SHA と一致する場合のみ削除（既存ルール）。
- 作成履歴：Artifact `bot-pr-history-<run_id>`（90日、`scripts/auto-update/bot-pr/record-history.mjs`）とジョブ要約。PR を作らなかった実行（preview・実質的変更なし）も記録する。

### 2.6 変えていないもの
- GREEN/YELLOW/RED 判定基準（`scripts/auto-update/core/*`、auto-update-dryrun.yml の gate）は変更していない。
- 自動承認・自動マージ・auto-merge 設定は行わない（`scripts/test-workflow-branch-policy.mjs` で `gh pr merge`・`--auto`・`gh pr review` の不使用を回帰テスト）。

## 3. 差分が無い場合の検証方法
- **プレビューモード**：`gh workflow run sync-council-data.yml --ref main -f force=true -f pr_mode=preview`。巡回して PR 本文をジョブ要約と Artifact（`sync-council-data-report` 内の `pr-body.md`・`pr-meta.json`）に出す。ブランチ・PRは作らない。データ差分が無くても本文が作られる。
- **実データでのPR作成**：`pr_mode=always` は確認日時（lastCheckedAt、実際に今回確認した日付）だけの更新でも PR を作る。架空データは使わない。
- ローカル：`build-sync-pr-body.mjs` に main の版と現在の版を渡すと本文だけを生成できる（docs §5.2）。今回、`HEAD~3` の版と現在の版で実行し、新規18件・変更16件の本文が正しく作られることを確認した（src/data は書き換えていない）。

## 4. 親が実行する手順（順番どおり）

1. 変更をコミットし push する（`workflow` スコープを持つトークンが必要）。
2. Actions による PR 作成を許可する（既定権限は read のまま）：
   ```
   gh api -X PUT repos/nobeoka-mieruka/nobeoka-shisei-portal/actions/permissions/workflow -f default_workflow_permissions=read -F can_approve_pull_request_reviews=true
   gh api repos/nobeoka-mieruka/nobeoka-shisei-portal/actions/permissions/workflow
   ```
   （`can_approve_pull_request_reviews` が画面の「Allow GitHub Actions to create and approve pull requests」。承認も技術的には可能になるが、ワークフローでは承認コマンドを使わずテストで禁止している。main にブランチ保護が無いため、承認による制約回避の影響は無い。）
3. 変数を設定：`gh variable set BOT_PULL_REQUESTS_ENABLED --body true --repo nobeoka-mieruka/nobeoka-shisei-portal`（確認：`gh variable list`）
4. 本文だけを検証（PRは作られない）：
   ```
   gh workflow run sync-council-data.yml --ref main -f force=true -f pr_mode=preview
   gh run list --workflow sync-council-data.yml --limit 1
   gh run watch <run-id>
   gh run download <run-id> -n sync-council-data-report
   ```
5. 実際のPR作成を検証：
   ```
   gh workflow run sync-council-data.yml --ref main -f force=true -f pr_mode=always
   gh run watch <run-id>
   gh pr list --head bot/sync-council-data --state open
   gh pr view <PR番号> --json title,body,headRefName,autoMergeRequest,reviewDecision
   gh run list --workflow pr-checks.yml --branch bot/sync-council-data --limit 3
   gh pr checks <PR番号>
   gh run download <run-id> -n bot-pr-history-<run-id>
   ```
   期待：PR 1件（`autoMergeRequest` が null、承認なし）、PR checks が bot ブランチで起動、履歴 Artifact に `action=created`。
6. 重複防止の検証（任意）：手順5をもう一度実行し、新しい PR が作られず同じ PR に集約コメントが付き、履歴が `updated` または `unchanged` になることを確認。
7. 検証用 PR が不要なら、マージせずに `gh pr close <PR番号> --delete-branch`。

注意：`force=true` の実行は 120時間ゲートの基準時刻（Actions キャッシュ）を更新するため、次の定期巡回はその5日後になる。Cloudflare Pages は bot ブランチの push でプレビュービルドを作る可能性がある（ビルド回数を消費）。

## 5. 検証結果（ローカル）
- `node scripts/test-workflow-branch-policy.mjs`：107 checks, 0 failures（追加した Phase300/306 のルールは、変更前の HEAD のワークフローでは 17 件失敗することを確認済み）
- `node scripts/test-bot-pr-safety.mjs`（新規）：8 checks, 0 failures
- `node scripts/test-monitoring-phase295.mjs`：53 checks 成功、`test-question-notice-lifecycle.mjs`：32件成功
- actionlint 1.7.12（shellcheck 無し）：指摘 0、全 run ブロックの `bash -n`：構文エラー 0
- open-pr のブランチ処理をローカルの bare リポジトリ＋gh スタブで模擬：新規作成→`created`、同一内容→`unchanged`（push なし）、main 進行後→merge して `updated`、main 側で対象ファイル変更→衝突を巡回結果で解決、対象外ファイルの衝突→中止して失敗、のすべてが想定どおり
- `npm run validate:data`：errors=0、`npm run typecheck`：成功、`npm run lint`：エラー0（既存の警告のみ）
- `npm run build` は指示により未実行（PR checks で実行される）

## 6. 実地検証の結果（2026-12-03、親）

- 認証：nobeoka-mieruka に workflow スコープを付与（端末認証）。agate0354-admin の設定は変更していない。トークンは出力していない。
- push：`3b99e285`（.github/workflows の4ファイルのみ。actionlint 0件、test-bot-pr-safety 8件・test-workflow-branch-policy 107件成功）。
- 設定変更：Actions のワークフロー権限 `can_approve_pull_request_reviews` false→true（GitHub の「Actions によるPR作成・承認を許可」。既定権限は read のまま。ワークフロー側で承認・マージ操作は使わない）。リポジトリ変数 `BOT_PULL_REQUESTS_ENABLED=true`。
- preview（run 47000637619）：成功。substantive=false（確認日時のみ97件）、PRは作成せず、履歴 action=preview。
- always（run 47001063352）：成功。PR #1（bot/sync-council-data、作成者 github-actions、変更2ファイル：councilWatchedDocuments.json・sync-council-data-report.json、確認日時の更新のみ）。autoMergeRequest=null、レビュー0件。履歴 action=created ci=dispatched。
- PR checks（run 47001394105、workflow_dispatch）：成功。PR先頭コミット 7d8ac1c8 のチェックとして記録。
- 重複防止（run 47001728225）：未マージのPR #1 を巡回の基準にし、新しいPRは作られず同じPRを更新（action=updated）。PRは #1 の1件のみ。
- 補足：bot 作成PRで pull_request イベントの PR checks も起動したが、GitHub の仕様で「action_required」（管理者の実行承認待ち）。workflow_dispatch 側で検証済みのため承認は不要。
- PR #1 は実データ（確認日時）のみで、人による確認後にマージまたはクローズする（自動では行わない）。
