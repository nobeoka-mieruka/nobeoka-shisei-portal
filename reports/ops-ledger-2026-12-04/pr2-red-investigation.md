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
