# Worker 05：人口・統計・地域分析（Phase286）— 基準日 2026-12-02

機械可読版：`w05-population.json`（同じディレクトリ）。データファイルは編集していない（親が統合時に適用する）。

## 1. 結論

- 現住人口の最新は「令和8年11月1日現在 現住人口・世帯数の推移」（https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/29751.xls、統計ページの更新日・ファイルの Last-Modified は 2026-11-13）。**12月1日現在版はまだ掲載されていない**（2026-12-02確認）。
- 添付IDは 29305 から 29751 に変わった。旧29305は404。
- 11月1日の値は、ユーザーが示した公式トップページの値と10項目すべて一致した：人口107,496人（前月比118人減）、男51,097人、女56,399人、世帯49,962、出生56、死亡163、転入169、転出180（社会動態-11、自然動態-107）。
- 既存の各年1月1日値（archiveFiscalYears 30年度分、financeDashboard trend 7件、市長就任時人口7件）は新版と**全件一致**した。今回は過去分の改定なし。
- **令和7年国勢調査の確定値（人口等基本集計）が2026-09-29に公表済み**。延岡市は109,504人（速報109,589人から85人減）。サイトの nobeokaCensusPopulation.json は速報のまま。
  - 現住人口の令和7年10月1日の値も109,504人で、国勢調査の確定人口と同じ。同じ行に「確認欄136」がある（前回レポートで「改定理由は記載なし」としていた件）。数値が一致するという事実だけを記録し、補正の理由としては掲載しない。

## 2. 適用を提案する変更

| ファイル | JSONパス | 変更前 | 変更後 | 基準日 / 公表日 |
|---|---|---|---|---|
| financeDashboard.json | populationTrend.latest | {2026-10-01, 107614} | {"referenceDate":"2026-11-01","population":107496} | 2026-11-01 / 2026-11-13 |
| financeDashboard.json | sources[section=population].title | …（令和8年10月1日現在） | 延岡市「現住人口及び世帯数の推移」（令和8年11月1日現在） | 同上 |
| financeDashboard.json | sources[section=population].referenceDate | 2026-10-01 | 2026-11-01 | |
| financeDashboard.json | sources[section=population].confirmedDate | 2026-10-20 | 2026-12-02 | |
| financeDashboard.json | sources[section=population].url | …/29305.xls | …/29751.xls | |
| archiveFiscalYears.json | population.sourceRefs[].sourceUrl（29305 を指す30件、FY1997〜2026） | …/29305.xls | …/29751.xls | 値は全件一致。FY2026 notes 内の経緯記述の「29305」は残す |
| archiveFiscalYears.json | [FY2026].population.sourceRefs[0].sourceTitle | …（令和8年10月1日現在までを収録） | …（令和8年11月1日現在までを収録） | |
| archiveFiscalYears.json | [FY2026].…sourcePublishedDate | 2026-10-01（基準日を誤って入れていた） | 2026-11-13 | |
| archiveFiscalYears.json | [FY2026].…accessedAt | 2026-10-20 | 2026-12-02（notes に「【2026-12-02】11月1日現在版でも同値を確認」を追記。重複キー extractionMethod の整理を推奨） | |
| archiveCrawlerTargets.json | [id=population].url | …/29305.xls | …/29751.xls（notes に更新経緯を追記） | |
| municipalityComparison.json | [muni-nobeoka].sourceRefs[0] | label「…（令和8年10月1日現在版）」/29305 | label「…（令和8年11月1日現在版）」/29751 | 値 107,959（2026-07-01）は新版と一致。都城・小林と時点をそろえるため据え置く |
| nobeokaCensusPopulation.json | series に追加 | なし | {2025-10-01, 令和7年, reconstructed 109504, observed 109504, observedPopulationSource＝宮崎県 表4} | 2025-10-01 / 2026-09-29 |
| nobeokaCensusPopulation.json | ageGroups3 に追加 | なし | 2025, unknownImputed, 109504 / 12549 / 57246 / 39709 / 不詳0（宮崎県 表5） | 2025-10-01 / 2026-10-16 |
| nobeokaCensusPopulation.json | census2025Preliminary.caution | 「…上の推移には加えていない…」 | 確定値109,504人（速報から85人減）を推移に加えたこと、確定世帯数は確認中であることを記載 | |
| nobeokaCensusPopulation.json | census2025Preliminary.ageGroupsNote | 「…公表待ち」 | 「…公表済み（不詳補完値をageGroups3に登録）」 | |

国勢調査の出典：
- 宮崎県 表4：https://www.pref.miyazaki.lg.jp/documents/111799/111799_20261008144118-1.xlsx
- 宮崎県 表5（注：不詳補完値による）：https://www.pref.miyazaki.lg.jp/documents/111799/111799_20261008144157-1.xlsx
- 掲載ページ：https://www.pref.miyazaki.lg.jp/tokeichosa/kense/toke/kokuse2025/jinko-kihon.html
- 総務省の公表日：https://www.stat.go.jp/data/kokusei/2025/kekka.html

## 3. 自動更新スクリプト（Worker 10 への依頼）

- `resolve-population-source.mjs`：`PINNED_POPULATION_XLS_URL` を 29751 に変更し、ID履歴のコメントを追記する。解決ロジックは今日のページで正しく 29751 を選ぶことを確認した。住基4件・主要指標・国勢調査4件も正しく除外される。ロジックの修正は不要。
- `update-population.mjs`：**baseline の不具合**。baseline は archiveFiscalYears の最大 referenceDate（現在は 2026-01-01）を使っている。最新月は financeDashboard.populationTrend.latest にしか無いため、毎回 outcome:new と判定される。このため反映済みかどうかの判定（unchanged／updated）や、古い版への逆戻りの検出が機能していない。baseline に financeDashboard.populationTrend.latest を使うよう修正することを推奨する。xls の列位置（col3＝人口、col4＝男、col6＝女、col9＝世帯）は新版でも変わっていない。
- `test-population-source-resolution.mjs`：29305 を固定値で期待している箇所があれば更新する。

## 4. その他の依頼

- HistoryPage.tsx：series に2025年を加える場合、グラフの ariaLabel「1920年〜2020年」を「〜2025年」に直す。src/types/index.ts の注釈「推移（series）には加えない」も合わせて直す。
- updateHistory.json：新規エントリの案は JSON の parentRequests を参照。

## 5. 未解決

- 12月1日現在の現住人口：未公表（例年は中旬に掲載）。
- 国勢調査確定値の延岡市の世帯数・男女別：県の資料からは取得できなかった。概要PDFは文字を抽出できない。e-Stat で確認する必要がある。
- 国勢調査2025の年齢3区分の原数値（年齢不詳を含む）：未取得。HistoryPage の表は原数値だけを表示するため、2025年は表に出ない。
- 令和7年10月1日の調整136人：資料に説明がない。

## 6. 収録欄なし（新設しない）と有用性

町丁目別人口・年齢別人口（住基 29750・29752）、延岡市主要指標（29753）、自然増減・社会増減の月次、高齢化率、三北地区（北方・北川・北浦）の人口、宮崎県の推計人口は、いずれもサイトに収録欄がない。

- 自然増減・社会増減：既存のxlsと同じ行に値があり、追加の手間が小さく説明力が大きい。11月は人口減118人のうち、自然減が107人。
- 高齢化率：国勢調査の確定値（36.26%、不詳補完値）を根拠にでき、出典が明確。
- 三北地区・町丁目別：住民基本台帳の系列で、現住人口とは別系列。導入する場合は系列を明示する必要がある。
