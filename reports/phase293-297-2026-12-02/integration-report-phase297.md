# 最新情報追加調査・高速化フェーズ 統合・品質監査レポート（Phase297、TASK-220）

実施日：2026-12-02　前提：Phase282〜292（TASK-215、コミット a43ef3e2）は完了・本番反映済み（Cloudflare Pages success）。
方式：4 worker並列（Phase293〜296）＋親による統合・品質監査（Phase297）。各workerの詳細は同じフォルダの `p293`〜`p296`。

## 1. Phase別の結果

| Phase | 内容 | 結果 |
|---|---|---|
| 293（TASK-218） | 政治資金収支報告書 令和7年分 | 宮崎県選管の2026-11-30定期公表で、収録21団体すべての令和7年分を原本照合・登録（21件）。pf-org-001（みうら久知後援会）の区分を「確認中」→「資金管理団体」に確定（県の資金管理団体一覧・原本p1）。pf-org-018 の代表者・会計責任者の交代を反映。blockedTaskWatch の TASK-016B を承認済みハッシュで更新、分類を COMPLETED に |
| 294（TASK-216） | 初期ロードJSの軽量化 | 初期ロードJS 3,047.4KB→522.3KB（gzip 447.5→141.9KB、br 323.3→117.7KB）。SEOの詳細ページ用ロジックを `seoDetail.ts` へ分離、`usePageTitle(seo)` 化、トップの件数をビルド時計算（`virtual:home-summary`）。基準値を引き下げ（534,798B／gzip 145,356B） |
| 295 | 自動更新・監視 | 9分野の監視状況を確認。市長交際費・広報のべおか・財政事情・監査（決算審査意見書ページ・監査RSS）の5ページを既存crawlerへ追加（20→25）。検知不具合3件を修正（質問通告の氏名照合 15/16→16/16、review_required の再通知、crawler の古いレポート・固定基準の問題）。回帰テスト53件追加。ワークフローは変更なし |
| 296 | 全データ鮮度監査 | 97ファイル：current 52／更新 1／未確認 1／対象外 43。7市比較の財政指標を令和5年度→令和6年度決算（7市×11項目）へ更新し比較ページの年度表記4か所を修正。日向市の特別職給料は令和7年度版が見つからず未確認 |

## 2. 親（Phase297）が統合時に行った変更

- 令和6年分 政治資金収支報告書の既存データ3件の読み誤りを訂正（原本画像を親が目視で再確認し、令和7年分の前年繰越額とも一致することを確認）：
  - pfr-pf-org-011-r6：前年繰越 40,000→400,000円、翌年繰越 100,000→460,000円
  - pfr-pf-org-021-r6：前年繰越 22,530→2,253円、本年収入 600,000→60,000円、翌年繰越 622,530→62,253円
  - pfr-pf-org-005-r6：本年収入 600,000→60,000円、前年繰越 624,965円・翌年繰越 684,965円を新規登録
- 公開文中の "null" を「未登録」へ（pf-org-006 令和7年分の注記）。
- `package.json` の test に `test-monitoring-phase295.mjs` を追加。
- blockedTaskClassification の TASK-016B から blockedReasonCode を除去（COMPLETED のため）、TASKS.md の旧状態行を件数集計に入らない表記へ。
- 運用台帳（reports/human-action-ledger.*）を再生成。
- 更新履歴 u211〜u214、TASKS.md（TASK-016B・216・218・220 DONE）、PROJECT_PLAN.md。

## 3. パフォーマンス比較（Phase294、詳細は p294-bundle.md）

条件：headless Chromium、Lighthouseモバイル相当（RTT 150ms、下り1.6Mbps、CPU 4倍遅延）、brotli配信、新旧ビルドを交互に各3回、375px・1280pxの中央値。

