# 政治資金 明細の収録状況の表示（TASK-235）と名寄せ・整合性の監査（2026年12月8日、Worker C）

ブランチ：`upd/20261208-pf-coverage`（origin/main a90d9597 から作成）

## 1. 明細の収録状況の表示（TASK-235）

### 実装
- `src/lib/politicalFundCoverage.ts`（新規）：JSONを直接読まない純粋関数。
  - `summarizeTransactionCoverage()`：登録報告書数・収支明細抽出済み・原本に個別明細の記載なし・収支0円・明細未抽出・公式資料取得不可・確認中・原本照合済み明細数・照合待ち明細数・検索可能企業数・取引相手の政治団体数・PDF閲覧可能数・年分の一覧
  - `buildCoverageMatrix()`：年分×政治団体の表と年分別の集計
  - `companySearchScopeNote()`：企業名検索の範囲の説明文（年分・件数をデータから作る）
- `src/components/politicalFunds/PoliticalFundCoveragePanel.tsx`（新規）：上記を表示する共通パネル。
  - 明細JSONは動的importで読み込む（ページの初期バンドルに含めない）。読み込み前は「読み込み中」と表示し、プリレンダリングのHTMLと初回描画を一致させる。
  - 表は自分の枠内（`overflow-x-auto`、`tabIndex=0`、`role=region`）でだけ横スクロールし、団体名の列は固定。
  - 各マスは記号と文字（✓照合済N件／○記載なし／◇収支0円／…未抽出・検索対象外／×取得不可／？確認中／－登録なし）で表し、色だけに頼らない。読み上げ用に年分・状態・PDFの有無の文章を付ける。
- `/political-funds`：既存の「収録状況」セクション（W11の資料の状況の下）にパネルを追加（`#pf-transaction-coverage`）。
- `/data-status`：既存の `SectionCard` で「政治資金収支報告書の明細の収録状況」を追加（`#political-fund-transaction-coverage`）。
- `src/lib/politicalFundTransactionsData.ts`：明細JSONだけを読み込む `loadPoliticalFundTransactionsFile()` を追加し、既存の `loadPoliticalFundUnifiedDataset()` もこれを使う（読み込みは1回で共有）。

### 状態の判定（報告書ごと）
| coverage.status | 明細 | 表示 |
|---|---|---|
| processed | 照合済みの明細あり | 明細抽出済み・原本照合済み（件数） |
| processed | 明細0件 | 原本に個別明細の記載なし |
| processed | 未照合の明細だけ | 確認中 |
| no-activity | － | 収支0円 |
| not-processed | － | 明細未抽出（企業名検索の対象外） |
| unavailable | － | 公式資料取得不可（今後この status が追加されれば自動で数える） |
| 上記以外・coverage なし | － | 確認中 |
| 報告書の登録なし | － | 「－」（0円・明細なしとして扱わない） |

PDF閲覧可能＝出典URL（https）があり、外部リンク監査でリンク切れと確認されていない報告書。

### 現在の集計値（main a90d9597 のデータ。画面はすべてデータから計算）
| 項目 | 値 |
|---|---|
| 登録報告書数 | 141件 |
| 収支明細抽出済み | 35件 |
| 原本に個別明細の記載がない報告書 | 11件 |
| 収入・支出ともに0円 | 42件 |
| 明細未抽出 | 53件 |
| 公式資料取得不可 | 0件 |
| 原本照合済み収支明細数 | 128件 |
| 検索可能企業数 | 16社 |
| 検索可能な取引相手の政治団体数 | 4団体 |
| PDF閲覧可能な報告書 | 141件 |

令和3・4年分の明細（Worker A・B）が統合されれば、件数・表・説明文は自動で変わる（テストで、未抽出1件を処理済みにすると件数・説明文・表が変わることを確認）。

### テスト
- `scripts/test-political-fund-coverage.mjs`（14件、`npm test` に追加）：件数を固定値と比べず、テスト内で独立に数え直した値と比較。表の各マス・年分別集計・説明文がデータに追随すること、未抽出のマスに「企業名検索の対象外」と書くこと、新しい status（unavailable）や未知の status の扱い、パネルが件数を直書きしていないことを確認。

## 2. 名寄せ・整合性の監査

### 監査スクリプト
`scripts/audit-political-fund-names.mjs`（`npm run audit:political-funds` の後半と `npm run audit:political-fund-names` で実行）。正規化は画面と同じ `normalizeCounterpartyName` を使う。

