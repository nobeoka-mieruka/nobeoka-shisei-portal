# Phase294（TASK-216）初期ロードJavaScriptの実質的な軽量化

作成日：2026-12-02　対象：延岡市政見える化ポータル（Vite 8 + React 19 + React Router 7、プリレンダリング＋hydrateRoot）
機械可読版：`p294-bundle.json`　計測スクリプト：`p294-measure-perf.mjs`

## 結論

基準値を引き上げるのではなく、全ページ共通の初期ロードに入っていたデータを外した。
`npm run check:bundle-size`（index.htmlが必ず取得するJS）は **3,047.4KB → 522.3KB（-82.9%）、gzip 447.5KB → 141.9KB（-68.3%）、最大チャンク gzip 246.9KB → 102.7KB**。
基準値（scripts/bundle-size-budget.json）は改善後の実測値へ**引き下げ**た。

## 1. 初期ロードJS（index.htmlの静的import閉包）

| ファイル | raw | gzip | brotli |
|---|---|---|---|
| 改善前 assets/usePageTitle-CDgV5SYI.js | 1862.5KB | 246.9KB | 170.3KB |
| 改善前 assets/index-BAXqJ5A2.js | 1184.9KB | 200.6KB | 153.0KB |
| **改善前 合計** | **3047.4KB** | **447.5KB** | **323.3KB** |
| 改善後 assets/index-BqW944pN.js | 370.7KB | 102.7KB | 85.1KB |
| 改善後 assets/usePageTitle-Bpk_glTN.js | 151.5KB | 39.3KB | 32.6KB |
| **改善後 合計** | **522.3KB** | **141.9KB** | **117.7KB** |

## 2. 原因分析

- **共有チャンク usePageTitle-*.js（1,862.5KB）**：全74ページが `usePageTitle` → `src/lib/seo.ts` を静的importし、トップページ（エントリに同梱）も `getSeoForPath` を使うため、seo.ts の依存がまるごと初期ロードに入っていた。seo.ts は詳細ページ（/members/:id、/questions/:id、/bills/votes/:id、/council-documents/:id、/elections/:id など）のtitle・description導出のために councilSpeechIndex（286KB）、billVotesIndex（265KB）、councilSessions（197KB）、electionResults（107KB）、archiveMemberProfiles（97KB）、generalQuestions（92KB）、formerMembers、archiveMayors、archiveCouncilDocuments、mayorPressConferences.ts、politicalFund* 等を読み込んでいた。静的ページの導出（staticPageSeo）が実際に使うのは mayor・financeDashboard・mayorEntertainmentExpenses・compensationComparison・archiveCouncilLeadership・mayorPromisesIndex 程度だった。
- **エントリ index-*.js（1,184.9KB）**：HomePage.tsx が件数表示のためだけに billVotesIndex・councilSpeechIndex・generalQuestions・updateHistory（98KB、表示は最新4件のみ）を、さらに `dataCompletenessSummary.ts` 経由で archiveFiscalYears（416KB）・archiveMayorTerms（43KB）・archiveMayors を読み込み、モジュール評価時に集計していた。
- ヘッダー・フッター・BottomNav・SearchBar・analytics は軽量で問題なし。ページは既に React.lazy 化済み。

### データモジュールの配置（初期＝index.htmlの静的閉包）

