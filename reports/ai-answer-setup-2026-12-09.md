# 生成AIによる出典付き回答（試験運用）の設定手順と仕組み（2026-12-09）

管理者の方針（2026-12-09）：既存の無料プランの範囲で Workers AI の接続・試験実装を承認。新規の有料契約・課金設定の変更・支払い方法の登録はしない。

## 管理者が行う画面操作（AIからは実行できない）
1. Cloudflare ダッシュボードで「Workers & Pages」を開き、プロジェクト `nobeoka-shisei-portal` を選ぶ。
2. 「Settings」→（Production 環境を選ぶ）→「Bindings」→「Add」→「Workers AI」。
3. 「Variable name」に `AI` と入力して保存する。
4. 反映のため再デプロイする（「Deployments」から最新の本番デプロイを「Retry deployment」、または main への次のマージで自動デプロイ）。
5. 確認：`https://nobeoka-shisei-portal.pages.dev/api/answer` を開き、`{"available":true,...}` と表示されれば有効。
- 設定前に、アカウントのプランが Workers Free であることを確認してください（Free では無料枠 10,000 Neurons／日を超えるとエラーになり、課金されません。Workers Paid の場合は超過分が $0.011／1,000 Neurons で課金されます）。アプリ側でも1日200回（環境変数 `ANSWER_DAILY_LIMIT` で変更可）、IPごとに1時間20回を上限にしています。
- 無効にする場合は、同じ画面でバインディング `AI` を削除して再デプロイする（画面は通常の検索だけに戻る）。

## 仕組み（公式ドキュメント確認：developers.cloudflare.com、2026-12-09）
- モデル：`@cf/qwen/qwen3-30b-a3b-fp8`（多言語、Workers Free で利用可。料金表：入力 4,625／出力 30,475 neurons per M tokens）。1回の回答（入力約3,000トークン・出力約400トークン）は約26 Neurons の見込みで、無料枠では1日あたり約380回が上限の目安。
- 根拠：サイト内検索の上位8件の公開データ（タイトル・説明・日付・本文の先頭300字・URL）。サーバーはビルド時に作った指紋（`public/data/answer-evidence.json`、SHA-256）と照合し、一字一句同じものだけを生成AIへ渡す。会議録の本文（非公開）は根拠に含まれない。
- 数値：生成AIに計算させない。回答中の数字が根拠にない場合は回答を表示しない。人物ごとの件数・討論・記名投票などの集計は、従来どおりプログラムで計算して表示する。
- 回答の各文に根拠番号を付けさせ、無い・範囲外の場合は表示しない。根拠から答えられない場合は保留し、通常の検索結果を表示する。
- 対策：プロンプトインジェクション（根拠は資料であり指示に従わない旨のシステム指示＋根拠の改ざん検知）、質問200字以内、20秒のタイムアウト、同じ質問の回答は1日キャッシュ、IPアドレスは保存しない（日付付きのハッシュで回数だけ数える）。
- テスト：`scripts/test-answer-core.mjs`（31件。サーバーを模擬環境で動かし、未設定時の案内・改ざんした根拠の拒否・根拠にない数字の拒否・上限を確認）。

## 追記（2026-12-09 夜）：接続方法の判断と接続後の評価

### バインディングはダッシュボードで追加する（設定ファイルでは追加しない）
- 本番の Pages Functions は、ダッシュボードで設定された環境変数を使っている（`CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_SITE_TAG`、`CLOUDFLARE_ANALYTICS_START_DATE` とシークレットの `CLOUDFLARE_API_TOKEN`。累計アクセス数の表示に使用）。
- Pages 用の wrangler 設定ファイル（`pages_build_output_dir` を含むもの）でバインディングを宣言すると、そのファイルがバインディングと環境変数の正となり、ダッシュボードの設定は編集できなくなる。ファイルに書かれていない環境変数が使えなくなる恐れがあるため、当サイトでは設定ファイルを使わない（リポジトリの `wrangler.jsonc` は Workers 用で、Pages の Git デプロイには使われていない）。
- したがって管理者の操作が必要（無料プランのまま。支払い情報の登録・プラン変更は不要）：
  1. Cloudflare ダッシュボード → Workers & Pages → `nobeoka-shisei-portal` → 設定（Settings）→ バインディング（Bindings）
  2. 「追加（Add）」→「Workers AI」→ 変数名 `AI` → 保存（Production。必要なら Preview にも同じく追加）
  3. デプロイ（Deployments）→ 最新の本番デプロイ →「再試行（Retry deployment）」で再デプロイ
  4. 確認：`https://nobeoka-shisei-portal.pages.dev/api/answer` を開き、`"available":true` になっていること
- 無料枠（1日10,000 Neurons）を超えた場合は課金されずエラーになり、画面は通常の検索結果のまま（「準備中」表示）。

### 接続後の評価（自動）
接続後に次を実行する（1回20問まで。1時間20回/IP、1日200回の上限内）：

```
node --experimental-strip-types scripts/eval-ai-answer.mjs --base=https://nobeoka-shisei-portal.pages.dev
```

`reports/ai-answer-eval-<日付>.json` に、回答率、出典一致率（[n] が根拠の範囲内）、数値一致率（回答中の数字がすべて根拠にある）、応答時間（中央値・最大）、利用量の概算（Neurons）が出力される。回答内容の正確さは自動では判定しないため、出力の回答と根拠を人が読んで確認する。

2026-12-09 時点の本番：`/api/answer` は `available:false`（バインディング未設定）。評価スクリプトの動作は本番に対して確認済み（全問 unavailable、通常検索のまま）。
