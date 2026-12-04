# 自動更新ワークフローの main 直接push廃止と自動PRへの移行（2026-12-04）

## 1. 背景

- `npm run check`（validate:data・typecheck・lint・build）しか通さずに main へ直接pushするワークフローが2本あった。
- 2026-12-03 の日次自動コミット `ef083dde`（第27回定例会の会議録公開を検知し、`blockedTaskClassification.json` 等を更新）の後、main で `npm test` が失敗する状態になった（`scripts/test-bill-phase147-r1-recount.mjs`、TASK-004 の状態に依存するテスト。修正は別PR）。
- 直接push経路では `npm test` が一度も実行されないため、テストが前提とするデータ状態をボットが壊しても誰も気づけない。
- 既に `sync-council-data.yml` で運用中の自動PR方式（固定botブランチ・1本のPRへ集約・PR checks 起動・自動マージなし）へ2本を移し、データは「人が CI を確認してPRをマージしたとき」だけ main に入るようにする。

## 2. 対象ワークフローの調査

### 2.1 Update council documents（`.github/workflows/update-council-documents.yml`）

| 項目 | 内容 |
|---|---|
| 起動 | `schedule: "0 21 * * *"`（毎日 UTC 21:00＝日本時間 6:00）、`workflow_dispatch` |
| 処理 | 議案等審議結果PDFの取得 → 議案・表決抽出 → 議案要約 → 会期要約 → 発言要約の台帳 → 検索インデックス → 会議録公開待ちの再確認（Phase114）→ 一般質問「予定」の会議録公開監視（Phase252、通知のみ）→ 運用台帳の再生成 → validate:data・typecheck・lint・build・release-check |
| 更新ファイル | `src/data/{councilSessions,councilDocumentSources,councilExtractionSources,billVotes,updateHistory,searchIndex,siteUpdate,blockedTaskClassification}.json`、`public/council-documents/**`（PDF）、`public/sitemap.xml`、`public/robots.txt`、`reports/{council-document-update-report.json,council-extraction-review.{json,md},question-transcript-publication.json,human-action-ledger.{json,md}}` |
| 旧反映方式 | 差分があれば `git add`（上記リスト）→ commit → main へ直接push（`permissions: contents: write` をワークフロー全体に付与） |
| 実績 | 2026-11-02〜12-03 の32件の自動コミットのうち、確認日時以外の変化を含むものは4件（11/28 第28回の審議結果PDF追加、11/29 資料一覧の変化、12/02 会期概要の更新、12/03 第27回会議録の公開検知）。残り28件は `lastCheckedAt`・`checkedAt`・`generatedAt`・`attemptCount`・`siteUpdate.lastUpdated` と、それを写したMarkdownレポートの日付だけの変化だった（新設の判定ロジックで過去コミットを再判定した結果）。 |

**直接pushしていた理由（コメント・履歴から）**

- 2026-08-02 の導入時（`7430d79e`・`870af532`）から「差分がある場合のみコミット・pushする」設計で、Cloudflare Pages が main からしか本番デプロイしないため、新しい議案PDF・審議結果を当日中に本番へ反映する（鮮度）ことを優先していた。
- `fetch-depth: 0` のコメント（`d4e17d67`）のとおり、sitemap.xml の lastmod を Git の最終コミット日から求めるため、データ変更を main のコミットとして残すことが前提になっていた。
- 2026-10-20（`953f0960`）に運用台帳の再生成を同じ実行に追加したのは、「日次の直接push後に台帳と実データがずれて Civic archive crawler の npm test が落ちた」ため。直接push経路にテストが無いことによる事故は今回が2回目。
- 当時はリポジトリ設定で Actions によるPR作成が許可されておらず、PR方式を採れなかった（Phase253）。現在は `BOT_PULL_REQUESTS_ENABLED=true` で sync-council-data.yml の自動PRが動いている（PR #1 がマージ済み）。

### 2.2 Civic archive crawler（`.github/workflows/civic-archive-sync.yml`）

