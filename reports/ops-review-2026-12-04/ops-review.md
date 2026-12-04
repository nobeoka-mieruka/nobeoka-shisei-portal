# 運用改善：PR #1 の反映確認・自動PRの改善・第2段階の調査（2026-12-04）

This report supersedes the 2026-12-03 review, which was written while PR #1 was still unmerged.
- Rules followed: no direct changes to main, no auto-merge, no production setting changes, no reading or printing of Secrets, and no registration of unconfirmed political-fund data.

## 1. PR #1 の反映確認

| 確認項目 | 結果 |
|---|---|
| PR #1 の状態 | MERGED（2026-12-04 02:53 UTC、マージしたのは nobeoka-mieruka）。マージコミットは da687275102e847387b7aacf55874d049ca664ea |
| main に取り込まれた内容 | `councilWatchedDocuments.json` と `sync-council-data-report.json` の2ファイルが、PRの最新コミット（fcb5bea2）と完全に一致（git diff の差分0） |
| Cloudflare Pages（マージコミット） | completed / success |
| 本番サイト | 主要5ページが HTTP 200（/、/questions/、/members/m01/、/updates/、/political-funds/）。sitemap.xml のURLは2,267件で、ビルド結果と一致。/updates/ に「データの訂正記録」が表示されている |
| データ検証（main） | validate:data は errors=0、warnings=28（既存と同じ） |

## 2. 第1段階：自動PRの改善（ブランチ feat/bot-pr-substantive-only）

1. **確認日時だけの更新では、新規PRも既存PRへの追加コミットも行わない。**
   - 判定は `decidePrAction`（build-sync-pr-body.mjs）が行います。
   - 未マージの自動PRがある場合は、そのPRブランチの内容と比べて実質的な差分があるときだけ追加コミットします。
   - 従来は「PRが開いている」だけで毎回コミットしていました。
2. **次の場合は、これまでどおりPRを作成・更新します。**
   - 新規資料、内容の変更（ハッシュ・題名・状態など）、記録からの削除
   - 削除の疑い（status・missingStreak の変化）
3. **通信エラーは再試行し、取得エラーと構造変化は重要度で判定します。**
   - **通信エラーの再試行：** city-site-fetch.mjs で、タイムアウト・接続断・名前解決の失敗を1回だけ再試行します。通信エラーが3回続いた後は、サイト全体の障害とみなして再試行しません（実行時間の膨張を防ぐため）。
   - **重要度の判定：** classify-sync-health.mjs が ok／warning／critical を判定します。

     | 状況 | 重要度 | 翌日に再巡回するか |
     |---|---|---|
     | 今回だけ起きた通信エラー（5xx・429・タイムアウト） | warning | する |
     | 前回に続く通信エラー | critical | する |
     | 構造変化の疑い（anomaly）、構造の不一致、403、404 | critical | しない（同じ失敗通知を毎日出さないため） |
     | 一部の資料だけ取得失敗 | warning | しない |
     | 多数の資料で取得失敗（3件以上、かつ検出数の半分以上） | critical | しない |

   - **critical の通知：** 新しい notify-critical ジョブ（権限なし）を失敗させ、GitHub Actions の失敗通知を使います。PRの作成は止めません。
   - **翌日に再巡回する場合：** 「正常実行」として記録しないため、120時間ゲートが進まず、翌日の定期実行で再び巡回します。
4. **自動承認・自動マージは引き続き行いません。** 全ワークフローで `gh pr merge`・`gh pr review`・`--auto` を使っていないことを、テストで確認しています。
5. **その他：** PRに追加コミットが無かった場合（unchanged）は、PRへのコメントを投稿しません。

## 3. 第2段階（調査のみ）

### 3-1. main の「強制pushの禁止・削除の禁止」と、直接更新ワークフローへの影響

- **main へ直接 push しているワークフロー：**
  - update-council-documents.yml（`git push origin HEAD:main`）
  - civic-archive-sync.yml（`git push origin HEAD:main`）
- **影響：** どちらも通常の fast-forward push です。`--force` や main の削除は使っていません（civic-archive-sync の `FORCE_FLAG` は巡回スクリプトの引数で、git の強制pushではありません）。自動PRのワークフローが削除するのは自分の bot ブランチだけです。
- **結論：** ルールセットで main に「non_fast_forward（強制pushの禁止）」と「deletion（削除の禁止）」だけを設定しても、既存のワークフロー、Cloudflare Pages の自動デプロイ、管理者のローカルからの通常の push には影響しません。バイパスも不要です。
- **注意：** 「PRを必須にする」「必須チェック」を加えると、上の2つのワークフローの直接 push が失敗します。これらは別の段階で、PR方式への移行と一緒に検討します。
- **設定の手順（未実施、ユーザーの操作）：**
  - 画面：Settings → Rules → Rulesets → New branch ruleset で、対象を main、Enforcement を Active にし、「Restrict deletions」と「Block force pushes」だけをオンにします。
  - CLI：`gh api -X POST repos/nobeoka-mieruka/nobeoka-shisei-portal/rulesets` に、次の内容を送ります。
    - name=main-protect、target=branch、enforcement=active
    - conditions.ref_name.include=["refs/heads/main"]
    - rules=[{"type":"deletion"},{"type":"non_fast_forward"}]

