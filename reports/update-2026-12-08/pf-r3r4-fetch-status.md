# 令和3・4年分 政治資金収支報告書PDFの取得状況（2026年12月7日）

ブランチ：`upd/20261208-pf-r4`（基点 `origin/main` a90d9597）

## 1. 結論

- 令和3・4年分のうち、本年の収入・支出のいずれかが0円でない報告書21件（令和4年分12件・令和3年分9件）のPDFは、**1件も取得できなかった**。
- 取得元は `politicalFundReports.json` の `sourceUrl`（インターネットアーカイブ web.archive.org の保存版。保存元URLはすべて `www.pref.miyazaki.lg.jp`）。宮崎県の公表は終了しており、県のURLは404。
- web.archive.org は、2026年12月7日 12:03〜12:26（UTC）の全ての要求（計8回）に HTTP 429 を返した。応答に Retry-After はなく、`X-location: All` のみだった。管理者の通常のブラウザ（Edge）でも429となったため、管理者の指示で全ての取得を停止した。
- IPの変更、プロキシ、ほかのミラーなどによる回避は行っていない。
- 明細（line items）は1件も追加していない。照合済みのものがないため。

## 2. 収録範囲（coverage）の扱い

- 令和4年分27件のうち、本年の収入・支出がいずれも0円の15件は `no-activity` とした（PDFの取得は不要）。
- 令和4年分の残る12件は `not-processed` のまま、note に「インターネットアーカイブの429制限により2026年12月7日時点で取得できず（N回試行、最終HTTP 429）。制限解除後に再取得予定」を記載した（未試行の10件は「0回試行。先行する取得要求がすべてHTTP 429となったため取得を停止」と記載）。制限は一時的なものとみて `unavailable` にはしていない。そのため、型と検証スクリプトに `unavailable` は追加していない。
- 令和3年分は Worker B の担当で、このブランチでは変更していない。

## 3. 21件の取得状況

試行回数は、取得の担当を一本化する前の Worker A・Worker B の記録と、一本化後の共有記録（`pf-r3r4-pdf\fetch-log.tsv`）を合わせた数。取得には、保存版のタイムスタンプの後ろに `id_` を付けた同じ保存版のURL（元のバイト列）を使った。