| 項目 | 内容 |
|---|---|
| 起動 | `schedule: "0 19 * * *"`（毎日起動し、前回正常実行から120時間未満なら巡回をスキップ）、`workflow_dispatch`（force・mode・target・create_pr） |
| 処理 | 財政・人口・基金等の公式ページを実取得してハッシュ比較 → validate:data → BLOCKEDタスク監視（`check-blocked-resume.mjs`。承認済みハッシュから変化した監視対象だけ `review_required` へ遷移）→ 検索インデックス → AI候補生成（既定 rule-based、外部API不使用）→ 管理キュー → typecheck/lint/build/validate:seo |
| 更新ファイル | (a) BLOCKED監視：`src/data/blockedTaskWatch.json`、`reports/blocked-resume-check-report.json`　(b) 巡回・AI候補：`src/data/{archiveCrawlerState,archiveAiJobs,archiveAiCategoryCandidates,archiveRelationCandidates,archiveEntityExtractionCandidates,archiveAiSummaries,adminReviewQueue,searchIndex}.json` |
| 旧反映方式 | (a) は状態遷移があれば検証ゲート（npm test を含む）通過後に main へ直接push。(b) は `create_pr=true` の手動実行時だけ、日時付きブランチ `bot/civic-archive-sync-YYYYMMDDhhmmss` を毎回作ってPR作成 |
| 実績 | (a) の直接pushは 2026-10-23（`18571546`）と 2026-12-03（`b1d2c634`）の2回 |

**直接pushしていた理由**：(a) は「人による内容確認が必要」というメタ情報の更新だけで、人物経歴・金額・日付等の実データは書き換えないため低リスクと判断していた（旧コメント）。通知（review_required）を早く main に出す目的もあった。

## 3. 移行の設計

### 3.1 方針

- 2本とも main へは一切pushしない。push先はワークフローごとの固定botブランチだけ。
  - `bot/update-council-documents`
  - `bot/civic-archive-sync`（日時付きブランチの毎回作成を廃止）
- 既存の自動PR基盤（sync-council-data.yml）をそのまま踏襲する。
  - ジョブを「巡回ジョブ（読み取り専用、npm ci を実行、`persist-credentials: false`）」と「`open-pr` ジョブ（書き込み権限あり、npm ci を実行しない）」に分ける。
  - 巡回ジョブから `open-pr` ジョブへは、許可パス（allow-list）配下の変更ファイル＋PR本文＋メタ情報だけを Artifact で渡す。`open-pr` 側でも許可パス外・シンボリックリンクを含む payload を拒否する。
  - 未マージの自動PRがあれば新しいPRを作らず、同じブランチへ追加コミットし、PR本文を更新してコメントで知らせる。
  - PR作成・更新後に `pr-checks.yml`（validate:data・typecheck・lint・**test**・build）を `gh workflow run --ref <botブランチ>` で起動する。
  - 履歴は `record-history.mjs` で Artifact（`bot-pr-history-<run_id>`）とジョブ要約に残す。
  - `BOT_PULL_REQUESTS_ENABLED` が `true` でなければブランチもPRも作らず、ジョブ要約に検出結果だけを残す。
  - 自動承認・自動マージはしない（`gh pr merge`・`gh pr review`・`--auto` を使わない）。`--force` も使わない。
  - `${{ }}` は `run:` に直接展開せず、環境変数で渡す。
- PR #3（`feat/bot-pr-substantive-only`）が変更している `sync-council-data.yml`・`build-sync-pr-body.mjs` 等は編集しない。共通化は新しい小さなスクリプトで行った。
  - `scripts/auto-update/bot-pr/data-pr.mjs`：許可パスの差分を「実質的な変更／確認日時だけ」に分類し、PRを作る・更新するかを判定してPR本文と payload を作る（GitHubへは書き込まない）。判定規則は PR #3 の `decidePrAction` と同じ（PRが無ければ main と比較、PRがあればPRブランチと比較）。
  - `scripts/auto-update/bot-pr/apply-data-pr.sh`：`open-pr` ジョブから呼ぶ。固定botブランチへのコミット・push（`HEAD:refs/heads/$BOT_BRANCH` のみ、`bot/` で始まらない名前は拒否）とPR作成・更新。sync-council-data.yml の open-pr ステップと同じ手順（PR作成失敗時は、自分が作ったブランチをSHA一致時だけ削除）。

### 3.2 「実質的な変更」の判定（確認日時だけの変化ではPRを作らない）