### 3-2. PR checks の承認待ち（action_required）

- **原因：**
  - リポジトリの Actions の設定が `approval_policy=first_time_contributors` になっており、github-actions[bot] が作ったPRの pull_request 実行が承認待ちになります。
  - 2026-12-04 時点で、PR #2（auto-update-dryrun の自動PR）でも同じ状態です（run 47094326812）。
- **手動実行（workflow_dispatch）との違い：** workflow_dispatch の結果はPRのチェック一覧に表示されず、必須チェックにもできません（GitHub の公式ドキュメント「troubleshooting required status checks」）。必須チェックにできるのは、pull_request などで起動した実行だけです。
- **解消の方法：**
  - 当面：PRを確認する人が、PR画面の「Approve workflows to run」を押します。安全です。PR checks は読み取り専用でSecretsを使わず、pull_request_target も使わないためです。
  - 中期：PRの作成を、このリポジトリ限定で contents と pull_requests の書き込みだけを持つ専用の GitHub App のトークンで行います。App の作成と秘密鍵の登録はユーザーの作業です。App も承認待ちになるかどうかは、試験で確認が必要です。
  - 推奨しない方法：個人のトークン（PAT）を使うこと、承認の設定を緩めること（公開リポジトリのため、外部からのPRにも影響します）。

### 3-3. 不要な Vercel チェック

- **事実：**
  - main の各コミットに、Vercel アプリの check suite が「queued、実行0件」のまま残ります（マージコミット da687275 にもあります）。
  - このリポジトリには Vercel のデプロイ記録（deployments）も webhook もありません。
  - 公開は Cloudflare Pages です。
- **原因：** Vercel の GitHub App がこのリポジトリへのアクセス権を持っているものの、プロジェクトに紐付いておらず、実行されていません。
  - インストール一覧は、現在のトークンの種類では API から読めないため、画面で確認する必要があります。
- **解消の方法（ユーザーの操作）：** GitHub の Settings → Applications → Installed GitHub Apps → Vercel → Configure → Repository access で、このリポジトリを外します（「Only select repositories」に切り替えて除外します）。
  - Vercel を他のリポジトリで使っていない場合は、アンインストールしても構いません。
  - 必須チェックに入れていないため、マージの妨げにはなりません。ただし、PRの状態が「UNSTABLE」と表示される原因の一つです。

## 4. 確認で見つかった別の問題（今回は変更していない）

- **main の `npm test` が失敗しています。**
  - 2026-12-03 に、update-council-documents が第27回定例会の会議録の公開を検出し、main へ直接コミットしました（ef083dde）。
  - これにより TASK-004 が MANUAL_REVIEW_REQUIRED に移りました。
  - test-bill-phase147-r1-recount.mjs は、まだ SOURCE_NOT_PUBLISHED を期待しているため失敗します。
  - 直接 push するワークフローは `npm run check`（テストを含まない）しか実行しないため、検出されないまま main に入りました。
  - 対応として、会議録で議案第48号の採決方法などを人が確認・登録し、TASK-004 とテストを更新する必要があります。今回のPRの範囲外です。
- **PR #2（auto-update-dryrun、RED判定あり）が未対応のまま開いています。**

## 5. 政治資金の未登録候補7団体（登録はしていません）

2026-12-03 に一覧にしたものと同じで、変更はありません。
- 根拠は Phase299 の調査（reports/phase298-307-2026-12-02/p299-political-funds.json）です。
- 出典の17ファイルは、すべて 2026-12-03 に HTTP 200・application/pdf で取得できることを確認しました。
- 既存22団体との重複は0件です。

| 団体 | 対象 | 根拠 | 出典PDF（teiki/{年}/sonota/documents/{番号}.pdf。2025＝令和7年分） |
|---|---|---|---|
| 山本あけみ後援会 | m25 | 資金管理団体の指定「有」（届出者：山本珠美）、代表者も本人 | 2025/545、2024/545、2023/575 |
| 後藤もりみつ後援会 | m12 | 代表者が本人と同名 | 2025/176、2024/171、2023/174 |
| 中島よしはる後援会 | m15 | 代表者が本人と同名 | 2025/304、2024/296、2023/313 |
| みねだ克明後援会 | m23 | 代表者・会計責任者が本人と同名 | 2025/440、2024/435、2023/460 |
| 吉田茂仁後援会 | m26 | 代表者が本人と同名 | 2023/578 のみ（令和6・7年分は一覧に掲載なし） |
| 松本てつや後援会 | fm07 | 所在地が県議会公式サイトの本人の住所と一致 | 2025/428、2024/424、2023/448 |
| 三上毅後援会（解散） | fm04 | 資金管理団体の指定「有」（届出者：三上毅） | documents/93691/93691_20241118103627-1.pdf |

m12・m15・m23・m26 は根拠が氏名の一致だけです。氏名の一致だけで確定しない方針のため、登録の前に追加の根拠が必要です。
