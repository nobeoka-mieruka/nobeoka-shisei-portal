# 自動更新・政治資金・高速化・信頼性強化 統合・最終品質監査レポート（Phase307、TASK-223）

実施日：2026-12-02　前提：Phase282〜297（a43ef3e2・0eb0d5cf）は完了・本番反映済み。
方式：5 worker並列（Phase299／301〜303／304／305／300＋306）＋親（Phase298・307）。各 worker の詳細は同じフォルダの `p299`〜`p306`。

## 1. Phase別の結果

| Phase | 内容 | 結果 |
|---|---|---|
| 298 | GitHub認証・ワークフロー修正 | リポジトリ所有者 nobeoka-mieruka＝作業アカウント（admin）を確認。トークンに workflow スコープが無く、`gh auth refresh -s workflow` の端末認証が2回とも期限切れ。**ワークフロー変更（.github/workflows/）は未push**（ユーザーの認証待ち）。agate0354-admin の設定には触れていない |
| 299 | 政治資金の追加調査 | うちだりさ後援会（pf-org-022、元議員fm47）を登録：所在地・電話番号が宮崎県議会の議員紹介ページ・本人公式サイトの後援会事務所と一致。いのはなさとし後援会は報告書に本人の氏名がなく所在地・電話も不一致のため UNR（UNR-PF-299-01）。報告書23件追加（令和5年分21・令和6年分1・令和7年分1）。令和4年分以前は県サイトで取得不可（404）。収録基準に合う未登録候補7団体を発見（ユーザー承認待ち） |
| 300 | 自動PR | 固定ブランチ `bot/sync-council-data`・既存PRへの集約・PR本文（差分・公式出典・検証結果・チェックリスト）・PR用CI（pr-checks.yml を bot が workflow_dispatch で起動）・履歴Artifact。自動承認・自動マージなし（テストで固定）。**実際のPR作成は workflow スコープ取得後**（ローカルで bare リポジトリ＋gh スタブによる5通りの模擬は成功） |
| 301 | フォント・TBT（TASK-222） | 原因＝Google Fonts CSS 適用後の全文書再レイアウト（CPU4倍で約1.1〜2.6秒）とフォント転送（初回0.9〜1.9MB）。Webフォントを廃止し端末の日本語ゴシック体へ（display=optional のため従来も初回はWebフォントで描画されていなかった）。文字サイズ・行間・太さは不変 |
| 302 | 一般質問ページ | 一覧・絞り込み候補・件数をビルド時計算（virtual:questions-archive）、検索用本文は遅延読み込み。ページ用JS 5,483KB→630KB |
| 303 | 議員詳細ページ | 議員別データをビルド時に分割（virtual:member-detail:<id>）。ページ用JS 10,415KB→192KB（m01）。表示内容は不変 |
| 304 | 訂正履歴 | /updates に「データの訂正記録」（src/data/dataCorrections.json）。当サイトの誤り／公式資料の訂正・差し替えを区別。13件（すべて当サイトの誤り）。政治資金の整合性監査 `npm run audit:political-funds` |
| 305 | 12月定例会の監視 | 既存の仕組みで検知可能なものを確認し、未監視だった市議会だより（1457.html）・議会RSSを crawler に追加（25→27）。確定日程は未掲載（案のまま）。TASK-217・219・004 は WAITING_EXTERNAL 維持 |
| 306 | 安全性監査 | 23観点。権限をジョブ単位に縮小、`${{ }}` の run 直接展開を env＋許可値検証へ、取得サイズ上限・429再試行のタイムアウト、PDF形式検証、tee による異常終了の握りつぶし解消、一覧構造変化時の一斉削除防止、JSONの原子的書き込み |

## 2. 親（Phase307）が統合時に行った変更

- 政治資金：worker 2名が提案した値を親が原本画像で目視確認のうえ適用。
  - pfr-pf-org-007-r6：前年・翌年繰越 未登録→1,550円（075.pdf p2、手書き）。
  - pfr-pf-org-016-r6：前年・翌年繰越 未登録→2,442円（362.pdf p2、印字1,442円を訂正印とともに2,442円へ書き直し）。確認中→確認済み。
  - pf-org-007：代表者「小ノ田 兼裕」→「小田 兼裕」、会計責任者「甲斐 菜子」→「甲斐 葉子」（当サイトの読み誤り。令和6年分075.pdf p1・令和5年分080.pdf p1）。訂正記録 corr-013 に登録。