| 種類 | 比較前に除くもの |
|---|---|
| JSON | キー `lastCheckedAt`・`checkedAt`・`generatedAt`・`lastUpdated`・`attemptCount`・`nextCheckAt`・`meetingDaysStatusCheckedAt`・`lastRunAt`・`lastSuccessfulRunAt`・`lastSuccessfulAt`（入れ子も含む）。civic-archive-sync ではAIジョブの `startedAt`・`completedAt`・`createdAt` も除く |
| Markdown レポート | ISO形式の日付・日時（`生成日:`・`確認日時:`・台帳表の確認日）。JSONから派生したレポートなので、実質的な変化は元のJSON側で検出される |
| `public/sitemap.xml` | `<lastmod>` |
| PDF・robots.txt 等 | 除外なし（バイト列が変われば変更） |

- 改行コード（CRLF/LF）だけの違いは変更とみなさない。
- 削除・新規ファイルは常に実質的な変更。壊れたJSONは全文比較になるため必ず変更扱い（検証ゲートでも止まる）。
- 過去の自動コミットで検証：11月の日次コミット（例 `2f291f2d`・`b4ed2fec`）は「PRを作らない」、`c4b9f8f1`・`ef083dde`・`b1d2c634` は「PRを作る」と判定される（`scripts/test-direct-push-migration.mjs` で回帰テスト）。2026-11-02〜12-03 の32件に当てはめると、PRの作成・更新が必要だったのは4件だけ。
- 手動実行（update-council-documents の `pr_mode=always`）では確認日時だけでもPRを作れる（検証用）。`pr_mode=preview` は本文だけ作る。

### 3.3 civic-archive-sync の扱い

- BLOCKED監視の状態変化（`blockedTaskWatch.json`・`blocked-resume-check-report.json`）は、mode・create_pr に関係なく自動PRに含める（旧：main へ直接push）。
- 巡回・AI候補データは従来どおり `create_pr=true` の手動実行時だけPRに含める（定期実行では含めない、最も保守的な既定値を維持）。
- 検証ゲートは validate:data・typecheck・lint・build・validate:seo・validate:content・release-check を維持し、`npm test` は PR checks 側へ移した（main 側の無関係なテスト失敗で、要人手確認の通知PRまで止まらないようにするため）。
- 120時間ゲート・cron・入力値の検証・AI処理の既定（外部API不使用）は変更していない。

## 4. 想定される問題と対策

| 問題 | 対策・現状 |
|---|---|
| 日次でPRが乱立する | ワークフローごとに固定ブランチ・1本のPRへ集約。確認日時だけの日はPRを作らず、既存PRへの追加コミットもしない（過去実績では月4回程度の更新）。 |
| 3つのbot（sync-council-data・update-council-documents・civic-archive-sync）が同じファイルを触って衝突する | 対象ファイルは次のとおり分離されている：sync-council-data＝`councilWatchedDocuments.json`・`sync-council-data-report.json`、update-council-documents＝議案・会期・資料・運用台帳と派生ファイル、civic-archive-sync＝`blockedTaskWatch.json`・archive系。重なるのは派生ファイル `src/data/searchIndex.json`（update-council-documents と、civic-archive-sync の create_pr=true 時）だけ。各実行は最新の main から派生ファイルを再生成し、botブランチへ取り込む際に main を merge して、許可パス内の衝突は今回の生成結果で解消する。PRが main と衝突（mergeable=CONFLICTING）していれば、確認日時だけの日でも取り込み直す。許可パス外で衝突した場合は中止してジョブ要約に出す。`siteUpdate.json`・`sitemap.xml` は update-council-documents だけが扱う。 |
| マージまで本番の鮮度が遅れる | 新しい議案PDF・会議録公開の反映は、人がPRをマージするまで本番に出ない。通知（会議録公開の UPDATE_CANDIDATE、WAITING_EXTERNAL 遷移、BLOCKED監視の review_required）は従来どおりジョブ要約に出し、PR本文の補足にも載せる。BLOCKED監視は main が更新されるまで毎回同じ遷移を検知するが、PRブランチと同じ内容なら追加コミットしない。 |
| 確認日時（lastCheckedAt）が main で古いままになる | 確認日時だけの更新は main に入らなくなる。サイト上の「最終確認日」はPRがマージされた時点の値になる。「確認したこと」の記録は各実行のジョブ要約・Artifact（council-document-update-report 等、90日保存）に残る。 |
| Cloudflare Pages の本番デプロイ | main へのマージ後に従来どおり自動デプロイされる。botブランチへのpushは Cloudflare のプレビューデプロイ対象になりうる（本番には影響しない）。 |
| GITHUB_TOKEN で作ったPRのCI | PRの `pull_request` イベントの PR checks は初回コントリビューター扱いで `action_required` になる。現在の運用方針どおり、Actions 画面で「Approve workflows to run」を押して承認する（push のたびに必要）。並行して `workflow_dispatch` で bot ブランチの PR checks を起動しているが、この結果はPRのチェック一覧には出ず、必須チェックにもできない（Actions 画面の pr-checks.yml の実行一覧で確認する）。GitHub App・PAT・新しい Secret は追加していない。 |
| クローズ（却下）された自動PRのブランチが残っている | `apply-data-pr.sh` は、開いたPRが無く main に取り込まれていないコミットが残る botブランチを再利用しない（却下した内容を復活させない）。人がブランチを削除してから再実行する。マージ済みブランチ（main の祖先）は main から早送りで再利用する。 |
| 書き込みトークンの露出 | 書き込み権限は `open-pr` ジョブだけ。そこでは npm ci 等を実行せず、main のスクリプトだけを動かす。npm を実行する巡回ジョブは読み取り専用で `persist-credentials: false`。 |

