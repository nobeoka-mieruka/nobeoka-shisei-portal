# 運用改善の記録（2026-12-04）

Rules followed: no direct commits to main, no auto-approval or auto-merge, no changes to or printing of Secrets, and no political-fund data registered without confirmation.

## 1. 提出したPRと推奨マージ順序

| 順 | PR | 内容 | CI（2026-12-04時点） | 重なるファイル |
|---|---|---|---|---|
| 1 | #5 fix/task-004-r8-27th-minutes | TASK-004：令和8年9月定例会の議案38件を会議録で確認登録 | **全項目成功** | #6 と updateHistory・searchIndex・searchIndexMeta |
| 2 | #3 feat/bot-pr-substantive-only | 自動PRを実質的な差分がある時だけ作成・更新、取得エラーの重要度判定（TASK-224） | TASK-004の既知の失敗のみ。#5 のマージ後に main と同期して再実行する | #4 と package.json（test の1行）、#7 と TASKS.md |
| 3 | #4 ci/direct-push-to-pr | main への直接pushを廃止し、自動PRへ移行（TASK-225） | 同上 | #3 と package.json |
| 4 | #6 data/political-funds-candidates | 政治資金5団体・11件の追加（TASK-226。中島よしはる後援会は再判定でUNR） | 同上 | #5 と updateHistory ほか（生成ファイルは同期時に作り直す） |
| 5 | #7（この記録） | TASKS・PROJECT_PLAN・調査台帳 | 同上 | #3 と TASKS.md の末尾 |
| — | #2（bot、dry-run監査） | RED は市の予算ページの一時的な非公開が原因（2026-12-04に再掲載。TASK-227） | 承認待ち | なし。監査結果は pr2-red-investigation.md 第6節に転記済み。PR #7 のマージ後にクローズする |

- PR #5 のマージ後、残りのPRを main と同期します（コンフリクトの解消、生成ファイルの作り直し、CIの再実行）。
- どのPRも、CIがすべて成功してから人がマージします。

## 2. main のブランチ保護（設定済み）

- ルールセット「main-protect (force push / deletion)」（id 28718650）を作成しました。
  - 対象は refs/heads/main で、有効（active）です。
  - 規則は deletion（ブランチ削除の禁止）と non_fast_forward（強制pushの禁止）の2つだけです。
  - バイパスは設定していません（管理者にも適用されます）。
- 既存の自動更新への影響はありません。
  - main へ push しているワークフロー（update-council-documents、civic-archive-sync）は、どちらも通常の fast-forward push で、`--force` も main の削除も使っていません。
  - 自動PRのワークフローが削除するのは bot ブランチだけで、ルールの対象外です。
  - ルールセット設定後の 2026-12-04 にも、update-council-documents の定期実行（run 47199470490）は成功しています。
- PRの必須化と必須レビュー数は設定していません。PR #4 による移行が完了するまでは行いません。

## 3. Vercel 連携（読み取りのみで確認）

- **現在の公開環境は Cloudflare Pages のみです。**
  - 本番 https://nobeoka-shisei-portal.pages.dev/ の応答ヘッダーは「Server: cloudflare」です。
  - リポジトリには Vercel の設定ファイルがありません（Cloudflare 用の wrangler.jsonc だけです）。
  - GitHub の deployments、environments、commit status にも、Vercel の記録はありません。
- **不要な Vercel チェックの正体：** 各コミットに Vercel アプリの check suite が「queued、実行0件」で付いています。Vercel の GitHub アプリがこのリポジトリへのアクセス権を持っているものの、Vercel のプロジェクトに紐付いていないためと考えられます。
- **解除の手順（管理者が手動で行います）**
  1. GitHub で nobeoka-mieruka アカウントにログインし、Settings → Applications → Installed GitHub Apps → Vercel の「Configure」を開きます。
  2. 「Repository access」が「All repositories」の場合は「Only select repositories」に切り替え、nobeoka-shisei-portal を選択から外して「Save」します。すでに「Only select repositories」の場合は、一覧から nobeoka-shisei-portal を外します（「×」）。
  3. 「Uninstall」は押さないでください。このアカウントの他のリポジトリの Vercel 連携に影響しないよう、このリポジトリだけを外します。
- **影響範囲**
  - このリポジトリの今後のコミットとPRに、Vercel の check suite が作られなくなります。
  - 本番の公開（Cloudflare Pages）、GitHub Actions、必須チェック（未設定）には影響しません。
  - 他のリポジトリの Vercel 連携や、Vercel 側のプロジェクトには影響しません。
  - 過去のコミットに残った queued の表示は消えないことがありますが、実害はありません。

## 4. PRチェックの承認方法（決定）

- 当面は手動承認方式とします。bot が作ったPRで PR checks が「承認待ち（action_required）」になった場合は、確認する人がPR画面の「Approve workflows to run」を押します。
- GitHub App への移行は保留とし、有料サービスや外部アカウントは作成しません。
- 手動実行（workflow_dispatch）の PR checks は、PRのチェック一覧に表示されず、必須チェックにもできません。必須チェックとして扱えるのは、承認後の pull_request の実行だけです。

## 5. 外部資料待ち

- TASK-217：12月補正予算の議決（12/18採決予定）
- TASK-219：第28回定例会の閉会後の資料
- TASK-227：12月補正（一般会計・企業会計）の12/18議決後の登録（予算ページは2026-12-04に再掲載済み）
- 2026-12-gian-73：第28回定例会の会議録の公開

## 追記（2026-12-04 午後）

- 自動更新の実機検証の結果と、bot の PR #11・#13 の処理方針は auto-update-live-verification.md に記録した。
- PR #11 は、記録を残したうえでクローズする。PR #13 は管理者がマージした（34e21fe4、監査記録のみ）。
- マージ済み（2026-12-04）：#3（31b3bf82）、#4（7de6afcf）、#10（9bb00005）、#12（07f7ebe6）、#13（34e21fe4）、#6（cdfb992b）。残り：#7（このPR）→ #8 → #9、#14（BLOCKED監視・ShellCheck整理）。
- TASK-217・TASK-219：議案ごとの議決日で登録する方式に見直した（12月11日の本会議追加を反映）。
