# PR #2 のRED判定の調査（2026-12-04、読み取りのみ）

**Conclusion.**
- **The cause:** the city has taken its official 「令和8年度予算」 page (https://www.city.nobeoka.miyazaki.jp/soshiki/18/48542.html) offline. It returns 404, and the link to it is gone from the finance department's top page.
- **Not a false positive:** this is a real change on the city's side, not a parser bug. There is no sign that any data values or documents were replaced; the PDF files themselves still return 200.
- **Wait:** we have to wait for the city to republish the page. No new URL will be guessed or registered.

## 1. PR #2 の変更内容

All 5 changed files are under `reports/auto-update/`; there are no changes to `src/data`.

| ファイル | 内容 |
|---|---|
| run-bills-2026-12-03T11-13-25-523Z.json | 議案は28件を検出し、すべて GREEN |
| run-questions-2026-12-03T11-14-11-382Z.json | 一般質問は43件を検出。GREEN 16件、残りは既知の除外対象 |
| run-finance-2026-12-03T11-14-44-952Z.json | 財政は5件を検出。GREEN 4件、**RED 1件** |
| run-population-2026-12-03T11-14-48-139Z.json | 人口は1件を検出し、GREEN |
| status.json | 4つの更新処理の lastRunAt を更新。財政の連続成功は15から0になった |

## 2. RED の項目と、ワークフローが失敗した理由

- **RED になったページ：** 財政課トップ（https://www.city.nobeoka.miyazaki.jp/soshiki/18/ ）
  - 内容：「令和N年度予算」のリンクが0件のため、`schemaValid=false` となり RED になりました（scripts/auto-update/finance/update-finance.mjs の evaluateYearIndexTarget と scripts/auto-update/core/classify.mjs）。
  - 前日（2026-12-02 06:46 UTC）は GREEN で、年度リンク2件を検出していました。
- **ワークフローが失敗した理由：** update-finance.mjs は RED のとき終了コード1で終わり、gate.mjs も ::error を出して停止します。これは設計どおりの安全側の動作です。validate:data、typecheck、lint、build はすべて成功しています。
- **今回のレポートから抜けた情報：** 年度リンクの検出に失敗したため、その先の予算ページの段階検知が実行されませんでした。そのため、前日に出ていた次の2件の YELLOW が今回のレポートに入っていません。
  - 一般会計等の12月補正が未登録
  - 企業会計の12月補正（1次）が未登録

## 3. 公式一次資料との照合

2026-12-04 に、親セッションでも主要なURLを直接取得して確認しました。

| URL | 結果 |
|---|---|
| https://www.city.nobeoka.miyazaki.jp/soshiki/18/48542.html （令和8年度予算） | 404。ほかのページは同じ取得方法で200が返るため、アクセスを遮断されているわけではありません |
| https://www.city.nobeoka.miyazaki.jp/soshiki/18/ （財政課トップ） | 200。「令和N年度予算」のリンクは0件 |
| https://www.city.nobeoka.miyazaki.jp/soshiki/55/48610.html （令和8年度予算（企業会計）） | 200。12月補正（1次）の予算書（/uploaded/attachment/29914.pdf）が掲載されています |
| https://www.city.nobeoka.miyazaki.jp/life/3/22/96/ （財政の一覧） | 200。「令和8年度予算」のページは掲載されていません |
| https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/25836.pdf （令和8年度当初予算の概要） | 200 |

`src/data/budgetRevisions.json` の `listingPageUrl` のうち6件が、404 になった 48542.html を指しています。

## 4. 区分

- **外部待ち：** 市が予算ページを再掲載すること、および一般会計等の12月補正の予算書を掲載すること。ページが元のURLで復活すれば、次回の dry-run で自動的に GREEN に戻ります。
- **こちらで対応できること**（TASK-227 に登録）。RED の判定基準は緩めません。
  1. サイト上のリンク切れへの対応：注記を付けるか、個々の予算書PDFを出典として併記します。推測の新URLは使いません。
  2. update-finance.mjs の強化：年度リンクが0件でも、既知の予算ページと企業会計のページを評価し、「既知の予算ページが404」と理由を明記します。
  3. 企業会計の12月補正（1次）の登録：人が予算書を確認してから登録します。

## 5. PR #2 の扱い（推奨）

- **推奨：記録としてマージする**（自動マージはしません）。クローズしても実害はありません。
- **理由：**
  - 変更はレポートJSONだけで、本番データには影響しません。
  - RED の内容は事実を正確に記録しています。
  - status.json で財政の連続成功が0になるのは、自動反映の対象外であることを正しく保つための正確な記録です。
- **注意：** このPRには、12月補正の YELLOW 2件が含まれていません。この課題は TASK-227 で管理します。
- **PRチェック（承認待ち）：** 承認しても RED の判定には影響しません。得られる新しい情報は `npm test` の結果ぐらいです。
  - ただし、2026-12-04 時点の main では TASK-004 の既知の失敗により `npm test` が失敗します。承認するなら PR #5 のマージ後が適切です。

## 6. 追記（2026-12-04 午後）：予算ページの再掲載と PR #2 のクローズ前の確認

### 6-1. 予算ページが元のURLで再掲載された

2026-12-04 05:20 UTC に再確認した結果：

| URL | 結果 |
|---|---|
| https://www.city.nobeoka.miyazaki.jp/soshiki/18/48542.html （令和8年度予算） | **200**。ページの更新日は「2026年12月4日更新」 |
| https://www.city.nobeoka.miyazaki.jp/soshiki/18/ （財政課トップ） | 200。「令和8年度予算」のリンクが戻った |
| https://www.city.nobeoka.miyazaki.jp/soshiki/55/48610.html （企業会計） | 200 |
| https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/25836.pdf | 200 |
| https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/29914.pdf （企業会計12月補正（1次）） | 200 |

- 404 は、市がページを更新していた間の一時的なものでした。URLは変わっていません。
- 再掲載されたページには PDF が14件あります。新しく加わったのは次の3件です。いずれも12/18採決予定（TASK-217）の**補正予算案**で、議決済みではありません。
  - 12月補正（予算書）：attachment/29932.pdf
  - 12月補正（概要書）：attachment/29933.pdf
  - 12月補正（2次分）（概要書）：attachment/30071.pdf
- 既存の予算データは削除・変更していません。`budgetRevisions.json` の `listingPageUrl` 6件は、元のURLのまま有効です。

### 6-2. PR #2 の監査結果の要点（クローズしても失われないように転記）

PR #2（head 2d5e25c69dd26aa9cab7ce38443094d946b3f593、ブランチ bot/auto-update-dryrun-20261203111625）の財政レポート（run-finance-2026-12-03T11-14-44-952Z.json）から転記しました。

- 全体：RED。検出5件のうち GREEN 4・RED 1（YELLOW 0・error 0）。dry-run なので本番データへの書き込みはなし。
- RED の項目
  - 対象：財政課トップ（soshiki/18/）
  - HTTP：200
  - 結果：年度リンクの検出に失敗（schema_invalid）
  - 理由：「年度リンクパターン（/令和(\d+)年度予算/）に一致するリンクが0件」
- GREEN の項目
  - 健全化判断比率の一覧（48507.html）：最新は2025年度で、変化なし
  - 健全化判断比率の個別ページ（51957.html）：登録済みの値と一致
  - 財政状況資料集の一覧（48504.html）
  - 「本市の財政状況について」（24913.pdf）
- 議案・一般質問・人口のレポートに、RED はありません（第1節の表を参照）。

### 6-3. クローズ前の確認

| 確認項目 | 結果 |
|---|---|
| 監査結果の保存先 | この文書（第1〜6節）。元のJSONは PR #2 のブランチとコミット 2d5e25c6 に残る |
| TASK-227 との関連付け | TASK-227 に記録（再掲載を反映して状態を更新した） |
| 未解決項目の登録 | 次の2件を TASK-227 で管理：404でもデータを消さない保護と、12月補正（一般会計・企業会計）の議決後の登録 |
| 予算ページの監視の継続 | auto-update-dryrun.yml（毎日 UTC 9:00）が財政課トップと予算ページを巡回する。次回の実行で GREEN に戻る見込み |
| 既存PDFへのアクセス | 上の表のとおり200。登録済みPDFの全件の確認は TASK-227 の PR で行う |

**結論：** この文書が main に入った時点で（PR #7 のマージ後）、PR #2 を「記録はPR #7に転記済み」としてクローズします。マージはしません。
