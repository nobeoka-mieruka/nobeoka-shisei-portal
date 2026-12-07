# 令和3・4年分 政治資金収支報告書PDFの取得（インターネットアーカイブ保存版）

宮崎県の令和3・4年分の公表は終了しており、県のURLは404のため、`src/data/politicalFundReports.json` の `sourceUrl`（web.archive.org の保存版。保存元は `www.pref.miyazaki.lg.jp`）から取得する。2026年12月7日は web.archive.org が全ての要求に HTTP 429 を返したため取得を停止した（経過は `reports/update-2026-12-08/pf-r3r4-fetch-status.md`）。制限が解除されてから再開する。

## 手順

1. 取得キューを作る（作業フォルダはリポジトリの外に置く）。

   ```
   node scripts/pf-archive/build-queue.mjs <作業フォルダ>
   ```

2. PDFを取得する。

   ```
   bash scripts/pf-archive/fetch-archive-pdfs.sh <作業フォルダ>
   ```

   - 要求は1件ずつ。次の要求まで60秒以上、HTTP 429 の後は10分以上空ける。
   - 429 が2回続いたら停止する。自動で再試行を続けない。再開は人が判断する。
   - IPの変更、プロキシ、ほかのミラーなどで制限を回避しない。
   - ブラウザで手作業で保存したPDF（`<reportId>.pdf`）は上書きしない。`source=manual` として sha256 を記録する。
   - 全ての要求を `<作業フォルダ>/fetch-log.tsv` に記録する。

3. ページ画像を作る（Poppler の `pdfinfo`・`pdftoppm` を使う）。

   ```
   bash scripts/pf-archive/render-pages.sh <作業フォルダ> [Popplerのbinフォルダ]
   ```

4. ページ画像を目視で読み、明細を `src/data/politicalFundTransactions.json` に登録する。方法は `reports/update-2026-12-07/political-funds-transactions.md` と同じ（ID は `pft-<団体ID>-r4-NNN`、個人の氏名・住所は持たない、照合済みのものだけ `verified`）。登録後、該当する報告書の `coverage` を `processed` にし、`pdfPageCount`・`itemizedLineCount`・`note` を更新する。

## 注意

- PDF とページ画像はリポジトリに入れない。コミットするのは抽出した事実データ（法人・政治団体名、金額、日付、目的、ページ）だけ。
- PDF の埋め込みや再配布はしない。画面からは保存版のURLにリンクする。
