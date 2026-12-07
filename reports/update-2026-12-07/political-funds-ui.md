# 政治資金UI拡張（C・D・E・F・H）作業報告（2026-12-07、Worker 11）

ブランチ：`upd/20261207-pf-ui`（基点：`origin/feat/pf-full`。PR #17・#21 と PR #19 を統合したもので、32団体・141報告書）

## 件数（前→後）

| 項目 | 前 | 後 |
|---|---|---|
| 政治団体（politicalFundOrganizations.json） | 32 | 32（変更なし） |
| 報告書（politicalFundReports.json） | 141 | 141（変更なし） |
| 政治家ごとの6区分（新設） | なし | 公式資料確認済み 32人／関連団体確認中 6人／公開資料が見つからない 60人／公式資料公開待ち 0人／全文抽出未完了 0人／調査未実施 0人（計98人） |
| 内訳グラフを表示できる報告書（incomeBreakdown か expenditureBreakdown がある） | 0（グラフ機能なし） | 67件 |
| インターネットアーカイブ保存版を出典とする報告書 | 53件（ラベルなし） | 53件（「インターネットアーカイブ保存版（県の公表は終了）」と表示） |
| 出典リンクが切れている報告書（外部リンク監査 dataQualitySummary.json） | — | 0件 |
| 公表区分・訂正報告書・内訳の記載ページ・団体の別表記が登録された件数 | 0件 | 0件（このブランチには項目が無い。画面は「確認中」。Worker 6 のデータと統合されると自動で表示される） |
| 報告書の全文検索に対応した件数 | — | 確認中（文書検索が未統合。0件とは書いていない） |
| test-political-fund-profile.mjs のテスト数（ビルド後） | 16 | 26 |

## 取得した資料

| URL | 取得時刻（UTC） | HTTP | 目的 |
|---|---|---|---|
| https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2024/sonota/documents/023.pdf（HEAD） | 2026-12-07T10:12:34Z | 200（application/pdf） | 埋め込み表示が技術的に可能かの確認（その後、利用規約によりプレビューは不採用） |
| https://web.archive.org/web/20260714162734/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/025.pdf（HEAD） | 2026-12-07T10:12:38Z | 429 | 同上 |
| 同上（60秒以上あけて1回だけ再試行） | 2026-12-07T10:22:05Z | 429 | 同上（その後は試していない） |

新しいデータは登録していない（新しい出典はない）。

## 追加・変更した内容

### C. プロフィールの政治資金セクション（現職・元職議員、市長・歴代市長の全プロフィール）
- 団体カードに「団体の正式名称（収支報告書の記載どおり）」を追加した。`aliases` があれば「別の表記」も出す。区分は既存の表示を使う。
- 選んだ年分に「報告対象年」「公表日」「公表区分」「訂正報告書」を追加した。公表区分と訂正報告書は、項目が無ければ「確認中」と出す。「なし」とは出さない。収入総額・支出総額・前年繰越額・翌年繰越額は既存の表示を使う。
- 訂正報告書：`correctionReport`（{correctedOn, listingUrl, note}）があるか、`publicationType` が「訂正」なら「あり」と出す。訂正日・備考・訂正の公表ページへのリンク（新しいタブ）も出す。
- 「公式PDF（宮崎県ホームページ）」ボタンは新しいタブで開く。`breakdownSourcePages` があれば「収入の内訳（PDF Nページ）」「支出の内訳（PDF Nページ）」のリンクも出し、`#page=N` を付ける。出典・公表日・最終確認日とあわせて、共通部品 `PoliticalFundReportSource` にまとめた。
- 「報告書全文検索」ボタン：このブランチには `/documents/search` のルートが無い。そこで `POLITICAL_FUND_DOCUMENT_SEARCH_ENABLED = false`（src/lib/politicalFundProfile.ts）にしてボタンを出さず、「報告書の全文検索：準備中」と文字で示した。これでリンク切れは生じない。文書検索を統合したら true にすると、`/documents/search?category=political-fund&org=<団体ID>` へのボタンが出る。true にしたのにルートが無いと、テストが失敗する。
- 「団体ごと」と「年分ごと」を切り替えられるようにした（aria-pressed）。年分ごとの表示も団体別に並べ、金額は合算しない。
- 収録状況の下に、「調査の状況」（6区分）と説明を追加した。

### D. 政治資金ページ（/political-funds）
- サイト共通メニューの「お金を見る」に「政治資金（収支報告書）」を追加した。ヘッダーの「メニュー」はスマホとPCで共通。リンクの高さは既存と同じ min-h-11（44px）。PCで常に見える主要リンクとスマホ下部のナビは、項目数に余裕がないため変えていない。
- 絞り込みに「政治家の氏名（ふりがなでも可）」「政治団体名」の入力欄と「公表区分」を追加した。公表区分は定期公表・追加公表・訂正・解散団体から選ぶ。政治家別の表示でも対象年で絞り込めるようにした。
- 団体名とキーワードの検索で、`aliases`（公表資料での別の表記）も対象にした。
- 公表区分のデータが1件も無い間は選択肢を出さず、「公表区分：確認中」と説明を出す。
- CSVに「公表日」「公表区分」「訂正報告書」「訂正日」「出典の種類（保存版かどうか）」の列を追加した。
- 政治家別の一覧に6区分を表示した。6区分は全98人（現職・元職・歴代市長）を同じ基準で数える。