| 指標 | 改善前 | 改善後 |
|---|---:|---:|
| 初期ロードJS（gzip） | 447.5KB | 141.9KB |
| / の転送量 | 1,407KB | 359KB |
| / ・/bills/votes/ の load | 約7.6〜7.9秒 | 約2.1秒 |
| / ・/bills/votes/ の DOMContentLoaded | 約4.0秒 | 約1.9秒 |
| /finance/ の DOMContentLoaded | 4.7秒 | 3.8秒 |
| /members/m01/ の DOMContentLoaded | 4.8秒 | 4.2秒 |

- FCP・LCP はプリレンダリング済みHTMLで決まるため前後でほぼ同じ。
- 合計ブロッキング時間（TBT）は /、/bills/votes/、/questions/ で見かけ上増加。JSの増加ではなく、Google Fontsのスタイル適用後に発生する約0.95秒のレイアウト処理（改善前から存在）が、JS実行が早まったことで計測窓内の長いタスクとして数えられるようになったもの。別タスク（TASK-222）で対処する。ページ固有チャンクの先読みは TASK-221。
- /questions/ と /members/:id は、ページ自体が大量の記録データ（councilSpeechSummaries 4.7MB、billVotes 2.9MB）を読み込むため、改善幅は小さい。

## 4. 品質監査

| 検証 | 結果 |
|---|---|
| validate:data | errors=0、warnings=26（既存21＋新規監視対象5件の「未巡回」。初回の巡回で解消） |
| validate:political-funds | errors=0、warnings=0 |
| typecheck | 成功 |
| lint | エラー0、警告4（既存） |
| npm test | 全件成功（新規：test-seo-module-split 102件、test-monitoring-phase295 53件） |
| build | 成功（2,337ページ、validate-seo failures=0、validate-content errors=0、bundle-size エラー0／警告0〔引き下げ後の基準〕） |
| check:internal-links／broken-link-exposure／scan:era／citizen-status | 異常0（公開画面のクリック可能なリンク切れ0） |
| プリレンダリングHTMLの新旧比較（Phase294） | 2,340ページ中2,316ページ同一。差分24ページは同時期のデータ更新（政治資金22・他市比較・データの状態）によるもの |
| ブラウザ確認（Phase294） | 直接表示22URL・アプリ内遷移18件で title・robots・canonical がプリレンダリングと一致。検索（/search?q=予算 509件、トップの検索窓→/search?q=防災 193件）正常 |
| audit:hydration | 75URL：ハイドレーションエラー0、コンソールエラー0、クエリ未反映0 |
| audit:responsive（full） | 11幅×46ページ＝506組合せ：横スクロール0、TIMEOUT・ERROR 0。ISSUES 111組合せは既存のタップ領域の指摘（Phase292と同数） |

## 5. TASK-217・TASK-219

議案等審議結果ページ（/site/gikai/1456.html）は2026-11-27更新のまま（議案第73号のみ）。12月補正予算（議案第56〜61号）は12/18採決予定で未掲載、第28回の閉会後資料も未公開のため、両タスクとも WAITING_EXTERNAL を維持。第27回の会議録も未公開（TASK-004 維持）。

## 6. 未解決・ユーザー判断事項

- 政治資金：いのはなさとし後援会（現職 m02 と名称一致）・うちだりさ後援会（元議員 fm47 と名称一致）は TASK-016A の基準によりユーザー確認が必要なため未追加。はやせけんいち後援会は令和6年分の翌年繰越（368,644円）と令和7年分の前年繰越（3,368,644円）が原本どうしで食い違う（令和7年分は原本どおり登録し注記）。pf-org-006 の支出内訳1件（訂正印）、pf-org-010・017 の会計責任者（手書き）、pf-org-007 の代表者表記は未確定のまま。
- `.github/workflows/sync-council-data.yml` の案内文修正（Phase291）：GitHubトークンに workflow スコープが無いため未push（ローカルに保持）。
- BOT_PULL_REQUESTS_ENABLED の設定可否、crawler の変更通知を Issue にするか（Phase295 提案）。
- 令和9年度予算編成方針の掲載ページ不明。日向市の特別職給料（令和7年度版）未確認。
