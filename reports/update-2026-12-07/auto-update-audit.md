# 自動更新基盤・GitHub Actions の監査（2026-12-07、Worker 9）

対象：`.github/workflows/*`（6本）と、そこから呼ぶ `scripts/auto-update/**`・`scripts/lib/city-site-fetch.mjs`・`scripts/run-archive-crawler.mjs`・`scripts/check-blocked-resume.mjs` ほか。
前回の記録：`reports/ops-ledger-2026-12-04/`（auto-update-live-verification.md・branch-protection-proposal.md・ops-ledger.md）。

守ったこと：リポジトリ設定・ルールセット・Secrets・権限は変更していない。ワークフロー実行の承認（Approve and run）もしていない。ブランチ保護は弱めていない。PR のクローズもしていない。GitHub へは読み取り（`gh run list`・`gh pr list/view`・`gh api` の GET）だけを行った。

## 0. 件数（前後）

| 項目 | 前 | 後 |
|---|---|---|
| ワークフロー | 6 | 6（新規なし） |
| 自動巡回の監視対象（archiveCrawlerTargets.json） | 27 | 37（政治資金の監視を10件追加） |
| validate:data の警告 | 28 | 38（追加した10件が、まだ巡回の状態ファイルに無いことの警告。初回の巡回後に消える） |
| 開いている bot の PR | 4（#18・#20・#22・#23） | 変更なし（クローズは管理者の判断） |

## 1. 取得した資料（すべて公式一次資料・各1回・3秒以上の間隔）

| URL | 取得日時（UTC） | HTTP |
|---|---|---|
| https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public.html | 2026-12-07T10:14:56Z | 200 |
| https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2025/index.html | 2026-12-07T10:15:05Z | 200 |
| …/public/teiki/2025/sonota/03sonotanoseijidantai_shikinkanridantai.html | 2026-12-07T10:16:45Z | 200 |
| …/public/teiki/2025/sonota/04sonotanoseijidantai_a.html | 2026-12-07T10:16:49Z | 200 |
| …/public/teiki/2025/sonota/04sonotanoseijidantai_ka.html | 2026-12-07T10:16:52Z | 200 |
| …/public/teiki/2025/sonota/04sonotanoseijidantai_sa.html | 2026-12-07T10:16:56Z | 200 |
| …/public/teiki/2025/sonota/04sonotanoseijidantai_ta.html | 2026-12-07T10:17:00Z | 200 |
| …/public/teiki/2025/sonota/04sonotanoseijidantai_na.html | 2026-12-07T10:17:04Z | 200 |
| …/public/teiki/2025/sonota/04sonotanoseijidantai_ha.html | 2026-12-07T10:17:09Z | 200 |
| …/public/teiki/2025/sonota/04sonotanoseijidantai_ma.html | 2026-12-07T10:17:13Z | 200 |
| …/public/teiki/2025/sonota/04sonotanoseijidantai_ya_wa.html | 2026-12-07T10:17:17Z | 200 |

ほかに、actionlint 1.7.12（Windows 版）を公式の GitHub Releases から取得し、公式の checksums.txt の SHA-256（6e7241b5…f6e9）と一致することを確認して、作業用フォルダで使った（リポジトリには入れていない）。

## 2. 項目ごとの監査結果