| データモジュール | 大きさ(rendered) | 改善前 | 改善後 |
|---|---|---|---|
| archiveFiscalYears.json | 406.0KB | index(初期) | archiveFiscalYears |
| councilSpeechIndex.json | 279.0KB | usePageTitle(初期) | seoDetail |
| billVotesIndex.json | 259.2KB | usePageTitle(初期) | seoDetail |
| councilSessions.json | 192.7KB | usePageTitle(初期) | councilSessions |
| electionResults.json | 104.5KB | usePageTitle(初期) | electionResults |
| updateHistory.json | 95.3KB | index(初期) | UpdatesPage |
| archiveMemberProfiles.json | 95.0KB | usePageTitle(初期) | archiveMemberProfiles |
| generalQuestions.json | 89.8KB | usePageTitle(初期) | generalQuestions |
| formerMembers.json | 54.7KB | usePageTitle(初期) | formerMembers |
| archiveMayorTerms.json | 41.9KB | index(初期) | archiveMayorTerms |
| members.json | 40.9KB | usePageTitle(初期) | index(初期) |
| archiveMayors.json | 38.7KB | usePageTitle(初期) | archiveMayors |
| archiveCouncilDocuments.json | 36.0KB | usePageTitle(初期) | archiveCouncilDocuments |
| mayorPressConferences.ts | 25.2KB | usePageTitle(初期) | mayorPressConferences |
| archiveCouncilLeadership.json | 17.7KB | usePageTitle(初期) | usePageTitle(初期) |
| politicalFundReports.json | 16.6KB | usePageTitle(初期) | politicalFundReports |
| committees.json | 16.4KB | usePageTitle(初期) | committees |
| mayorEntertainmentExpenses.json | 14.7KB | usePageTitle(初期) | usePageTitle(初期) |
| archivePolicies.json | 14.5KB | usePageTitle(初期) | archivePolicies |
| politicalFundOrganizations.json | 13.8KB | usePageTitle(初期) | politicalFundReports |
| financeDashboard.json | 9.4KB | usePageTitle(初期) | usePageTitle(初期) |
| questionCollectionStatus.json | 8.9KB | usePageTitle(初期) | index(初期) |
| factions.json | 4.7KB | index(初期) | index(初期) |
| themes.json | 3.5KB | usePageTitle(初期) | index(初期) |
| mayorPromiseMeasuresIndex.json | 3.3KB | usePageTitle(初期) | usePageTitle(初期) |
| compensationComparison.json | 2.5KB | usePageTitle(初期) | usePageTitle(初期) |
| mayor.json | 2.5KB | usePageTitle(初期) | usePageTitle(初期) |
| mayorPromisesIndex.json | 2.4KB | usePageTitle(初期) | usePageTitle(初期) |
| photoDimensions.json | 1.7KB | usePageTitle(初期) | usePageTitle(初期) |
| dataCoverage.ts | 0.7KB | index(初期) | index(初期) |

## 3. 改善内容

1. **SEO導出の分割**：`src/lib/seo.ts` を静的ページ専用（全ページ共通・軽量）にし、動的セグメントを持つURLの導出を `src/lib/seoDetail.ts` へ移した（関数本体は無改変で移動。静的ページは両者とも同じ `staticPageSeo` を通るため結果は同一）。App.tsx で path に ":" を含む21ルートを描画する18ページファイルだけが seoDetail をimportし、プリレンダリング（entry-server）は全URLを seoDetail で導出する。
2. **usePageTitle(seo)**：フックが `getSeoForPath` を自前でimportすると詳細用導出が共通チャンクへ戻るため、ページが描画時に計算済みの SeoResult を引数で渡す形にした（72ページ）。引数省略時（404・検索）は静的導出。
3. **トップページ集計のビルド時算出**：`src/lib/homeSummary.ts` の `computeHomeSummary()`（従来HomePageで実行していた同じ関数・同じ入力データ）を、vite.config.ts の `homeSummaryPlugin` が Vite の `runnerImport` でビルド時に実行し、結果（約5.7KB）だけを仮想モジュール `virtual:home-summary` として埋め込む。クライアントビルドとSSRビルド（vite build --ssr）の両方が同じ設定を読むため、プリレンダリングHTMLとハイドレーション時の値は一致。今日の日付に依存する表示（会期の開催予定／開催中）は従来どおりハイドレーション後にページ側で算出。
4. **再発防止**：`scripts/test-seo-module-split.mjs`（102チェック、npm test の test-hydration-safety から実行）で「動的ルートのページは seoDetail を使う」「usePageTitle(seo)」「seo.ts・usePageTitle・HomePage・App・main が重いデータを静的importしない」「entry-server は seoDetail」「HomePage は virtual:home-summary」を固定。

manualChunks の追加や外部ライブラリの追加は行っていない（react-router の dev/prod ビルドはサイズ同一のため対象外）。

