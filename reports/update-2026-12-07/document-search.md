# 公開資料レジストリと公開資料検索（/documents/search）の基盤 — 2026-12-07

ブランチ：`upd/20261207-doc-search`（Worker 7）

## 既存の検索の棚卸し（重複実装の確認）

| 仕組み | 実体 | 内容 |
|---|---|---|
| 広報のべおか文字起こし検索 | `src/lib/kohoSearch.ts`、`src/pages/KohoSearchPage.tsx`（/koho-search）、`src/data/kohoOcrSearchIndex.json` | WinRT OCR／pdfjs抽出の結果から、あらかじめ定めたキーワード周辺の抜粋（ページ番号付き）だけを持つ索引。ページ全文は持たない方針 |
| サイト内横断検索 | `scripts/generate-search-index.mjs` → `src/data/searchIndex.json`、`public/search-index/manifest.json`＋分割ファイル（ビルド時生成・Git管理外）、`src/lib/search.ts`（/search） | 議員・議案・質問等の構造化データの横断検索。PDF本文は対象外 |
| PDFテキスト抽出スクリプト | `scripts/extract-pdf-text-pdfjs.mjs`、`scripts/extract-council-pdf-data.mjs`、`scripts/ocr-*-windows.ps1` | 抽出の道具。検索UIは持たない |
| 議案の原資料取得 | `src/lib/billSourceRetrieval.ts` | 議案の出典照合用。全文検索ではない |

**「政治資金PDFの全文検索」に当たる既存の仕組みは存在しなかった。** `fullText`／`全文` で検索したところ、該当は一般質問型の `fullText?`（未使用に近い任意項目）、広報のべおか関連の説明文のみで、政治資金のページ・ライブラリ（`src/lib/politicalFunds.ts`、`PoliticalFundsPage.tsx`、`PoliticalFundOrganizationDetailPage.tsx`）にPDF本文の索引・検索は無い。

## 件数（前→後）

- 公開資料レジストリ：0 → **380資料**（このブランチのデータ時点）
  - 一般質問通告書 43（うち本文索引 1）、決議・意見書 44（うち本文索引 2）、会議日程等 11、委員会活動報告 6
  - 広報のべおか 201（キーワード抜粋あり 192［OCR 176、PDF内蔵テキスト 16］、目録のみ 9［うち原資料破損 1、OCR未実施 4］）
  - 政治資金収支報告書 75（照合済み構造化データのみ。PDF本文は索引しない）
- 検索エントリ：0 → **3,031件**（ページ本文 3、広報のべおかキーワード抜粋 2,186［元索引2,187件から同一ページ・同一抜粋の重複1件を統合］、政治資金の構造化項目 842）
- 新規データファイル：`src/data/documentPageTexts.json`（ページ本文の抽出結果、3資料・3ページ）
- 参考：並行作業中の別ブランチ（政治資金の報告書141件）のデータで組み立てても、446資料・検証エラー0件だった（web.archive.org 経由の保存版URL 53件を含む）

## 取得した資料（試験抽出・3件のみ）

| documentId | URL | 取得時刻（UTC） | HTTP | 結果 |
|---|---|---|---|---|
| cwd-statement-resolution-93afc130e76b（非核三原則の堅持を求める意見書） | https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/27930.pdf | 2026-12-07T10:15:09Z | 200 | 1ページ、PDF内蔵テキスト抽出。SHA-256は既存記録と一致 |
| cwd-statement-resolution-48bcfea25248（地方財政の充実・強化に関する意見書） | https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/24335.pdf | 2026-12-07T10:15:10Z | 200 | 1ページ、同上。ハッシュ一致 |
| cwd-question-notice-1ad7202d64f2（第28回 12月8日 個人質問 通告書） | https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/29982.pdf | 2026-12-07T10:15:11Z | 200 | 1ページ、同上。ハッシュ一致 |