| 項目 | 状態 | 根拠・所見 |
|---|---|---|
| 公式サイトの巡回 | あり | update-council-documents（毎日 UTC 21:00）、sync-council-data・civic-archive-sync（毎日起動・120時間ゲート）、auto-update-dryrun（毎日 UTC 09:00）。許可ドメインを限定（city-site-fetch.mjs の ALLOWED_HOSTS、core/fetch.mjs の allowedHosts）。リダイレクト先も検査する。 |
| 定期実行の遅れ | 所見 | 実際の起動は cron から大きく遅れている。dry-run は UTC 09:00 の設定に対し 17:45〜17:52 に起動（約9時間遅れ）、update-council-documents は 21:00 に対し翌 01:57〜02:42（約5時間遅れ）。GitHub の schedule の混雑によるもので、取りこぼしはない。対応は不要だが、時刻を前提にした運用（「JST 18時に結果を見る」など）はしない。 |
| 新しい PDF の検出 | あり | fetch-nobeoka-council-documents.mjs（議案等審議結果）、sync-council-data.mjs（会議日程・意見書・委員会報告・質問通告・名簿）。新しいリンクは新規として PR に入る（2026-12-04 の PR #12 で実例）。 |
| SHA-256 による変更検知 | あり | city-site-fetch.mjs の sha256OfBuffer・sha256OfBufferForDiff（Cloudflare のメール難読化を正規化）。巡回・BLOCKED 監視・dry-run の各 Updater が contentHash を記録。 |
| 重複の防止・自動 PR | あり（dry-run を今回修正） | 3本（update-council-documents・sync-council-data・civic-archive-sync）は固定ブランチに1本の PR。dry-run 監査だけ、実行ごとに日時つきブランチで新しい PR を作っていた（下記 4）。 |
| CI の起動条件・必須チェック | 一部未設定 | pr-checks（validate:data・typecheck・lint・test・build）と workflow-lint（actionlint・ShellCheck）は pull_request と workflow_dispatch で起動。main のブランチ保護・必須チェックは未設定（ルールセット 28718650 は削除・強制 push の禁止だけ）。bot の PR では pull_request の実行が承認待ちになる（下記 3）。 |
| Cloudflare Pages のデプロイ | あり | Git 連携。PR ごとにプレビュー（#18・#20・#22・#23 は「Cloudflare Pages」チェックが SUCCESS）、main へのマージで本番。ワークフローからのデプロイはしていない。 |
| 失敗の通知 | 一部あり | sync-council-data の notify-critical（重大な取得エラーでジョブを失敗させ、GitHub Actions の失敗メールを使う）、各 open-pr の「Notify PR job failure」（ジョブ要約と ::error）。Issue を立てる通知はない。失敗メールは、定期実行の場合 cron を最後に変更した利用者に届く設定のため、管理者が受け取れているかを確認する必要がある（下記 6）。 |
| 404 | あり | 既存データは消さない。巡回は404が2回続くと possiblyRemoved（削除候補）として報告だけ。sync-council-data は url-change-suspected で旧版を残す（2026-12-04 の実例）。core/fetch.mjs は404を再試行しない。 |
| 403 | あり | city-site-fetch は再試行しない。fetch-nobeoka-council-documents.mjs は403も他のエラーと同様に3回まで（1秒・2秒間隔）再試行する（下記 7 の提案）。 |
| 429 | あり（県サイトを今回強化） | city-site-fetch：Retry-After を尊重し1回だけ再試行（Retry-After が無いと2秒）。core/fetch.mjs：2・4・8秒の指数バックオフ。共通ルールの「429では60秒以上待つ」より短い。今回、宮崎県サイトだけ60秒以上・2秒以上の間隔に強化した（下記 5）。 |
| 5xx | あり | city-site-fetch：2秒・5秒で最大2回再試行。core/fetch.mjs：指数バックオフ。sync-council-data は一時的な通信エラーなら正常実行として記録せず、翌日に再確認する。 |
| GREEN / YELLOW / RED | あり | scripts/auto-update/core/classify.mjs。schema 不一致・一次資料以外・異常値・取得エラー・到達不可は RED。削除候補・人の確認が必要なものは YELLOW。GREEN は「変更なし」か「公式ドメイン・schema 一致・本体に HTTP 200 で到達・異常なし」の新規・更新だけ。サーキットブレーカーあり（新規が50件超または既知の30%超）。 |
| 承認済みの自動反映ルール（GREEN のみ） | 守られている | GREEN の自動反映エンジン（integration/apply-green.mjs）は、AUTO_APPLY_GREEN=true でも書き込まない設計で、どのワークフローからも呼ばれていない。本番データ（src/data）は、すべて人が PR をマージしたときだけ変わる。自動マージ・自動承認は全ワークフローで禁止（test-workflow-branch-policy・test-bot-pr-decision-and-health で検査）。YELLOW・RED が自動で反映される経路はない。 |

## 3. bot の PR の CI が止まる件（重点）