## 4. ページ単位のJS（エントリ＋ページ本体の遅延チャンクの静的閉包）

| ページ | 改善前 raw / gzip / br (KB) | 改善後 raw / gzip / br (KB) |
|---|---|---|
| / | 3047.4 / 447.5 / 323.3 | 522.3 / 141.9 / 117.8 |
| /questions/ | 7852.4 / 1298.3 / 858.1 | 6005.1 / 1058.7 / 702.4 |
| /finance/ | 3181.3 / 483.4 / 353.4 | 1311.2 / 239.8 / 192.1 |
| /members/m01/ | 11751.3 / 1631.1 / 1059.1 | 10936.4 / 1537.0 / 1013.2 |
| /bills/votes/ | 5924.1 / 676.0 / 442.1 | 3402.3 / 372.0 / 237.8 |
| /about/ | 3061.4 / 452.5 / 327.5 | 536.3 / 147.0 / 122.0 |
| /questions/:id | 6042.0 / 705.3 / 466.7 | 5173.5 / 601.5 / 413.6 |

## 5. 表示速度（headless Chromium、改善前後を1回ずつ交互に各3回、中央値）

計測条件：playwright-core の headless Chromium、CDP `Network.emulateNetworkConditions`（RTT 150ms・下り1,638.4kbps・上り750kbps＝Lighthouseモバイル相当）＋`Emulation.setCPUThrottlingRate` 4倍、キャッシュ無効・毎回新規コンテキスト、brotli q9 の簡易静的サーバーで改善前distと改善後distを別ポートで配信し、各ページ・各幅で before→after を交互に3回ずつ計測。ページ本体の遅延チャンク取得完了→networkidle→1.5秒待ってから記録。375px はモバイル（isMobile・DPR2）、1280px はデスクトップ表示。単位はms（転送量はKB）。

| ページ | 幅 | 版 | FCP | LCP | DCL | load | ページ本体チャンク取得開始 | JS取得完了 | JS実行(scriptMs) | TBT近似 | 転送量KB | JS転送KB |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| / | 375 | before | 1032 | 1748 | 4002.5 | 7598 | 203.2 | 3180.3 | 226.9 | 126 | 1407.2 | 351.2 |
| / | 375 | after | 992 | 1708 | 1939.2 | 2118.7 | 202.8 | 1807.8 | 189.6 | 1007 | 358.7 | 126.4 |
| / | 1280 | before | 996 | 2132 | 4035.6 | 7585.5 | 190.2 | 3157.2 | 222.9 | 123 | 1407.3 | 351.2 |
| / | 1280 | after | 972 | 1940 | 1909.8 | 2092.2 | 187.7 | 1778.8 | 250.9 | 966 | 358.7 | 126.4 |
| /questions/ | 375 | before | 1008 | 2720 | 5494.3 | 12706.5 | 5600.1 | 15161.3 | 402.2 | 196 | 2943.7 | 946.7 |
| /questions/ | 375 | after | 1016 | 2628 | 2752.7 | 12926.7 | 5409.9 | 15409.7 | 369.9 | 2567 | 2773.3 | 776 |
| /questions/ | 1280 | before | 988 | 2612 | 5543.2 | 12701.3 | 5655.6 | 15135.5 | 400 | 196 | 2943.9 | 946.7 |
| /questions/ | 1280 | after | 1000 | 2712 | 2792 | 12852.2 | 5367.8 | 15360.3 | 366.5 | 2534 | 2771.7 | 776 |
| /finance/ | 375 | before | 984 | 2052 | 4681.1 | 8412.3 | 4792.4 | 7803.1 | 244.1 | 137 | 1579.1 | 385.3 |
| /finance/ | 375 | after | 1060 | 2152 | 3825.4 | 7932.4 | 4012.7 | 7835 | 184.8 | 80 | 1402.4 | 208.6 |
| /finance/ | 1280 | before | 1028 | 2140 | 4656.6 | 8386.4 | 4757.1 | 7766.2 | 244.3 | 142 | 1579.2 | 385.3 |
| /finance/ | 1280 | after | 1008 | 2168 | 3762.9 | 7886.7 | 3991.7 | 7840.9 | 196.8 | 90 | 1402.4 | 208.6 |
| /members/m01/ | 375 | before | 1060 | 2396 | 4868.2 | 10217.6 | 5030.5 | 13059.6 | 421.2 | 134 | 2515.2 | 1166.5 |
| /members/m01/ | 375 | after | 1032 | 2308 | 4189.5 | 9898.1 | 4329.9 | 13428.3 | 388.3 | 142 | 2463.8 | 1115.2 |
| /members/m01/ | 1280 | before | 1064 | 2384 | 4791.8 | 10226.6 | 4902.5 | 13077.2 | 379.6 | 132 | 2515.1 | 1166.5 |
| /members/m01/ | 1280 | after | 1024 | 2336 | 4202.5 | 9896.2 | 4336.3 | 13442.4 | 450.3 | 154 | 2463.8 | 1115.2 |
| /bills/votes/ | 375 | before | 1028 | 1652 | 3923.6 | 7884.4 | 4060 | 8109.2 | 252.7 | 153 | 1512.9 | 480 |
| /bills/votes/ | 375 | after | 1004 | 1688 | 1932.4 | 2115.2 | 2042 | 6769.2 | 175 | 978 | 1289.7 | 256.8 |
| /bills/votes/ | 1280 | before | 1020 | 2128 | 3892 | 7870.2 | 3995.5 | 8093.8 | 224 | 124 | 1513.1 | 480 |
| /bills/votes/ | 1280 | after | 984 | 1952 | 1928.3 | 2103 | 2059.9 | 6833.3 | 194.3 | 886 | 1290 | 256.8 |

