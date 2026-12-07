# 2026-12-07 一括更新：令和8年12月定例会（第28回延岡市議会）

担当：Worker 1　ブランチ：`upd/20261207-council-dec`　基準：origin/main 714f1cf0

## 結論

12月定例会の質問通告16件、会議日程（案）12月4日現在版、委員会開催予定表12月4日現在版は、いずれも既存データに登録済みでした。今回はそれらを公式PDFで再照合し（変更なし）、新たに公開された録画配信（12月7日更新）を会期レコードに追加しました。提出議案・請願・陳情は、公式サイトで新たに公開された資料がないため、追加していません。採決結果は登録していません。

## 件数（前 → 後）

| 対象 | 前 | 後 |
|---|---|---|
| generalQuestions.json 全件 | 43 | 43 |
| 　うち令和8年12月定例会（質問通告書ベース） | 16 | 16（再照合のみ） |
| councilSessions.json 会期数 | 63 | 63 |
| 　recordedVideo を持つ会期 | 1 | 2（2026-12 を追加） |
| 2026-12 の documents | 1 | 1 |
| 2026-12 の開催日（meetingDays） | 未登録 | 未登録（会議録未公開のため） |
| billVotes.json | 1216 | 1216（変更なし。Worker 2 の担当） |

## 取得した資料（時刻はUTC）

| 取得時刻 | URL | HTTP | 備考 |
|---|---|---|---|
| 2026-12-07T10:09:12Z | https://www.city.nobeoka.miyazaki.jp/site/gikai/index-2.html | 200 | 新着一覧。最新は28033（12/7）、6758（12/4）、1416・1402（12/1）、1456（11/27） |
| 2026-12-07T10:09:16Z | https://www.city.nobeoka.miyazaki.jp/site/gikai/1456.html | 200 | 更新日 11/27。第28回は 29912.pdf のみ |
| 2026-12-07T10:09:20Z | https://www.city.nobeoka.miyazaki.jp/site/gikai/1402.html | 200 | 更新日 12/1。29982〜29999.pdf |
| 2026-12-07T10:09:24Z | https://www.city.nobeoka.miyazaki.jp/site/gikai/1416.html | 200 | 更新日 12/1。説明のみ（PDFは1402に掲載） |
| 2026-12-07T10:09:32Z | https://www.city.nobeoka.miyazaki.jp/site/gikai/6758.html | 200 | 更新日 12/4。30072.pdf・30080.pdf |
| 2026-12-07T10:09:36Z | https://www.city.nobeoka.miyazaki.jp/site/gikai/1429.html | 200 | 請願・陳情。書式（1669/1671.pdf）のみ、更新日 2021/8/1 |
| 2026-12-07T10:09:40Z | https://www.city.nobeoka.miyazaki.jp/site/gikai/52556.html | 200 | 故 松田満男議員を悼む。更新日 10/16（変更なし） |
| 2026-12-07T10:09:44Z | https://www.city.nobeoka.miyazaki.jp/site/gikai/19435.html | 200 | 意見書・決議。更新日 10/5（第28回分の掲載なし） |
| 2026-12-07T10:09:56Z | https://www.city.nobeoka.miyazaki.jp/site/gikai/list27.html | 200 | 本会議・委員会の一覧（議案書の掲載ページなし） |
| 2026-12-07T10:10:05Z | https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/30072.pdf | 200 | 会議日程（案）12月4日現在。Last-Modified 2026-12-04 04:30:12 GMT。SHA-256 は既存記録と一致 |
| 2026-12-07T10:10:09Z | https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/29998.pdf | 200 | 発言通告一覧表。Last-Modified 2026-12-01 05:15:33 GMT |
| 2026-12-07T10:10:13Z | https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/29912.pdf | 200 | 議案等審議結果（11月27日現在）。Last-Modified 2026-11-27 |
| 2026-12-07T10:10:17Z | https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/30080.pdf | 200 | 委員会開催予定表。SHA-1 は committeeMeetingSchedule.json の記録と一致 |
| 2026-12-07T10:10:21Z | https://www.city.nobeoka.miyazaki.jp/site/gikai/28033.html | 200 | 更新日 12/7。「令和8年12月定例会」の録画リンクが追加 |
| 2026-12-07T10:10:47Z〜10:11:42Z | https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/29982.pdf 〜 29997.pdf（16件） | 全件200 | 個別の質問通告書。SHA-256 は16件とも councilWatchedDocuments.json の記録と一致 |
| 2026-12-07T10:11:46Z | https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/29999.pdf | 200 | 質問通告一覧（全員分） |
| 2026-12-07T10:12:43Z | YouTube 再生リスト「令和８年12月定例会」（28033.html からのリンク） | 200 | 動画1本 |
| 2026-12-07T10:13:04Z | 上記再生リスト内の動画ページ | 200 | タイトル「令和８年11月27日　開会日」、公開日時 2026-12-06T16:00:27-08:00（日本時間 12/7） |
| 2026-12-07T10:13:14Z | https://www.kensakusystem.jp/nobeoka/cgi-bin3/See.exe?Code=48o046ot0cia1xvtw7 | 200 | 会議録検索。令和8年は第24回〜第27回まで。第28回は未掲載 |