### 3.1 現状（2026-12-07 確認）

| PR | ブランチ | 作成 | 変更 | pull_request の PR checks / Workflow lint | workflow_dispatch の PR checks |
|---|---|---|---|---|---|
| #18 | bot/update-council-documents | 2026-12-04 10:29 UTC | 7ファイル（councilDocumentSources・siteUpdate・sitemap・報告類） | action_required（実行 47316441420・47316441316） | success（47316439878）※PR のチェック一覧には出ない |
| #20 | bot/auto-update-dryrun-20261204175526 | 2026-12-04 17:55 UTC | reports/auto-update の5ファイル | action_required（47392218085・47392217931） | なし |
| #22 | bot/auto-update-dryrun-20261205175638 | 2026-12-05 17:56 UTC | 同上 | action_required（47550759180・47550759248） | なし |
| #23 | bot/auto-update-dryrun-20261206174937 | 2026-12-06 17:49 UTC | 同上 | action_required（47681468741・47681468809） | なし |

4件とも mergeable=MERGEABLE、mergeStateStatus=UNSTABLE。PR に表示されるチェックは Cloudflare Pages（SUCCESS）だけ。#18 は 12/4 以降の日次実行（12/5・12/6・12/7）で更新されていない（実質的な変更がなく、確認日時だけの更新だったため PR を更新しない判定）。

### 3.2 原因

- リポジトリ設定（GET で確認）
  - `actions/permissions/fork-pr-contributor-approval`：approval_policy = `first_time_contributors`
  - `actions/permissions/workflow`：default_workflow_permissions = `read`、can_approve_pull_request_reviews = `true`
  - Actions 変数：BOT_PULL_REQUESTS_ENABLED = `true`。Actions の Secrets：0件
  - ルールセット：28718650（削除・強制 push の禁止）だけ。従来のブランチ保護：なし。リポジトリは public、allow_auto_merge = false
- 実行の記録：PR #23 の pull_request の実行は actor・triggering_actor とも `github-actions[bot]`、conclusion = `action_required`。
- GITHUB_TOKEN で作った PR の pull_request 実行は、GitHub 側で「承認が必要な実行」として扱われ、管理者が Approve and run を押すまで動かない。
- **承認方針の設定を緩めても直らない見込みが高い。** 現在の `first_time_contributors` は public リポジトリで選べる最も緩い設定（これより緩い「承認不要」は無い）。また、github-actions[bot] が作った PR #13 は 2026-12-04 08:09 UTC にマージ済みで「初めての投稿者」ではなくなっているはずだが、その後の #20（同日 17:55）も承認待ちになった。つまり、初回投稿者の判定とは別に、GITHUB_TOKEN で作った PR そのものが承認対象になっている（実測からの判断。GitHub の内部仕様の公式文書は今回は確認していない）。
- workflow_dispatch で起動した PR checks（#18 では成功）は、PR のチェック一覧に結び付かず、必須チェックにもならない（2026-12-04 の記録どおり）。

### 3.3 管理者が取れる正当な選択肢（提案のみ。どれも実施していない）