- 同一ホストへのリクエストは2秒以上あけた（スクリプトで制御。表の時刻は待機前に記録した値で、実際の要求時刻は数秒以内の後ろ）。
- 一括取得はしていない。抽出はpdfjs-dist（文字認識ではない）。日本語の字間あけの空白のみ除去し、それ以外は改変していない。
- 抽出結果は `verificationStatus: "unverified"`（原資料との目視照合は未実施）。

## 追加・変更したもの

- `src/types/documentRegistry.ts`（新規）：資料1件（documentId、title、category［15区分］、fiscalYear、calendarYear、publishedAt、sourceUrl、sourcePageUrl、fetchedAt、pageCount、contentHash［SHA-256］、extractionStatus［text／ocr／pending／failed］、verificationStatus［unverified／spot-checked／verified］、indexScope、sourceAvailability、organizationId、personIds、derivedFrom）と、ページ単位の検索エントリの型。
  - category は依頼の12区分に、既存の監視対象資料に合わせた3区分（決議・意見書、会議日程・委員会開催予定、委員会活動報告）を追加。
  - 政治資金の「令和6年分」は暦年のため、年度（fiscalYear）と分けて calendarYear に入れる。
- `src/lib/documentRegistry.ts`（新規）：
  - アダプタ：councilWatchedDocuments.json／kohoNobeokaIssues.json＋kohoOcrSearchIndex.json／politicalFundReports.json＋politicalFundOrganizations.json／documentPageTexts.json を実行時に共通スキーマへ写像（生成物を二重管理しないため、元データを更新すれば自動で反映される）。
  - 検証器 `validateDocumentRegistry`・`validatePageTextExtractions`：id重複・形式、日付、公式ホストのhttps URL（公式原本のインターネットアーカイブ保存版は可）、SHA-256、各status、ページ番号の範囲、抽出方法と資料の状態の整合、政治資金の本文索引禁止、OCR金額のconfirmed禁止など。
  - 検索 `searchDocumentRegistry`：異体字・全角半角・元号/西暦の表記ゆれを吸収、一致箇所の前後抜粋とハイライト、人物名→人物idの解決、種類・団体・人物・年の絞り込み、原資料への `#page=N` リンク。
  - `documentSearchUrl()`：他ページからのリンクURL生成（政治資金ページの「報告書全文検索」ボタン用）。
- `src/lib/searchTextNormalize.ts`（新規）：`kohoSearch.ts` にあった表記ゆれ正規化を切り出して共通化（kohoSearch.ts は再exportし、/koho-search の動作は変更なし）。
- `src/lib/politicalFundLabels.ts`（新規）：収支の費目名（詳細ページの表示ラベルと同じ文言）。
- `src/lib/documentRegistryLoader.ts`（新規）・`src/pages/DocumentSearchPage.tsx`（新規）：**/documents/search**（noindex、試験版）。索引はページ表示後に動的importで読み込み、初期表示のJavaScriptに含めない。結果に題名・資料の種類・ページ番号・「OCR（文字認識）」「PDF内蔵テキスト」「構造化データ」のバッジ・照合状況・原資料リンクを表示。OCR結果には誤認識の可能性の注記。金額は「原資料と照合済みの登録値」か「未確認の値」かを文字で表示。
  - URLクエリ：`q`、`category`（`political-fund` 等の別名可）、`org`（政治団体id）、`person`（議員id）、`year`（西暦）。例：`/documents/search?category=political-fund&org=pf-org-021`
- `src/App.tsx`（ルート追加）、`src/lib/seo.ts`（noindexのメタ情報）、`scripts/lib/public-routes.mjs`（STATIC_NOINDEX_PAGES に追加）、`src/pages/KohoSearchPage.tsx`（公開資料検索への案内リンクを1文追加）。
- `scripts/extract-document-page-texts.mjs`（新規、`npm run extract:document-pages -- <documentId>...`）：指定した資料だけを丁寧に取得し、ページ単位でテキストレイヤーを抽出して documentPageTexts.json へ書き込む。政治資金は拒否する。
- `scripts/validate-data.mjs`：公開資料レジストリの検証と、personIds の人物id存在確認を追加。
- `scripts/test-document-registry.mjs`（新規、`npm test` に追加）：14項目（検証器の正常・異常系、ヒット→`#page=N`、ハイライト、表記ゆれ、広報のべおかアダプタのOCR区別、政治資金の団体/人物id/費目/年での検索、金額の確認状況、個人情報を索引しないこと、リンクURL生成）。