### E. PDFの閲覧（宮崎県ホームページの利用規約に合わせて修正済み）
- 県のPDFは複製も再配布もしない。リポジトリにも保存していない。
- サイト内のプレビュー（iframe・object・embed）は置いていない。保存版も同じ扱い。最初の版では iframe のプレビューと CSP への frame-src 追加を実装したが、利用規約が分かったため両方とも取り除いた。public/_headers は元のまま。
- どの報告書も、新しいタブで開く通常のリンクにした。表示名は「公式PDF（宮崎県ホームページ）」。ページ番号が分かる場合だけ `#page=N` を付け、ページを推測して付けることはしない。
- 各報告書の欄で、サイト内に表示しない理由（宮崎県ホームページの利用規約）を説明した。拡大・ページ移動・全画面はブラウザのPDF表示機能で使えることもあわせて書いた。
- web.archive.org の出典には、「インターネットアーカイブ保存版（県の公表は終了）」の表示名と、公表が終わった事情の説明を付けた。
- 画面のコードは pdf.js を読み込まない（pdfjs-dist は既存の scripts/ だけで使う）。

### F. グラフ
- 収入と支出の内訳を、既存の `FinanceBarChart` で1団体・1年分ずつ表示する（`PoliticalFundBreakdownCharts`）。
- null（未登録）の項目は描かず、0円の項目も棒にしない。グラフから外した項目の数は文字で示す。
- 「政治団体の内訳で、政治家本人の収入や支出ではない」「他の団体の金額とは合算していない」と明記した。

### H. 収録状況
- 新しく表示する項目：網羅調査で照合した政治家（98人）、本人との関係を確認できた政治団体（32団体）、全文検索に対応した件数（確認中）、内容を確認中の報告書（0件）、保存版で確認した報告書（53件）、出典リンク切れ（0件、外部リンク監査による）、データの最終確認日、網羅調査の確認日と範囲。年分別の件数は既存の表示を使う。
- 割合（％）は出さない。関連団体の総数が確定していないためで、その理由も画面に書いた。
- 6区分は #19 の状態から次のように対応付けた。スキーマの変更は、新しいファイル1件だけ。
  - 収支報告書確認済み・一部年度収録済み・解散済み（報告書あり）→ 公式資料確認済み
  - 関連団体確認済み・報告書未取得 → 全文抽出未完了（`awaitingPublicationPoliticianIds` にあれば公式資料公開待ち）
  - 全文検索の台帳を統合した後は、台帳に無い団体の報告書がある人も全文抽出未完了になる
  - 関連団体調査中 → 関連団体確認中
  - 資料公開期間終了、または網羅調査で照合したが関連団体が無い → 公開資料が見つからない（「政治団体や政治資金が無いという意味ではありません」と明記）
  - 網羅調査の対象外で、調査記録も無い → 調査未実施
- 新しいデータ `src/data/politicalFundSurveyCoverage.json`：既存の調査台帳 reports/political-funds-survey-2026-12-04/politician-ledger.json（98人、2026-12-05確認）から、政治家IDだけを書き写した。`awaitingPublicationPoliticianIds` は空。validate-data.mjs に、IDの実在・重複・日付の検証を追加した。

### 変更したファイル
- src/lib/politicalFundProfileCore.ts（純粋関数を追加：公表区分、訂正、内訳の記載ページ、別表記、保存版の判定、内訳の項目、6区分）
- src/lib/politicalFundProfile.ts（網羅調査のデータ、文書検索のフラグ）
- src/components/politicalFunds/PoliticalFundProfileSection.tsx
- src/components/politicalFunds/PoliticalFundReportSource.tsx（新規）
- src/components/politicalFunds/PoliticalFundBreakdownCharts.tsx（新規）
- src/pages/PoliticalFundsPage.tsx
- src/pages/PoliticalFundOrganizationDetailPage.tsx（公表日、公表区分、訂正、別表記、公式PDF、内訳グラフ）
- src/config/siteNavigation.ts
- src/data/politicalFundSurveyCoverage.json（新規）
- scripts/validate-data.mjs、scripts/test-political-fund-profile.mjs

politicalFundReports.json と politicalFundOrganizations.json は編集していない。Worker 6 の任意項目（publicationType・correctionReport・breakdownSourcePages・aliases）は、型を変えずに防御的に読んでいる。型定義は親側で統合する。

## 未確認・残課題
- 公表区分・訂正報告書・内訳の記載ページ・別表記：このブランチにはデータが無いため、すべて「確認中」か非表示になる。Worker 6 のブランチと統合した後、画面・絞り込み・CSVに反映されることを確認してほしい。
- 報告書の全文検索：文書検索（Worker 7）を統合した後に、`POLITICAL_FUND_DOCUMENT_SEARCH_ENABLED` と `POLITICAL_FUND_FULL_TEXT_ORGANIZATION_IDS` を設定する。
- 6区分の「公式資料公開待ち」：調査記録で指定した人がいないため、0人。

## 更新履歴の案
政治資金のページと各政治家のプロフィールで、報告書ごとに公表日・公表区分・訂正の有無・公式PDF（宮崎県ホームページを新しいタブで開きます）・収入と支出の内訳グラフを表示し、政治家ごとの調査状況を6区分で示すようにしました。県の公表が終わった年分は「インターネットアーカイブ保存版」と明記しています。