| 選択肢 | 内容 | 利点 | セキュリティ上の注意・欠点 |
|---|---|---|---|
| A. 現状維持（手動で Approve and run） | bot の PR を開いて「Approve workflows to run」を押す | 設定変更なし。外部サービス・秘密情報なし。2026-12-04 に決めた方針どおり | 毎回の手作業。押し忘れると CI が動かない。必須チェックを入れた後は、押すまでマージできない（意図どおり） |
| B. GitHub App のトークン（推奨） | 管理者が自分のアカウントで GitHub App を作り（無料）、このリポジトリだけにインストール。App ID と秘密鍵を Secrets に登録し、open-pr ジョブで actions/create-github-app-token により短命のトークンを発行して PR を作る | App が作った PR は通常の pull_request として CI が動き、必須チェックを満たせる。トークンは1時間で失効。権限を contents・pull-requests の write に絞れる。人の個人アカウントに結び付かない | 秘密鍵の管理が必要（漏れると App の権限でリポジトリに書き込める）。App の権限は最小に。open-pr ジョブで npm ci など外部コードを動かさない現在の方針を維持すること。ワークフローの変更が必要（管理者の Secrets 登録後に別 PR で） |
| C. 細かい権限の PAT（fine-grained PAT） | 管理者が対象リポジトリ限定・contents と pull-requests の write だけの PAT を作り、Secrets に登録して PR 作成に使う | B より準備が簡単 | 管理者個人のトークンで、PR の作者が管理者になる（bot と人の区別が付かなくなり、自分の PR を自分でマージする形になる）。有効期限の更新が必要。漏えい時の影響が個人アカウントに及ぶ。B より推奨度は低い |
| D. 承認方針の変更 | Settings → Actions → General の「Approval for running fork pull request workflows」 | — | 現在すでに最も緩い `first_time_contributors`。上記のとおり、これで解消する見込みは低い。`all_external_contributors` などに厳しくする方向はあるが、問題は解決しない。勧めない |
| E. workflow_dispatch ＋ commit status | 現在 bot ブランチで起動している PR checks の結果を、`statuses: write` で PR の先頭コミットに `checks` という名前の commit status として書き込む | 外部の秘密情報が不要 | 必須チェックの名前を GITHUB_TOKEN を持つワークフローが自分で「成功」と書けるようになるため、必須チェックの意味が弱くなる（書き込むジョブに不具合があれば、未検証のコミットを成功扱いにしうる）。ルールセットで「期待する発行元（GitHub Actions アプリ）」を指定しても、同じ App なので区別できない。勧めない |
| F. bot の PR を作らない運用 | BOT_PULL_REQUESTS_ENABLED を外し、ジョブ要約・Artifact だけにする | CI 承認の問題が消える | 自動取り込みの利点を失う。新しい資料を人がローカルで取り込む必要がある |

推奨：当面は A を続け、手間が問題になったら B に移る。C・E は勧めない。どれを選んでも、自動マージ・自動承認は入れない。

## 4. dry-run 監査の PR が毎日増える問題（今回修正）

### 4.1 原因

auto-update-dryrun.yml の open-pr ジョブが、実行のたびに `bot/auto-update-dryrun-<日時>` という新しいブランチで PR を作っていた。さらに、run-*.json はファイル名と startedAt・finishedAt・lastCheckedAt が毎回変わるため、「reports/auto-update に差分があるか」の判定は常に「あり」になり、結果が同じでも毎日 PR が作られていた。

### 4.2 修正（最小限）

- ブランチ名を固定（`BOT_BRANCH: bot/auto-update-dryrun`）。ブランチと PR の操作は、update-council-documents・civic-archive-sync と共通の `scripts/auto-update/bot-pr/apply-data-pr.sh` に任せる（未マージの PR があれば main を取り込んで追加コミットし、本文を更新。無ければ新規作成。PR 作成に失敗したら、このジョブが作ったブランチだけを SHA 一致の確認後に削除。`--force` なし。push 先は `bot/` で始まるブランチだけ。PR に入れてよいのは `reports/auto-update` だけ）。
- 新しいスクリプト `scripts/auto-update/bot-pr/dryrun-substance.mjs`：今回の各 target の run-*.json を、比較元（未マージの記録 PR のブランチ、なければ main）の同じ target の最新の記録と比べる。日時の項目（startedAt・finishedAt・lastCheckedAt）を除いた内容と entries の並び順以外に違いがなければ「実質的な変化なし」とし、PR を作らない・更新しない（ジョブ要約に1行残す）。status.json（連続成功回数など）は判定に使わない。読めないレポートがある場合は安全側で「変化あり」。
- dryrun ジョブの権限に `pull-requests: read` を追加（未マージの PR を調べるだけ。書き込みは open-pr ジョブだけのまま）。
- open-pr ジョブは `needs.dryrun.outputs.substantive == 'true'` のときだけ動く。checkout は fetch-depth: 0（main の取り込みに必要）。
- テスト：test-workflow-branch-policy.mjs の dry-run の項目を、固定ブランチ・apply-data-pr.sh 経由・実質的な変化の判定に合わせて改め、判定の動作テスト（日時と並び順だけの違い＝変化なし、level の変化＝変化あり、比較元に無い target＝変化あり）を追加。

