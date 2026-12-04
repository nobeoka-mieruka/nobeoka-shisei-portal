# main のブランチ保護の確定案（2026-12-04）

**状態：提案のみです。設定は管理者の承認後に行います。**

前提として確認したこと：
- 直接pushの廃止（PR #4）を確認した。
- 自動PRの実機検証（auto-update-live-verification.md）を行った。
- actionlint・ShellCheck の CI（PR #10）が導入された。

## 1. 現在の設定（2026-12-04 確認）

| 項目 | 状態 |
|---|---|
| ルールセット 28718650「main-protect (force push / deletion)」 | active。main の削除と強制pushを禁止。例外なし（bypass_actors は空） |
| 従来のブランチ保護（branch protection） | なし |
| リポジトリの auto-merge | **無効**（allow_auto_merge=false） |
| Actions の承認方針 | first_time_contributors。bot の PR の pull_request 実行は、管理者の「Approve and run」待ちになる |
| GitHub Actions の PR 作成・承認の許可 | オン。bot の PR 作成に必要なので、オフにはできない |
| main に直接pushしているワークフロー | なし（PR #4 で廃止。test-direct-push-migration と test-workflow-branch-policy で検査している） |

## 2. 提案：ルールセットを1つ追加する（既存の 28718650 は変えない）

| 要件 | 設定 | 備考 |
|---|---|---|
| main への直接push禁止・PR経由を必須 | `pull_request` ルール | 管理者を含めて例外なし |
| 必須承認人数 0人 | `required_approving_review_count: 0` | 管理者が1人なので、自分のPRを自分でマージできるようにする。承認は人がマージボタンを押すことで代える |
| checks の成功を必須 | `required_status_checks` に `checks` | PR checks（データ検証・型チェック・Lint・全テスト・ビルド） |
| workflow-lint の成功を必須 | `required_status_checks` に `workflow-lint` | actionlint・ShellCheck（warning 以上で失敗） |
| 強制push禁止・main削除禁止 | 既存のルールセット 28718650 のまま | 変更しない |
| Bot による制限回避の禁止 | bypass_actors は空 | GitHub Actions（GITHUB_TOKEN）も管理者も例外にしない |
| 自動マージ禁止 | リポジトリ設定 allow_auto_merge=false を維持 | ルールセットではなく、リポジトリの設定。どのワークフローもマージしないことはテストで検査済み |
| main への追従を必須にするか | `strict_required_status_checks_policy: false` | true にすると、PRのたびに同期が必要になり、bot の PR が止まりやすい |

```json
{
  "name": "main-require-pr-and-checks",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["refs/heads/main"], "exclude": [] } },
  "bypass_actors": [],
  "rules": [
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false } },
    { "type": "required_status_checks", "parameters": {
        "strict_required_status_checks_policy": false,
        "required_status_checks": [ { "context": "checks" }, { "context": "workflow-lint" } ] } }
  ]
}
```

設定コマンド（**管理者の承認後**に実行する）：

```
gh api -X POST repos/nobeoka-mieruka/nobeoka-shisei-portal/rulesets --input ruleset.json
```

戻し方：GitHub の Settings → Rules → Rulesets で、このルールセットを Disabled にすれば、すぐに元に戻る。既存の 28718650 には影響しない。

## 3. 1人で管理できるか

- 管理者が作ったPR：`checks`・`workflow-lint` は自動で実行される。成功すれば、承認なしで管理者がマージできる。
- bot が作ったPR：pull_request の実行は「承認待ち」になる。管理者が PR の画面で **Approve and run** を押すと実行され、成功すれば必須チェックを満たす。
  - **実地確認がまだ：** 承認を API で行う操作は、作業環境の権限設定で拒否された。管理者に PR #13（または #11）で一度押してもらい、`checks` と `workflow-lint` が PR に表示されて成功することを確かめてから、設定する。
  - workflow_dispatch で起動したチェックは、必須チェックとして数えない（PR に結び付かないため）。CI を通すためだけの人のコミットは常態化させない。
- 緊急時：管理者はルールセットを一時的に Disabled にできる（設定画面の操作で、main への直接pushとは別）。
- 管理者が作業できなくなる設定（承認人数1以上、管理者も対象外にできない承認必須など）は、提案に含めていない。

## 4. 影響の範囲

- 日次の自動更新は、PR を作るだけで main に push しないため、止まらない。
- bot の PR は、管理者が Approve and run を押すまでマージできない。これは CI が失敗したものを本番に出さないための意図どおりの動作。
- Cloudflare Pages は main への反映（PR のマージ）でデプロイされる。この点は変わらない。