同じホストへのリクエストは2.5〜4秒の間隔をあけました。429応答はありませんでした。

## 照合と変更の内容

### 1. 一般質問の通告（generalQuestions.json、16件）

- 個別通告書16件をテキスト抽出し（pdfjs-dist、`scripts/extract-pdf-text-pdfjs.mjs`）、登録済みの全質問項目の見出しと内容を機械的に照合しました。16件すべてで、議員名・質問項目数・全項目の文言が一致しました（不一致0件）。
- 29998.pdf（発言通告一覧表）の順位・質問日（12/8：1〜6、12/9：7〜11、12/10：12〜16）・氏名も、登録済みの questionOrder・questionDate・memberId と一致しました。
- 16名の memberId はすべて members.json の氏名と一致しました。対応付けできない氏名はありません。
- 変更点（16件共通）：
  - `lastVerified` を 2026-12-07 に更新
  - `noticeUrlStatus: "available"` と `noticeUrlCheckedAt: "2026-12-07"` を追加（既存の型・項目）
  - `notes` に再照合の記録と「通告（予定）であり、発言・答弁の記録ではない（会議録公開待ち）」旨を追記
- 答弁・会議録リンク・質問時間は登録していません。画面上は既存の表示「質問通告書ベース（会議録未公開）」のままです。

### 2. 会期レコード（councilSessions.json の 2026-12）

- `recordedVideo` を追加しました（9月定例会と同じ構造）。リンク先は公式ページ 28033.html で、YouTube の URL は保持していません（同ページが転載を禁止しているため）。`videoTitles` は「令和８年11月27日　開会日」の1本、`isOfficialRecord: false`。
- `meetingDaysStatusCheckedAt` と `lastVerified` を 2026-12-07 に更新しました。`meetingDaysStatusNote` の確認日と会議録の掲載範囲を「2026年12月7日確認、第24回〜第27回まで」に改め、「日程（案）は12月4日現在版から差し替えなし、会議録は未掲載のため開催日・会期は引き続き未登録」と追記しました。
- 会議日程（案）は予定のため、開催日（meetingDays）・会期（startDate/endDate）は登録していません。

### 3. 提出議案・請願・陳情

- 登録はしていません。公式サイト（延岡市議会のページ）には議案書・提出議案一覧が掲載されていません。確認できるのは次の情報だけです。
  - 議案第73号：29912.pdf（審議結果）で 11/27 原案可決。登録済み
  - 議案第88号「延岡市職員の勤務時間、休暇等に関する条例の一部を改正する条例の制定」ほか2件：30072.pdf（日程の「案」）に記載。ほか2件は件名が書かれていません
  - 補正予算（各会計・二次分）：日程（案）に記載。議案番号・件名は書かれていません
- 会期レコードには提出議案の一覧を持つ項目がありません（documents の "proposals" 区分は資料PDF用です）。議案書PDFが公開されていないため、資料としても登録していません。
- 請願・陳情は、1429.html に書式しか掲載されておらず、第28回で受理された請願・陳情の一覧は公開されていません。
- 採決結果は登録していません（議案第73号以外の議案等審議結果は未公表）。

## 未確認の項目と理由

- 議案第74号〜第87号、第89号以降の番号・件名・提出日：議案書や提出議案の一覧が公式サイトで公開されていないため。
- 議案第88号の「ほか2件」の件名：日程（案）に件名の記載がないため。
- 敬弔決議（11/27）：日程（案）にはあるが、審議結果や意見書・決議のページに掲載がないため。
- 請願・陳情：受理一覧が公開されていないため。
- 開催日・会期：会議録が未公開で、日程は「案」のため。
- 12/8〜10の一般質問の実際の内容：まだ行われていないため。会議録の公開後に照合が必要です。

## 更新履歴の文案

令和8年12月定例会の質問通告16件と会議日程（案）を公式資料で再確認し（変更なし）、12月7日に公開された開会日（11月27日）の録画配信の案内を会期ページに追加しました。一般質問は通告（予定）の段階で、会議録の公開を待っています。