### 4.3 実データでの確認

| 今回の記録 | 比較元 | 結果 |
|---|---|---|
| #23（12/6） | main（#13 の 12/4 06:58 の記録） | 4 target とも「日時の項目だけが異なる」→ PR 不要 |
| #23（12/6） | #22（12/5） | 同上 |
| #22（12/5） | #20（12/4 17:55） | 同上 |
| #23（12/6） | #13 マージ前の main（07f7ebe6） | 4 target とも「内容が異なる」→ PR 作成（変化を正しく検知） |

### 4.4 修正後にクローズしてよい PR（管理者の判断。私はクローズしていない）

- **#20・#22・#23 の3件とも、クローズしてよい。** いずれも main（#13 でマージ済みの 12/4 の記録）から、日時の項目以外に違いがない（GREEN 50・YELLOW 2・RED 0 のまま。YELLOW 2件は未議決の12月補正予算案で、TASK-217・TASK-227 で対応予定）。中身は Artifact とこの記録で追える。
- クローズ後に残るブランチ（いずれも日時つき）は、管理者の判断で削除してよい：`bot/auto-update-dryrun-20261204175526`・`-20261205175638`・`-20261206174937`。以前の `bot/auto-update-dryrun-20261203111625`（PR #2、クローズ済み）・`-20261204070215`（PR #13、マージ済み）も残っている。
- 注意：新しい固定ブランチ `bot/auto-update-dryrun` の PR を「マージせずにクローズ」した場合、apply-data-pr.sh の既存の安全策により、次の実行は「取り込まれていないコミットが残っている」として失敗する。不要ならブランチを削除してから再実行する（update-council-documents と同じ運用）。

### 4.5 #18（bot/update-council-documents）

固定ブランチの正しい動作をしている（12/4 以降は実質的な変更がないため更新されていない）。CI は承認待ち。マージするには、管理者が Approve and run を押して PR checks・Workflow lint の成功を確認してからにする。

## 5. 政治資金の監視（Phase I の追加依頼）

### 5.1 現状

| 検知したいもの | 現状 | 仕組み |
|---|---|---|
| 新しい年の定期公表の目次（teiki/2026/） | 間接的にあり | election-fund-report（public.html）のハッシュ変更。public.html には年ごとの目次へのリンク（現在は teiki/2022〜2025）が並ぶため、新しい年のリンクが加われば変更として検知される。ただし「何が変わったか」は人が確認する |
| あ〜わの一覧への新しい団体 | **なかった → 今回追加** | 令和7年分の目次・資金管理団体・その他の政治団体（あ〜お〜や〜わの8ページ）の計10ページを、巡回のハッシュ監視に追加 |
| 追加公表・訂正のページ | 追加公表は間接的にあり | 追加公表（kaisan/…、「令和6年分追加（定期公表後）」など）は public.html と各年の目次にリンクが加わるため、ハッシュ変更で検知できる。訂正だけの独立したページは見当たらなかった（訂正は報告書 PDF の差し替えになるとみられる） |
| PDF の内容変更（SHA-256） | **なし（提案）** | politicalFundReports.json の75件の sourceUrl（PDF）のハッシュを記録・比較する仕組みはない |
| 既存の sourceUrl の404 | **定期実行ではなし（提案）** | check-external-links.mjs（手動実行）だけ。定期の監視はない |

### 5.2 今回入れたもの（小さく安全な追加だけ）

1. `src/data/archiveCrawlerTargets.json`：`political-fund-teiki-2025-*` の10件（category=politicalFund、existingImplementation=null）。URL は 1 節のとおり公式ページのリンクから取得し、すべて HTTP 200 を確認したもの。ハッシュの変化を検知するだけで、団体・金額・人物は登録しない。404が2回続けば削除候補（possiblyRemoved）として報告するだけで、データは消さない。
2. `scripts/lib/city-site-fetch.mjs`：宮崎県サイト（www.pref.miyazaki.lg.jp）だけ、要求の間隔を2秒以上（直前の要求からの経過時間で判定。既定は500ms）、429のときは Retry-After が短くても60秒以上待つ。延岡市サイトの既定値は変えていない。取得は従来どおり1件ずつ（直列）。
3. `src/types/archiveCrawler.ts`：データと validate-data.mjs では既に使っていた区分（politicalFund・compensation・publication）を型に追加（型の取りこぼしの修正）。
4. テスト：test-monitoring-phase295.mjs に、10件の登録・URL の重複なし・県サイトの間隔と429の下限の検査を追加。

