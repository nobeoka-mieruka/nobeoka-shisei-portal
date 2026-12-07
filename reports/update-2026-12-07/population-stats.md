# Worker 8：人口・統計・行政情報（2026-12-07）

ブランチ：`upd/20261207-population`（基点 origin/main 714f1cf0）

## 1. 件数（変更前 → 変更後）

| データ | 変更前 | 変更後 |
|---|---|---|
| 現住人口の最新月（financeDashboard.populationTrend.latest） | 2026-11-01（107,496人） | 変更なし（12月1日現在版が未掲載） |
| 国勢調査（nobeokaCensusPopulation.json） | series・ageGroups3 変更なし | 変更なし |
| パブリックコメント（publicComments.json entries） | 9件 | 10件（新規1、状態変更1） |
| 　うち planned / open / closed-preparing-result / result-published | 0 / 1 / 2 / 6 | 1 / 1 / 1 / 7 |
| 行政計画 | 収録構造なし | 変更なし（新設しない） |

## 2. 取得した資料

| URL | 取得時刻（UTC） | HTTP | 内容 |
|---|---|---|---|
| https://www.city.nobeoka.miyazaki.jp/soshiki/1/1364.html | 2026-12-07T10:09:15Z | 200 | 統計ページ。更新日 2026年11月13日。掲載は「令和8年11月1日現在 現住人口・世帯数の推移」（29751.xls）のまま |
| https://www.city.nobeoka.miyazaki.jp/soshiki/6/1699.html | 2026-12-07T10:09:18Z | 200 | パブリックコメント運用状況。更新日 2026年12月4日 |
| https://www.city.nobeoka.miyazaki.jp/soshiki/1/52699.html | 2026-12-07T10:09:37Z | 200 | 延岡市教育大綱(素案)の意見募集の結果ページ。更新日 2026年11月30日 |
| https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/30016.pdf | 2026-12-07T10:09:59Z | 200（HEAD） | 「延岡市教育大綱（素案）」に係る意見募集の結果 |
| https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/30017.pdf | 2026-12-07T10:10:03Z | 200（HEAD） | 延岡市教育大綱（素案） |
| https://www.city.nobeoka.miyazaki.jp/soshiki/60/52197.html | 2026-12-07T10:10:07Z | 404（HEAD） | 西階公園陸上競技場整備基本計画（案）の案件ページ（以前から404） |
| https://www.city.nobeoka.miyazaki.jp/soshiki/1/51626.html | 2026-12-07T10:10:11Z | 404（HEAD） | 教育大綱の旧案件ページ（以前から404） |

## 3. 追加・変更した内容

### publicComments.json
- `statusSourceUpdatedAt` 2026-12-01 → 2026-12-04、`lastVerifiedAt` 2026-12-02 → 2026-12-07。
- **pc-r08-005 延岡市教育大綱（素案）**：`closed-preparing-result` → `result-published`。
  - 根拠：運用状況一覧（12月4日更新）で「意見募集を終了した案件（結果）」に移り、リンク先が結果ページ 52699.html に変わった。
  - officialUrl を結果ページに変更した。pc-r08-006 と同じ扱い。旧URL（51626.html）と Internet Archive 保存版は sourceRefs に残している。
  - documentUrls を 30017.pdf に、resultUrl を 30016.pdf に設定した。
  - 提出者数 3人、意見数 24件（結果ページ本文の公表値）。
  - sourcePageUpdatedAt は 2026-11-30。note に経緯を追記した。
- **pc-r08-010 第9次延岡市行財政改革大綱（案）**：新規、status `planned`。
  - 一覧の「意見募集予定の案件」に、期間 令和8年12月15日〜令和9年1月4日、所管 行政改革推進課 として掲載されている。
  - 一覧に案件ページへのリンクが無いため、officialUrl は運用状況一覧にした。documentUrls は空。結果に関する値はすべて null。
- pc-r08-007（西階公園陸上競技場）：結果準備中のまま。リンク先は404のまま。note に再確認を追記し、lastVerifiedAt を更新した。
- pc-r08-009（第10期ハートフルプラン21）：募集中のまま。note の確認日と lastVerifiedAt を更新した。

### scripts/test-display-consistency-and-dryrun-gate.mjs
- 「教育大綱の結果は未公表」という期待値を、結果公表済み（resultUrl＝30016.pdf）に更新した。根拠をコメントに記載。保存版出典を維持していることの検査はそのまま残している。

## 4. 未確認・対象外とした事項と理由

- **令和8年12月1日現在の現住人口**：統計ページは11月13日更新のまま。12月版は未掲載で、例年は中旬に掲載される。11月1日現在（107,496人）から変更していない。
- **住民基本台帳の年齢別・町丁目別人口、地区別人口、転入・転出・出生・死亡の月次**：サイトに収録する構造が無いため、新設していない（前回 w05 報告と同じ判断）。
- **統計書（統計資料）**：既存の構造は国勢調査（統計書 3章）だけで、新しい版は確認していない。
- **国勢調査2025確定値の世帯数・男女別**：引き続き確認中（今回は追加取得していない）。
- **行政計画**：archivePolicies は市長公約の構造で、行政計画を収録する構造が無いため追加していない。
  - 参考：第10期ハートフルプラン21（案）、第9次延岡市行財政改革大綱（案）は、パブリックコメントとして登録済み。
- **第9次延岡市行財政改革大綱（案）**：資料と案件ページは未公開。募集開始（12月15日予定）後に、案件ページ・資料URLを登録し、status を一覧の見出しに合わせて更新する必要がある。

## 5. updateHistory 追加文案

パブリックコメントの運用状況（12月4日更新）を反映し、「延岡市教育大綱（素案）」の意見募集結果（提出者3人・意見24件）を追加しました。あわせて、12月15日から募集予定の「第9次延岡市行財政改革大綱（案）」を「意見募集予定」として登録しました。