検出項目：normalized-mismatch／normalized-form（空白・全角英数・(株)㈱(有)等の略記の残り）／legal-form-variant（法人格の種類や前株・後株だけが違う名称）／kind-conflict（同じ名称が法人と名称非掲載などで登録）／alias-conflict／corporate-number／politician-id（人物データにないID＝氏名文字列での紐付け）／politician-link（団体のID紐付けと不一致）／name-only-link（氏名だけでIDの紐付けがない政治団体）／person-name-mismatch（warning）／org-alias-conflict／inter-group-by-name（収録済み政治団体と同名の相手先にIDの紐付けがない）。

テスト `scripts/test-political-fund-names.mjs`（10件、`npm test` に追加）：実データで error 0件、わざと崩したデータで各項目が検出されること。

### 結果（現データ）
- error 0件、warning 1件、名寄せ対象の相手先20件（法人16・政治団体4）。
- 正規化：全128件で `counterpartyNameNormalized` が原本表記の正規化結果と一致。（株）（有）有）、全角空白（「有限会社　河野印刷」）はすべて正式名にそろっている。「（有）河野印刷」13件と「有限会社　河野印刷」9件は同じ相手先として数えている。
- 法人格の表記だけが違う名称、法人と名称非掲載の両方に現れる名称、法人番号の不整合はなし（法人番号は全件未登録）。
- 人物の紐付け：全明細の `relatedPoliticianIds` が、団体の `relatedMemberId` と `organizationLinks` から導いた値と一致。氏名だけで紐付いた団体はなし（pf-org-001 は organizationLinks の mayor-01 で紐付け）。
- 政治団体の別表記：6団体に別表記があり、他団体の名称との衝突はなし。相手先の政治団体（国民民主党宮崎県総支部連合会など4団体）は当サイト収録の政治団体と同名ではない。
- warning：pf-org-022 の `relatedPersonName` が「うちだ りさ」（ひらがな表記）で、IDで紐付いた人物（fm47）の氏名「内田 理佐」と文字列が一致しない。紐付けはIDで正しく、表記の違いのみ。データは変更していない（必要なら表記をそろえるかは判断待ち）。

### 安全な修正
- `src/data/politicalFundOrganizations.json` の pf-org-006 の notes：12月7日の訂正と矛盾する旧文「総括表欄の手書き数字は判読が難しいが、項目別内訳の個別の金額は明瞭であり…」を、「令和6年分は2026年12月7日に収支の総括表と各内訳を読み直し、総括表の収入総額・本年の収入額・支出総額（いずれも136,950円）が内訳の合計と一致すること、収入（甲斐忠篤氏本人からの寄附）と支出の合計が前年・翌年繰越額（いずれも0円）と整合することを確認した。」に置き換えた。それ以外の文は変更していない。

### 資金の流れの図の団体名の重複（/political-funds/search）
- 原因：`FundFlowGraph.tsx` で団体名の `<text>` の中に `<title>`（省略前の全名）を入れているため、SVGの `textContent` を連結すると「小野挙後援会小野挙後援会」になる。
- 確認結果（375px、ビルド済みのページで確認）：画面上の表示は1回だけ（`innerText` も1回）。SVGは `role="img"` と `aria-label` を持つため、アクセシビリティツリーでも名前は1回だけで、重複はない。
- 指示どおり、画面上の表示にも読み上げにも重複がないため修正していない（テキスト抽出ツールでだけ見える現象）。抑えたい場合は、名前が省略されたときだけ `<title>` を出す小さな修正で対応できる。

## 3. 画面幅の確認
- `/political-funds`・`/data-status`（375px・1280px）：ページ全体の横スクロールなし（scrollWidth＝画面幅）。375pxでは表の枠（幅309px、内容539px）の中だけ横スクロールする。
- 途中で見つけた不具合：読み上げ用の `sr-only`（absolute配置）が横スクロール枠の外を基準に配置され、ページ全体が532pxに広がっていた。枠に `relative` を付けて解消した。
- `npm run audit:responsive:core -- --port=4423`：88組合せすべて PASS、横スクロール0件。
- 既存の不具合（今回の変更とは無関係）：`vite preview` では、変更していない `/finance` を含むすべての確認ページで React #418（ハイドレーション不一致）がコンソールに出る。