### 5.3 検知結果の流れと、残る課題

- 巡回（civic-archive-sync、120時間ごと）は、新規・変更・削除候補を URL つきでジョブ要約に出す。ただし、**定期実行では巡回の状態（archiveCrawlerState.json）は PR に含めない**（create_pr=true の手動実行のときだけ）。PR になるのは BLOCKED 監視（blockedTaskWatch.json）の状態変化だけ。
- そのため、今回の10件の変化は「ジョブ要約に出る」までで、自動で PR にはならない。PR（YELLOW 相当の人の確認）にまで流すには、次のどちらかが必要（提案。TASKS.md の編集が要るため、今回は入れていない）：
  - (a) BLOCKED 監視に「令和8年分の定期公表待ち」などのタスクを作り、blockedTaskWatch.json に `detectionMode: "hash"`・`crawlerTargetId: "election-fund-report"` などで登録する（既存の仕組み。2026-12-02 の記録でも「必要になった時点で新規登録する」とされている）。
  - (b) 巡回の結果を GREEN/YELLOW/RED に分類する小さな Updater（scripts/auto-update/ の形式）を作り、politicalFund の変更・削除候補は必ず YELLOW にして dry-run 監査の PR に載せる。
- どちらの場合も、新しい団体・人物との結び付けは自動で確定しない（最大で YELLOW。人が確認）。

### 5.4 「公開終了」の表示（提案）

- politicalFundReports.json には、公表の終了を表す項目がない（項目：id・organizationId・fiscalYear・reportStatus・…・publishedDate・sourceTitle・sourceUrl・verifiedAt・notes）。
- 県の公表ページには、現在は令和4年分〜令和7年分の定期公表が並んでいる（政治資金規正法による公表期間は3年）。古い年の報告書は、いずれリンクが消え、PDF も404になると考えられる。
- 提案する項目（型・validate-data.mjs・表示を同時に変更する。今回は実装していない）：
  - `publicationStatus`：`"公開中" | "公開終了の疑い" | "公開終了" | "確認中"`（404が続いたら「公開終了の疑い」。人が確認して「公開終了」）
  - `publicationCheckedAt`：最後に公開状態を確認した日（更新日・確認日とは別）
  - `publicationEndedAt`：公開終了を確認した日（不明なら null）
  - 表示：「公開終了」の報告書は「現在も公表中」と書かず、「（公表期間終了。〇年〇月確認時点の内容）」と表示する。データは消さない。

### 5.5 新しい年の報告書が流れる道筋（Worker 12 の politicalFundTransactions.json を前提にした提案）

| 段階 | 内容 | 状態 |
|---|---|---|
| 1. 検知 | public.html に新しい年の目次（teiki/2026/index.html など）のリンクが加わる → election-fund-report のハッシュ変更。各一覧ページ（今回追加の10件）の変化で、新しい団体・差し替え（訂正）も検知 | **実装済み（ハッシュ監視まで）**。新しい年が出たら、監視対象のURLを人が新しい年へ置き換える。PR への接続は 5.3 の (a) か (b) が必要 |
| 2. PDF の取得 | 延岡市関係の団体の報告書 PDF だけを、県サイトの間隔（2秒以上・429で60秒以上）で1件ずつ取得。SHA-256 を記録し、既存の記録と比べる | 提案。CI で取得してよいが、取得した PDF はリポジトリに入れず、ハッシュと URL だけ残す |
| 3. 文字の抽出・OCR | 県の PDF は画像スキャンのため OCR が必要。**CI では OCR を動かさない**（Windows の既存スクリプト scripts/ocr-*.ps1 を管理者の端末で実行するか、目視で読む）。有料サービスは使わない | 提案（手作業） |
| 4. 明細行 | 抽出した明細は politicalFundTransactions.json に `verificationStatus: "unverified"` で入れる。原本との目視照合が済むまで verified にしない（自動で verified にする経路を作らない。validate-data で「unverified のまま確認日がある」などを検査） | 提案（Worker 12 のファイルの型に合わせる） |
| 5. 検索索引 | generate-search-index.mjs が明細を拾う場合も、unverified の行は「未確認」と明示するか索引に入れない | 提案 |
| 6. bot の PR | 1〜2 の結果は YELLOW として PR（固定ブランチ）に載せ、PR 本文に「人の確認が必要（自動確定しない）」と書く。3〜4 は人が別の PR で行う | 提案 |