読み方：
- **DOMContentLoaded**（type=module のエントリJS取得・実行完了を待つ）は /・/bills/votes/ で約4.0秒→約1.9秒、/finance/ 約4.7秒→約3.8秒、/members/m01/ 約4.8秒→約4.2秒。**load** は /・/bills/votes/ で約7.6〜7.9秒→約2.1秒。**転送量**は / で 1,407KB→359KB。
- **ページ本体チャンクの取得開始**が早まった（/bills/votes/ 約4.0秒→約2.0秒、/finance/ 約4.8秒→約4.0秒、/members/m01/ 約5.0秒→約4.3秒）＝ハイドレーション開始の前倒し。
- FCP・LCP はプリレンダリング済みHTMLで決まるため改善前後とも同程度（約1.0秒／1.6〜2.7秒）。
- **JS実行時間（Long Animation Frame のスクリプト帰属時間 scriptMs）**は / 227→190ms、/finance/ 244→185ms、/bills/votes/ 253→175ms など減少。
- **TBT近似値**は / と /bills/votes/ で約0.13秒→約1.0秒、/questions/ で約0.2→2.5秒に増えて見えるが、増分はスクリプト帰属のないフレーム（Google Fonts の CSS 到着後のスタイル再計算・レイアウト。改善前も約0.95秒のフレームとして存在＝longFrameMs は前後同等）が、JS到着が早まったことで別タスクとしてlongtask計上されるようになった計測上の見かけ。JS実行量は増えていない（残課題参照）。
- /questions/・/members/m01/ の「JS取得完了」は約13〜15秒で前後ほぼ同じ。ページ自身が読み込む本文データ（generalQuestions・councilSpeechSummaries 4.7MB・billVotes 2.9MB 等）が支配的なため（残課題）。

## 6. 影響確認