## 5. CIでの検証

- `pr-checks.yml`（変更なし、コメントのみ追記）：validate:data → typecheck → lint → **npm test** → build。人が作るPRは `pull_request`、botのPRは `open-pr` ジョブが `workflow_dispatch` で bot ブランチに対して起動する。
- 巡回ジョブ内の検証ゲート（validate:data・typecheck・lint・build・release-check 等）は維持し、失敗した場合はPRを作らない。
- 新しい静的テスト `scripts/test-direct-push-migration.mjs`（`npm test` に追加）：
  - すべてのワークフローと `scripts/auto-update/bot-pr/*` に main へのpush・自動マージ・自動承認・`--force` が無いこと
  - 書き込み権限を持つジョブは `BOT_PULL_REQUESTS_ENABLED` でジョブ単位に保護され、npm ci を実行しないこと（全ワークフロー）
  - 移行した2本の巡回ジョブが読み取り専用・`persist-credentials: false`・commit/push無しであること、固定ブランチ・共通スクリプト・PR checks 起動・履歴記録を使うこと
  - 実質的な変更の判定（単体テスト＋過去の自動コミットでの再判定）
  - Windows の autocrlf でも同じ結果になるよう、読み込んだ文字列の改行を正規化している

## 6. 障害時の対応

- 自動PRの作成・更新に失敗した場合：結果は Artifact（`update-council-documents-pr-payload`／`civic-archive-sync-pr-payload`、7日保存）とレポート Artifact に残る。main へは反映されていない。原因（許可パス外の衝突・クローズ済みブランチの残存・PR作成権限）をジョブ要約で確認し、必要ならbotブランチを削除して手動実行する。
- 自動PRのCIが失敗した場合：マージしない。原因がデータ（ボットの出力）ならローカルで修正してPRブランチへコミットするか、PRをクローズしてブランチを削除する。
- 急ぎで本番へ反映したい場合：自動PRを確認・承認（Approve workflows to run）し、CIが通ったらマージする。

## 7. マージ順序・残課題

- PR #3（`feat/bot-pr-substantive-only`）とはファイルが重ならないが、`package.json` の `test` 行（1行）を両方が変更するため、後からマージする側で1行の衝突解消が必要（両方のテストを残す）。
- `scripts/auto-update/bot-pr/data-pr.mjs` の判定規則は PR #3 の `decidePrAction` と同じ。将来、sync-council-data.yml も `apply-data-pr.sh` に寄せれば open-pr の手順を1か所にできる（今回は PR #3 との衝突を避けるため見送り）。
- `docs/auto-update-infrastructure-assessment.md` の「update-council-documents.yml のみ直接push」という記述は当時の評価として残している。
- actionlint はローカル環境で `npx --yes actionlint` が利用できなかったため未実行。YAML 構造は静的テスト（ジョブ分解・権限・ステップ）で確認した。