## 6. 失敗の通知（提案）

- 現在は GitHub Actions の失敗メール（定期実行では cron を最後に編集した利用者に届く）とジョブ要約だけ。Issue は作らない。
- 提案：定期実行の各ワークフローに、失敗したときだけ動く小さなジョブを1つ置き、`issues: write` だけを与えて、同じ題名の Issue が開いていればコメント、無ければ作成する（重複防止）。本文は実行 URL とジョブ名だけ（秘密情報や取得内容は書かない）。
- 書き込み権限を新たに与えることになるため、今回は入れていない（管理者の判断を待つ）。入れる前に、管理者のアカウントの通知設定（Settings → Notifications → Actions の「Failed workflows only」）で失敗メールが届いているかを確認すれば、Issue なしでも足りる可能性がある。

## 7. そのほかの所見（提案）

- fetch-nobeoka-council-documents.mjs の fetchWithRetry は、403・404・429 を区別せず、1秒・2秒の間隔で3回まで再試行する。city-site-fetch.mjs（403は再試行しない、429は Retry-After）へ寄せるのが望ましい。
- city-site-fetch.mjs と core/fetch.mjs の 429 の待ち時間（2秒〜8秒）は、共通ルールの「60秒以上」より短い。今回は県サイトだけ強化した。延岡市サイトにも広げるかは、巡回の所要時間（ジョブのタイムアウト）との兼ね合いで判断する。
- dry-run の status.json の consecutiveSuccessfulRuns は、記録 PR がマージされないと main の値から毎回数え直すため、増えない（eligibleForAutoApply の判定にしか使っておらず、自動反映は無効なので実害はない）。
- dryrun ジョブの checkout は認証情報を .git/config に残したまま npm ci を実行している（読み取り権限のトークンのみ）。他のワークフローと同様に `persist-credentials: false` にする場合は、今回追加した bot ブランチの fetch が公開リポジトリなので認証なしでも動くことを確認してから行う。

## 8. 検証結果

- actionlint 1.7.12（全ワークフロー）：エラー0
- npm run validate:data：エラー0、警告38（既知28＋今回の10件が状態ファイルに未登録の警告。初回の巡回後に解消）
- npm run typecheck：成功
- npm run lint：エラー0（既知の警告のみ）
- npm test：成功（初回は test-human-action-ledger が失敗。運用台帳が validate:data の警告数を数えており、今回の10件で28→38になったため。reports/human-action-ledger.json・.md を再生成して成功。統合時に他の作業で警告数が変わった場合は、台帳を再生成する）
- npm run build：成功（ビルドで再生成された、日時だけが変わるファイルは元に戻した）
- ShellCheck は CI だけで動く。新しい run: ブロックは変数をすべて引用し、同じファイルへの連続したリダイレクトを使っていない（SC2086・SC2129 を避けた）。

## 9. 更新履歴の文案（updateHistory 用）

自動更新の dry-run 監査が毎日新しい記録 PR を作っていた問題を直し、1つの固定ブランチにまとめて、日時だけが変わった日は PR を作らないようにしました。あわせて、宮崎県選挙管理委員会の政治資金収支報告書（令和7年分）の目次と団体一覧10ページを定期監視の対象に加え、県サイトへのアクセス間隔を2秒以上にしました。