- test-political-fund-audit：訂正記録の対象IDに政治団体IDを許可。
- package.json の test に test-monitoring-phase305・test-political-fund-audit・test-seo-module-split を追加。運用台帳を再生成。
- 更新履歴 u216〜u218、TASKS.md（TASK-222 DONE、TASK-223）、PROJECT_PLAN.md。

## 3. 件数

| 項目 | 前 | 後 |
|---|---:|---:|
| 政治団体 | 21 | 22（+1） |
| 政治資金収支報告書 | 41 | 64（+23） |
| 訂正データ（当サイトの誤り。政治資金の今回分） | — | 氏名2項目（1団体）。未登録値の新規登録2件 |
| データの訂正記録 | — | 13件 |
| crawler 監視対象 | 25 | 27 |
| 更新履歴 | 213 | 216 |

## 4. パフォーマンス比較（詳細は p301-303-perf.md）

条件：Phase294と同一（headless Chromium、RTT150ms・1.6Mbps・CPU4倍、brotli、新旧交互に各3回、中央値、375px）。

| ページ | 指標 | 改善前 | 改善後 |
|---|---|---:|---:|
| / | TBT近似 | 1,012ms | 114ms |
| /questions/ | 転送量 | 2,773KB | 478KB |
| /questions/ | JS取得完了 | 15.4秒 | 4.1秒 |
| /questions/ | LCP / CLS | 2.70秒 / 0.200 | 2.04秒 / 0 |
| /members/m01/ | 転送量 | 2,464KB | 309KB |
| /members/m01/ | JS取得完了 | 13.7秒 | 3.6秒 |
| /members/m17/ | TBT近似 | 2,016ms | 109ms |

FCP は全ページ約1.0秒で同等。/questions/・/members/* のプリレンダリングHTMLは本文・title・meta・canonical・JSON-LD が改善前と一致。

## 5. 品質監査

| 検証 | 結果 |
|---|---|
| validate:data | errors=0、warnings=28（既存26＋新規監視対象2件の未巡回） |
| validate:political-funds | errors=0、warnings=0（整合確認64件） |
| audit:political-funds | 報告書64件・22団体、error=0（acknowledged 1＝pf-org-015 の原本どうしの相違） |
| typecheck | 成功 |
| lint | エラー0（既存警告のみ） |
| npm test | 全件成功（新規：test-bot-pr-safety、test-monitoring-phase305 36件、test-political-fund-audit 13件、test-seo-module-split 107件） |
| build | 成功（2,338ページ、validate-seo failures=0、validate-content errors=0、bundle-size エラー0／警告0、内部リンク切れ0、公開画面のリンク切れ0） |
| audit:hydration | 75URL：ハイドレーションエラー0、コンソールエラー0、クエリ未反映0 |
| audit:responsive（full） | システムのメモリ不足で途中停止（506組合せ中377組合せ完了：320〜1024pxの全46ページ＋1280pxの一部）。TIMEOUT・ERROR 0。ISSUES は各幅9ページで Phase297 と同じページ（既存のタップ領域の指摘） |
| 性能 worker の5幅確認 | 375/390/430/768/1280px × 5ページ：横スクロール0、コンソールエラー0、検索件数が改善前と一致 |
| actionlint | 指摘0件 |

## 6. 未解決・ユーザー判断事項

- **workflow スコープ**：別ターミナルで `gh auth refresh -h github.com -s workflow` を実行（端末認証）。その後、親が .github/workflows の変更を push し、Actions の「PRの作成を許可」設定（`can_approve_pull_request_reviews=true`、既定権限は read のまま）・`BOT_PULL_REQUESTS_ENABLED=true` を設定して、実際の自動PR作成と pr-checks の起動を確認する。
- **政治資金の未登録候補7団体**（公式記載上の関連あり、承認範囲外のため未登録）：山本あけみ後援会（m25）、後藤もりみつ後援会（m12）、中島よしはる後援会（m15）、みねだ克明後援会（m23）、吉田茂仁後援会（m26）、松本てつや後援会（fm07）、三上毅後援会（fm04、解散）。根拠不足5団体・政党支部の扱いも判断待ち。
- **ブランチ保護**：main にブランチ保護が無く、pr-checks を必須チェックにするには設定が必要。
- 提案（未実施）：会期中の巡回間隔短縮（Phase305）、update-council-documents の権限分離・action の SHA 固定（Phase306）、TASK-221（modulepreload）、他の長い一覧への content-visibility 展開。
- 本番反映後に iOS・Android 実機で書体を目視確認すること。
