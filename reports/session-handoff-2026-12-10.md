# 作業の引き継ぎと再開手順（2026-12-10 終了時点）

## 状態
- **main：** 8caa6b0a（PR #89〜#120 のうち、#114・#121 を除いてマージ済み）
- **未マージPR：**
  - #114 デザイントークン（配色・本文16px以上）：プレビューの品質監査（Actions run 48507580170）の結果を確認してからマージする
  - #121 議案ページのタイトル重複の解消：CI合格。プレビューの表示確認の後にマージする
  - #110・#70 自動更新のbot：管理者の実行承認が必要
  - #61 自動更新の dry-run：YELLOW のため保留
- **総合評価：** 40.1/100（`reports/completion-dashboard.json`、未測定は0点）。採点基準を監査する前の基準値は 48.3（`reports/completion-dashboard-baseline-2026-12-10.json`）

## 生成AI回答の評価（再開方法）
- **評価済み：**
  - `reports/ai-answer-eval/run-*.json` と `ledger-main.jsonl`（`--resume` 実行時）に記録している。上限（limited）や失敗で生成しなかった質問は、評価済みに数えない。
  - 実際の件数は `node scripts/eval-ai-answer.mjs --summarize --version=all`（版ごとの件数も表示）で確認する。
- **再開：** 次のコマンドで、評価済みを除いた次の20問を、1時間20回以内の間隔で評価する。
  ```
  node --experimental-strip-types scripts/eval-ai-answer.mjs --base=https://nobeoka-shisei-portal.pages.dev --resume --limit=20 --paced
  ```
  - 1日150回（`--budget`）で自動的に止まる。本日の利用量は `reports/ai-answer-eval/usage.json` に記録している。
- **注意：** 2026-12-10 16時より前の回答は版の記録がない（v0）。版ごとに集計し、新旧の回答を混ぜない。

## 品質監査（重い処理は GitHub Actions で実行する）
- **実行：**
  ```
  gh workflow run quality-audit.yml -f base=<URL> -f label=<名前> -f lighthouse=true
  ```
- **結果の取り込み：** `gh run download <番号> -D .claude/qa-<名前>` で取り込み、`reports/ui-audit/`・`reports/performance/` にコピーしてから `node scripts/build-completion-dashboard.mjs` を実行する。
- **改善前の結果：** `reports/ui-audit/templates-before.json`・`reports/performance/lighthouse-before.json`
- **改善後の結果：** run 48507580170（#114 のプレビュー、label=after-tokens）は終了時点で実行中。成果物は30日間保存される。
- **ローカルでのUI監査：** `scripts/audit-ui-templates.mjs` はテンプレートごとに途中保存し、利用可能メモリが5GB未満になると安全に止まる。重い処理は利用可能メモリ6GB以上で1つずつ実行する。

## 次回の最優先
1. run 48507580170 の結果を取り込み、#114 の前後比較（横スクロール0件の維持、16px未満の文字の割合、axe）を確認してから #114 をマージする。
2. 品質監査（label=after）を本番で実行し、ダッシュボードを更新する。axe の重大違反の残り（定義リスト・target-size）と、44px未満の操作要素（平均62.8個）を減らす。
3. 生成AI評価を `--resume` で再開する（1日150回まで）。検索の独立評価2（上位8件 91.0%、目標95%）の改善は、新しい改善用の質問で行う。