| reportId | 団体 | 年分 | アーカイブURL | 元のURL | 試行回数 | 最終試行（UTC） | 最終HTTP |
| --- | --- | --- | --- | --- | --- | --- | --- |
| pfr-pf-org-006-r4 | 甲斐忠篤後援会 | 令和4年分 | https://web.archive.org/web/20261031062442/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/073.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/073.pdf | 4 | 2026-12-07T12:25:45Z | 429 |
| pfr-pf-org-006-r3 | 甲斐忠篤後援会 | 令和3年分 | https://web.archive.org/web/20250419022409/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/073.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/073.pdf | 3 | 2026-12-07T12:16:13Z | 429 |
| pfr-pf-org-014-r4 | 長友幸子後援会 | 令和4年分 | https://web.archive.org/web/20261105094953/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/312.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/312.pdf | 1 | 2026-12-07T12:20:27Z | 429 |
| pfr-pf-org-014-r3 | 長友幸子後援会 | 令和3年分 | https://web.archive.org/web/20250210053011/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/300.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/300.pdf | 0 | —（未試行） | — |
| pfr-pf-org-015-r4 | はやせけんいち後援会 | 令和4年分 | https://web.archive.org/web/20261106175905/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/366.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/366.pdf | 0 | —（未試行） | — |
| pfr-pf-org-015-r3 | はやせけんいち後援会 | 令和3年分 | https://web.archive.org/web/20240720224713/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/343.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/343.pdf | 0 | —（未試行） | — |
| pfr-pf-org-017-r4 | 平田信広後援会 | 令和4年分 | https://web.archive.org/web/20261110222750/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/394.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/394.pdf | 0 | —（未試行） | — |
| pfr-pf-org-017-r3 | 平田信広後援会 | 令和3年分 | https://web.archive.org/web/20240715145138/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/368.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/368.pdf | 0 | —（未試行） | — |
| pfr-pf-org-018-r4 | まえだりょう後援会 | 令和4年分 | https://web.archive.org/web/20261111161547/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/423.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/423.pdf | 0 | —（未試行） | — |
| pfr-pf-org-021-r3 | 吉本やすし後援会 | 令和3年分 | https://web.archive.org/web/20250321081546/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/540.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/540.pdf | 0 | —（未試行） | — |
| pfr-pf-org-021-r4 | 吉本やすし後援会 | 令和4年分 | https://web.archive.org/web/20261115113157/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/569.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/569.pdf | 0 | —（未試行） | — |
| pfr-pf-org-022-r3 | うちだりさ後援会 | 令和3年分 | https://web.archive.org/web/20240713091740/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/045.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/045.pdf | 0 | —（未試行） | — |
| pfr-pf-org-022-r4 | うちだりさ後援会 | 令和4年分 | https://web.archive.org/web/20260714160251/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/046.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/046.pdf | 0 | —（未試行） | — |
| pfr-pf-org-024-r3 | みねだ克明後援会 | 令和3年分 | https://web.archive.org/web/20240722022950/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/423.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/423.pdf | 0 | —（未試行） | — |
| pfr-pf-org-024-r4 | みねだ克明後援会 | 令和4年分 | https://web.archive.org/web/20261112071019/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/451.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/451.pdf | 0 | —（未試行） | — |
| pfr-pf-org-027-r3 | 松本てつや後援会 | 令和3年分 | https://web.archive.org/web/20240722004955/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/410.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/410.pdf | 0 | —（未試行） | — |
| pfr-pf-org-027-r4 | 松本てつや後援会 | 令和4年分 | https://web.archive.org/web/20261112002615/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/438.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/438.pdf | 0 | —（未試行） | — |
| pfr-pf-org-033-r3 | 本部やすとし後援会 | 令和3年分 | https://web.archive.org/web/20240723091647/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/392.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2021/sonota/documents/392.pdf | 0 | —（未試行） | — |
| pfr-pf-org-028-r4 | 三上毅後援会 | 令和4年分 | https://web.archive.org/web/20261112031851/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/443.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/443.pdf | 0 | —（未試行） | — |
| pfr-pf-org-030-r4 | 中島よしはる後援会 | 令和4年分 | https://web.archive.org/web/20261105065004/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/307.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/307.pdf | 0 | —（未試行） | — |
| pfr-pf-org-033-r4 | 本部やすとし後援会 | 令和4年分 | https://web.archive.org/web/20261111121131/https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/418.pdf | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2022/sonota/documents/418.pdf | 0 | —（未試行） | — |

## 4. 全ての要求（時刻順）

| UTC | reportId | HTTP | 記録 |
| --- | --- | --- | --- |
| 2026-12-07T12:03:18Z | pfr-pf-org-006-r3 | 429 | Worker B |
| 2026-12-07T12:03:19Z | pfr-pf-org-006-r4 | 429 | Worker A |
| 2026-12-07T12:08:49Z | pfr-pf-org-006-r3 | 429 | Worker B |
| 2026-12-07T12:08:50Z | pfr-pf-org-006-r4 | 429 | Worker A |
| 2026-12-07T12:14:21Z | pfr-pf-org-006-r4 | 429 | Worker A |
| 2026-12-07T12:16:13Z | pfr-pf-org-006-r3 | 429 | Worker B |
| 2026-12-07T12:20:27Z | pfr-pf-org-014-r4 | 429 | Worker A |
| 2026-12-07T12:25:45Z | pfr-pf-org-006-r4 | 429 | 共有の取得担当（Worker A） |

- 当初は Worker A と Worker B が同時刻に要求しており（12:03:18・12:03:19）、429の後も5分程度の間隔で再試行していた。12:25 以降は取得を Worker A に一本化し、429の後は10分以上空ける規則に改めたが、その最初の要求も429だった。12:31 ごろ管理者の指示で停止した。
- 429の応答本文（162バイトのHTML）はPDFではないため削除した。PDFとして保存されたものはない。手作業で保存されたPDFもない（12:31 時点）。

## 5. 再開の方法

`scripts/pf-archive/`（README あり）に、取得キューの作成・取得・ページ画像化のスクリプトを置いた。取得スクリプトは、1件ずつ、60秒以上の間隔、429の後は10分以上の待機、429が2回続いたら停止、の規則を守る。手作業で保存されたPDFは上書きせず `source=manual` と sha256 を記録する。制限が解除されたことを人が確認してから実行する。

## 6. 報告書データとの照合

PDFを取得できなかったため、`politicalFundReports.json` の総額と原本の照合はしていない（食い違いの報告なし）。
