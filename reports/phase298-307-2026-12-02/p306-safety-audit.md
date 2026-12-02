# Phase306：自動更新システム安全性監査

基準日：2026-12-02　対象：`.github/workflows/`（5本）、`scripts/sync-council-data.mjs`、`scripts/lib/city-site-fetch.mjs`、`scripts/auto-update/*`、`scripts/fetch-nobeoka-council-documents.mjs`、`scripts/run-archive-crawler.mjs`

方針：既存の仕組みを使い、新しい重複機構は作らない。修正は必要最小限。回帰テストは既存の `scripts/test-workflow-branch-policy.mjs` へ追記し、新規 `scripts/test-bot-pr-safety.mjs` を `npm test` に追加した。

## 1. 監査結果一覧

| # | 観点 | 結果 | 対応 |
|---|---|---|---|
| 1 | 危険トリガー（pull_request_target・issue_comment 等） | 使用なし。新規 pr-checks.yml も `pull_request`（読み取り専用トークン） | 不使用をテストで固定 |
| 2 | 権限：sync-council-data.yml | ワークフロー全体に contents/pull-requests write。npm ci・ビルドを書き込みトークン付きで実行 | **修正**：既定 read、巡回ジョブ read のみ（persist-credentials:false）、PR専用ジョブだけ write（npm ci なし） |
| 3 | 権限：civic-archive-sync.yml | ワークフロー全体に write | **修正**：既定 read、crawl ジョブ単位で write（main直接push・opt-in PR があるため write 自体は必要） |
| 4 | 権限：update-council-documents.yml | ワークフロー全体に contents: write、検証後に main へ直接 push | 未対応（既存の承認済み設計。ジョブが1つで、write の範囲は実質同じ）。将来 PR 方式へ移すかは要判断 |
| 5 | 権限：auto-update-dryrun.yml | Phase271 で既に最小権限 | 変更なし |
| 6 | スクリプトインジェクション（`${{ }}` を run に直接展開） | sync-council-data（force）、civic-archive（mode/target/create_pr/force、AI処理・コミット文・PR本文で step 出力を展開）、dry-run（target） | **修正**：すべて env 経由にし、choice 入力は許可値を case で検証。run 本文への利用者入力展開をテストで禁止 |
| 7 | サードパーティ action | なし（actions/checkout・setup-node・cache・upload/download-artifact の v4 タグのみ、GitHub 公式） | 未対応（推奨）：SHA ピン留め。リポジトリ設定 `sha_pinning_required=false` |
| 8 | Secrets の扱い | ARCHIVE_AI_* を env で渡すだけ。スクリプトはキーの有無（真偽）のみ参照しログ出力しない。GITHUB_TOKEN は GH_TOKEN env のみ | 問題なし。巡回ジョブではトークンを .git/config に残さないよう変更 |
| 9 | 外部入力：URL・ドメイン | 許可ドメインのみ取得、リダイレクト先も検査（city-site-fetch・fetch-nobeoka-council-documents） | **修正**：429 後の再試行だけタイムアウト無し・リダイレクト先未検査だったのを修正 |
| 10 | 外部入力：サイズ | 上限なし | **修正**：city-site-fetch に 80MB 上限（Content-Length と実サイズの二重確認） |
| 11 | 外部入力：Content-Type・形式 | 議案PDF（fetch-nobeoka-council-documents）は Content-Type と `%PDF-` を検証済み。sync-council-data は未検証（エラーページのHTMLを「PDF更新」としてハッシュ更新し得た） | **修正**：sync-council-data に `assessDownloadedContent`（0バイト・PDFのContent-Type・`%PDF-`）を追加。不合格は取得失敗として数え、既存ハッシュを書き換えない |
| 12 | 取得失敗時の処理 | 429/403/5xx の扱いは適切。ただし巡回スクリプトの異常終了が `| tee` で握りつぶされ、ジョブが成功扱いになっていた | **修正**：pipefail。カテゴリ単位の取得失敗は `::warning::` と PR 本文で通知 |
| 13 | 構造変化による誤削除 | 一覧ページが空・構造変更だと既存資料が一斉に「URL変更／削除の可能性」になる | **修正**：`listingAnomalyReason`（0件検出、または既存4件以上の過半数が一度に消失）で削除検知を停止し、要確認として報告 |
| 14 | PDF差し替え検知・ファイルハッシュ | SHA-256 比較で「更新」を検出（同URLの差し替え）、質問通告は ETag/Last-Modified/本文ハッシュも比較、Cloudflare メール難読化の誤検知対策あり | 問題なし（既存を流用） |
| 15 | データ破損防止：JSON 書き込みの原子性 | sync-council-data は直接上書き | **修正**：一時ファイル＋rename。他スクリプト（fetch-nobeoka-council-documents・run-archive-crawler 等）は未対応だが、CI では検証失敗時にコミットしないため影響はローカル実行時に限られる |
| 16 | 検証後のみコミット | update-council-documents：validate・typecheck・lint・build・release-check 後に commit。civic-archive の main 直接 push もフル検証後。sync-council-data：`npm run check` 成功時のみ PR 用データを渡す | 問題なし（PR 経路は PR checks で test も実行） |
| 17 | 更新競合（concurrency） | 全ワークフローに group あり（cancel-in-progress:false）。main へ直接 push するのは update-council-documents と civic-archive（BLOCKED監視）で cron を分離、非 fast-forward は push 失敗で安全側 | 問題なし。pr-checks は ref ごとに cancel-in-progress |
| 18 | 自動PRの重複防止 | 日時付きブランチを毎回作る方式だった | **修正**：固定ブランチ＋既存PRへ集約（Phase300） |
| 19 | 自動承認・自動マージ | 使用なし。リポジトリ設定 allow_auto_merge=false | 不使用をテストで固定（`gh pr merge`・`--auto`・`gh pr review`） |
| 20 | 不正な外部データ混入（PR本文） | 外部の題名をそのまま本文に載せると表崩れ・@メンション通知の恐れ | **対応**：本文生成で `|`・改行・HTML・`@`・バッククォートを無効化、URL は許可ドメインのみ |
| 21 | 実行ログの保存 | Artifact：巡回レポート 90日、dry-run 30日、議案更新 90日 | 自動PR履歴 Artifact（90日）を追加 |
| 22 | 障害時の復旧・ロールバック | `scripts/auto-update/integration/rollback-policy.md`（git revert 手順）が既存 | docs/auto-update-infrastructure-assessment.md §5 に自動PRの運用・障害時の復旧表を追記 |
| 23 | 自動PRの CI | GITHUB_TOKEN の PR では pull_request ワークフローが起動しない | pr-checks.yml を新設し bot が workflow_dispatch で起動（Phase300） |