- プリレンダリングHTML：改善前distの全2,340 HTMLと比較（アセットのハッシュ名・ビルド日時を正規化）し **2,316件が完全一致**。差分24件はすべて他workerが並行編集中のデータ（politicalFundReports/Organizations.json → /political-funds/ 22ページ、municipalityComparison.json → /compare/municipalities、/data-status）によるもの。トップページ（集計値）・全詳細ページの title/meta/JSON-LD/本文は同一。
- `npm run validate:seo`：failures=0 warnings=0（2,337ページ）
- `npm run validate:content`：errors=1 — /political-funds/pf-org-006 の本文に「null」がそのまま表示。他workerが編集中の src/data/politicalFundReports.json の注記（「両項目はnull（確認中）とした」）由来で、本変更とは無関係（**データ担当workerでの修正が必要**）。
- `npm run check:internal-links`：リンク切れ0件。check:broken-link-exposure・scan:era・test-text-quality・check-citizen-status-exposure も合格。
- `npm run audit:hydration`：75URL、ハイドレーションエラー0件・コンソールエラー0件・クエリ未反映0件。
- 追加確認（実ブラウザ）：直接アクセス22URLでハイドレーション後の title/robots/canonical がプリレンダリングHTMLと一致、クライアント側遷移18経路（/→/members/m01、/questions/→/questions/:id、/bills/votes/→:id、/council-documents/→:id、/mayor/policy-progress/→:id、/committees/→:id、/elections/→:id、/mayors/→:slug、/timeline/→:year、/people/→:slug、/themes/→:slug、/political-funds/→:id、/council-activity/→:id、/mayor/press-conferences/→:date、/members/former/→:slug、/policies/→:slug、/ordinances/→:slug、/bills/→:slug）で遷移後の title/robots/canonical が遷移先のプリレンダリングHTMLと一致、NG=0。
- 検索：/search?q=予算 509件表示、トップのヒーロー検索→/search?q=防災 193件、ヘッダーの検索リンクあり、ページエラー0。
- `npm run typecheck`（tsc -b）成功、`npm run lint`（oxlint）エラー0（既存の警告のみ）。
- `npm test`：test-human-action-ledger の1件（reports/human-action-ledger.json の再生成差分。本変更はこの台帳の入力に触れていない）以外すべて成功。&& で止まる後続4テストも個別実行で成功。
- `npm run build`：tsc・vite build・prerender（2,336ルート＋404）・validate:seo まで成功し、validate:content の上記1件（他worker由来）で停止。後続チェックは個別実行で全て合格。

## 7. 変更ファイル

- src/lib/seo.ts（静的ページ専用化）、src/lib/seoDetail.ts（新規）、src/hooks/usePageTitle.ts、src/entry-server.tsx
- src/pages/*.tsx 72ファイル（usePageTitle(seo)。うち動的ルート18ファイルは ../lib/seoDetail からimport）
- src/lib/homeSummary.ts（新規）、src/types/virtual-modules.d.ts（新規）、src/pages/HomePage.tsx、vite.config.ts、vite.analyze.config.ts
- scripts/bundle-size-budget.json（基準値を引き下げ）、scripts/check-bundle-size.mjs（--update時のコメント追記）
- scripts/test-seo-module-split.mjs（新規）、scripts/test-hydration-safety.mjs、scripts/test-count-consistency.mjs、scripts/test-mayor-promise-tracking.mjs
- 付随して再生成：reports/phase240-hydration.json（audit:hydration）

## 8. 残課題

1. ページ本体の遅延チャンクはエントリJSの実行後に初めて要求されるウォーターフォール。prerender.mjs でページごとに `<link rel="modulepreload">`（ページチャンク＋静的依存）を出力すれば取得開始を前倒しできる（build.manifest の出力と、帯域競合の評価が必要）。
2. /questions/・/members/:id・/questions/:id は各ページ自身が本文データ（councilSpeechSummaries.json 4.7MB、billVotes.json 2.9MB、generalQuestions.json 等）を読み込むため、ページ単位のJSは依然大きい。ページ専用の軽量インデックスや会期単位の分割JSON（fetch）化が次段階。/questions/ はプリレンダリングHTML自体も約400KB。
3. Google Fonts CSS 到着後のスタイル再計算・レイアウト（4倍CPU遅延で約0.95秒のフレーム、スクリプト外）が TBT 近似値を押し上げている。フォント読込方式（自己ホスト・サブセット化・preload）の見直しは別タスクで。
4. トップページ集計はビルド時に確定する（入力データ変更時は再ビルドが必要。従来もJSONをバンドルしていたため運用は同じ）。