## 政治資金（管理者追加要望への対応）

- 索引するのは：団体名・団体区分・代表者・関連人物・対象年・資料種別、`politicalFundReports.json` の総額（前年繰越・本年収入・本年支出・翌年繰越）と収入/支出内訳の費目名・金額のみ。
- 索引しないもの：PDF本文、寄附者の氏名・住所、会計責任者名（代表者・関連人物本人を兼ねる場合を除く）。
- 人物検索は氏名文字列の一致ではなく、members.json／formerMembers.json の人物idへ解決して団体の relatedMemberId と照合する（例：「稲田雅之」→ m01 → 代表者が別人の「いなだまさゆき後援会」がヒット）。
- 金額は `reportStatus: "確認済み"` の構造化データのみ confirmed。OCRで読み取った金額は型・検証器で confirmed を禁止（現時点でOCR金額は登録していない）。
- **費目の掲載ページ番号は構造化データに無い**ため、政治資金の結果は「掲載ページ未登録」と表示し、原資料PDFの先頭へリンクする（ページ番号を推測で付けない）。

## 未確認・残作業

- 政治資金の費目ごとの掲載ページ番号：`politicalFundReports.json` に項目が無い。追加するならスキーマ（型・validate-political-funds）側の変更が必要で、管理者の判断待ち。追加されれば `entriesFromPoliticalFundReports` で page に入れるだけで `#page=N` リンクになる。
- 県の政治資金PDFは別ブランチの調査で88件すべて画像PDF（テキスト層なし）。本文は個人情報のため索引しない方針なので、OCRも行っていない。
- `reports/update-2026-12-07/political-funds-pdf-list.json` は作業時点でこのブランチには無く（並行作業中の別ブランチにのみ存在）、取り込んでいない。同一覧は politicalFundReports.json の sourceUrl から作られており、統合後は本レジストリがアダプタで自動的に同じ報告書を登録する（pageCount・公表区分の取り込みは未実施）。
- ページ本文の索引は試験の3資料のみ。会議録・議案書・予算書・決算書・市長記者会見資料・市長公約・市議会だより・行政計画・パブリックコメントは区分のみ用意し、資料は未登録。
- 公式資料の本文を当サイトのJSONに保存することは、CLAUDE.mdの「公式資料の転載ではなく、必要な数値と要約のみを整理する」との兼ね合いがある。今回は議会の意見書・質問通告書の3ページに限り、画面には一致箇所の前後抜粋だけを表示している。対象を広げる前に、本文を保持してよい資料の範囲を管理者が決める必要がある。
- サイト内検索（/search）の索引へ /documents/search の入口ページを追加していない（searchIndex.json は統合担当が再生成するため）。必要なら `scripts/generate-search-index.mjs` の固定ページ一覧へ追加する。

## 更新履歴の文案

公開資料を横断して検索できる「公開資料検索（試験版）」を追加しました。議会の決議・意見書や一般質問通告書、広報のべおか、政治資金収支報告書（照合済みの収支項目のみ）を検索し、原資料PDFの該当ページを開けます。

## 検証結果（2026-12-07、このワークツリー）

- `npm run validate:data`：errors=0、warnings=28（既知の28件のみ）
- `npm run typecheck`：成功
- `npm run lint`：エラー0（既存の警告のみ）
- `npm test`：全件成功（test-document-registry 14件を含む）
- `npm run build`：成功（validate:seo 失敗0、validate:content エラー0）
- `npm run check:bundle-size`：エラー0・警告0（初期ロードJS gzip 142.9KB、基準141.9KB比+0.6%。索引は遅延チャンク）
- 画面幅ごとの目視確認（375〜1280px）は未実施。プリレンダリング済みHTML（dist/documents/search/index.html）に見出し・noindexが出ることのみ確認した。