## 2. 未対応・提案
1. update-council-documents.yml の main 直接 push（write トークンで npm ci・ビルドを実行）。現在は「機械的な URL 検出のみ（実質 GREEN）」として承認済みの設計。より安全にするなら、取得・検証ジョブ（read）と push ジョブ（write、npm ci なし）に分割する。
2. GitHub 公式 action の SHA ピン留め（Dependabot の github-actions 更新とセット）。
3. 他の取得スクリプトの JSON 原子的書き込み（共通ヘルパー化）。
4. civic-archive-sync.yml の自動PR（create_pr）は旧方式（日時付きブランチ・本文簡易）のまま。手動の明示指定時のみ動くため今回は変更していない。必要なら sync-council-data と同じ固定ブランチ方式へ揃える。
5. ブランチ保護（main）が無い。自動PRは人がマージする運用だが、PR checks を必須チェックにするにはブランチ保護（または ruleset）の設定が必要（人の判断）。

## 3. 検証
- `scripts/test-workflow-branch-policy.mjs`：107 checks / 0 failures（追加ルールは変更前 HEAD で 17 件失敗＝検出力あり）
- `scripts/test-bot-pr-safety.mjs`（新規、`npm test` に追加）：8 checks / 0 failures（PDF形式検証・構造変化ガード・本文サニタイズ・差分分類）
- actionlint 1.7.12：0 件、run ブロックの `bash -n`：0 件
- validate:data errors=0、typecheck 成功、lint エラー0。build は指示により未実行
