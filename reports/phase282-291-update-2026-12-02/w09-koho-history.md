# W09 広報・歴史資料・未収録資料（Phase290、基準日 2026-12-02）

編集したファイル：`src/data/kohoNobeokaIssues.json` のみ（199件から201件へ）。機械可読版は `w09-koho-history.json`。

## 1. 追加した号

| id | PDF | サイズ | ページ数 | pdftotext 非空白文字数 | 判定 |
|---|---|---:|---:|---:|---|
| koho-2026-11 | https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/29568.pdf | 28.76MB | 15 | 3,832 | 画像PDF |
| koho-2026-12 | https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/29973.pdf | 35.32MB | 13 | 3,792 | 画像PDF |

- 出典：広報のべおかPDF版（バックナンバー）https://www.city.nobeoka.miyazaki.jp/site/koho/1714.html（2026年12月1日更新、2026-12-02確認）
- 計測方法：xpdf pdftotext 4.06 と pdfinfo を使用。既存の koho-2026-10（29199.pdf）を同じ方法で数えると登録値（2,698）と一致したため、既存エントリと同じ方法で計測できている。
- OCRは未実施（`ocrCompleted: false`）。`kohoOcrSearchIndex.json` は変更していない。
- 最新号ページ（/site/koho/7527.html）では、12月号が attachment/29974.pdf として掲載されている（サイズは同じ）。既存エントリに合わせ、バックナンバーページの 29973 を採用した。

## 2. 総合支所だより・市議会だより

- 総合支所だよりの最新号：北方は令和8年12月号（236号）、北浦は12月号（185号）、北川は11月号（229号、12月号は未掲載）。src/data に収録欄がないため、データには反映していない。
- **のべおか市議会だより第109号（令和8年11月1日発行）** が新たに掲載されている：https://www.city.nobeoka.miyazaki.jp/uploaded/attachment/29534.pdf（掲載ページ /site/gikai/1457.html、2026-11-02更新）。8ページの画像PDF。
  - 2ページ目の生OCR（未照合）：「9月定例議会で決まったこと（8/28～10/5）」「議案34件と意見書案2件、決議案1件を可決・同意」「市長から18件の報告」「陳情1件を採択」「一般質問は3日間で13名が登壇」。
  - 専用の収録ファイルがないため、親へ反映を依頼する（PR-W09-2）。

## 3. 未解決台帳・Wayback の再確認

- **Wayback再生バックエンドは復旧している**。`wayback-recovery-queue.json` から5件を取得し、すべて HTTP 200 で本文を取得できた。
  - ただし5件とも市長・選挙とは無関係のページだった（家庭の日、市税の納期一覧、市税の不服申立て、麻しん注意、市民活動団体の登録）。
  - このキューは contId の日付が市長交代日に近いことを根拠に優先度をつけているが、その推定は当てにならない。詳細は PR-W09-3。
- **UNR-032（歴代議長・副議長）**：CDXで、旧議会サイトの `shigikai/dekigoto.html`（議会のできごと、2006-03-23保存）と `shigikai/kousei.html` が見つかった。
  - dekigoto.html の本文を取得しようとしたところ、HTTP 429（rate limit）が返ったため中断した。kousei.html は `:80` なしのURLで要求したため「未アーカイブ」と表示された。正しいURLではまだ試していない。
  - 未解決のまま維持する（PR-W09-4）。
- NDLログインが必要な項目、現地閲覧や照会が必要な項目は、方針どおり再調査していない。

## 4. 親への反映依頼

1. **PR-W09-1**：kohoNobeokaIssues.json を読む生成物（civicEventTimeline.json 等）を再生成する。
2. **PR-W09-2**：市議会だより第109号を、9月定例会（第27回）の確認資料として questionCollectionStatus／councilSessions の出典に追加し、「最新号は第108号」という記述を更新する。OCR値は元PDFと照合してから登録すること。
3. **PR-W09-3**：wayback-recovery-queue の状態を更新する。抽出5件は not_relevant とし、残り37件は間隔を空けて確認する。
4. **PR-W09-4**：UNR-032 の Wayback 候補URL（:80 付き）を記録する。
   - https://web.archive.org/web/20060323233225/http://www.city.nobeoka.miyazaki.jp:80/contents/sonota/gikai/shigikai/dekigoto.html
   - https://web.archive.org/web/20060323233259/http://www.city.nobeoka.miyazaki.jp:80/contents/sonota/gikai/shigikai/kousei.html

## 5. 検証

- `npm run validate:data`：errors=0、warnings=21（kohoNobeokaIssues 関連の警告なし）
- `npm run typecheck`：成功

## 6. 補足

- `scripts/ocr-pdf-page-windows.ps1` は UTF-8（BOMなし）で保存されている。そのため powershell.exe 5.1 で直接実行すると、文字化けしてパースエラーになる。今回は scratchpad に BOM付きのコピーを作って実行した（リポジトリのファイルは変更していない）。
