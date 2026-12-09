# 会議録データの保存設計（2026-12-09）

対象：延岡市議会 本会議 会議録 666会議日（平成12年5月〜令和8年11月）、発言 58,666件、原本 約95MB（UTF-8）。
前提：本文の公開範囲は管理者判断待ち（著作権法第40条1項ただし書き・延岡市の著作権の定め・INQ-019）。D1・R2 への本格移行と新規の有料契約は行わない。

## 1. 層の分離

| 層 | 内容 | 置き場所 | 公開 |
|---|---|---|---|
| 原本 | 公式システムの一括ダウンロード（GetPerson.exe の text/plain）と発言一覧（r_Speakers）。取得日時・SHA-1 をファイル先頭に記録 | `.claude/minutes-raw/days/`（ローカル、Git 管理外） | しない |
| 発言データ | 会議日ごとの JSON Lines（発言ID・順序・発言者表示・役職・議席・氏名・本文・正規化本文・公式URL） | `.claude/minutes-raw/speeches/<会議日>.jsonl` | しない |
| 解析データ | 討論（debates-v2.jsonl）・採決の単位（vote-events-v2.jsonl）・記名投票（rollcalls-v2.json）・議案との照合（bill-links-v2.json） | 同上 | しない（件数のみ公開） |
| 検索用インデックス | 内部の試験検索（search.mjs）は発言データを直接走査。公開用は未作成 | 同上 | 管理者判断待ち |
| 公開用データ | 件数だけ（src/data/minutesBodyStatus.json、約70KB）。本文・発言者別の全文は含めない | リポジトリ | する |

## 2. 分割

- 会議日（fileName、例 R080918A）を最小単位とし、1ファイル1会議日。最大のファイルでも数百KBで、単一の巨大JSONは作らない。
- 年度別・会期別の集約は、台帳（src/data/minutesLedger.json の sessions[].meetingDays[]）から会議日を引いて行う（データの重複保存をしない）。
- 公開側で本文を扱う場合（管理者が承認した場合）も、全ページ共通のJavaScriptには含めず、会議日単位または年単位の遅延読み込みとする。

## 3. 重複防止・差分更新

- キーは fileName（会議日）と speechId（`<fileName>-<順序4桁>`）。取得済みの会議日はキャッシュ（cache/）から再利用し、再取得しない。
- 差分更新：台帳の新しい会議日だけを取得（fetch-all.mjs は progress.json で再開可能、10秒間隔、403/429・ネットワークエラーで停止）。
- 公式側の訂正の検知：再取得したときに原本の SHA-256 がマニフェストと異なれば「訂正あり」として旧版を `days/history/<fileName>.<旧SHA先頭8桁>.html` に退避し、差分を記録する（未実装・次回）。

## 4. 整合性（SHA-256）

- `manifest.mjs build` で原本 1,332ファイル（本文666＋発言一覧666）の SHA-256 を manifest-sha256.json に記録。
- `manifest.mjs verify <dir>` で照合。2026-12-09 に全件一致（1,332/1,332）。

## 5. バックアップと復元

- バックアップ：`tar -czf .claude/minutes-backup/minutes-days-YYYYMMDD.tar.gz days manifest-sha256.json`（29.9MB）と、アーカイブ自体の SHA-256（.sha256）。
- 復元手順：
  1. アーカイブの SHA-256 を照合する。
  2. 一時フォルダに展開する。
  3. `node manifest.mjs verify <展開先>/days` で全件一致を確認する。
  4. `days/` を戻す。
  5. `node parse-days.mjs <minutesLedger.json>` で発言データを、`node extract-v2.mjs` で解析データを作り直す。発言データと解析データは原本から再生成できるので、バックアップの対象は原本だけでよい。
- 2026-12-09 に復元の手順を試験し、1,332/1,332 が一致した。
- 保管先は現状ローカル1か所。外部への複製（暗号化した私的ストレージ等）は管理者判断。

## 6. 誤公開の防止

- `.gitignore` に `.claude/minutes-raw/` と `.claude/minutes-backup/` を追加し、未処理の本文が公開リポジトリへ入らないようにする。
- 公開データのテスト（test-minutes-body-status）は、公開JSONに日本語の本文が含まれないことを検査する。

## 7. 将来（D1・R2 を使う場合の構成案。移行はしない）

- R2：原本（会議日ごとのファイル、非公開バケット）とバックアップ。
- D1：発言テーブル（speech_id, file_name, date, session_id, order, speaker_label, role, name, text）と、FTS5 による全文検索。検索 API は Pages Functions から呼び、結果は公開範囲の判断に従う（例：抜粋＋公式リンクのみ）。
- どちらも無料枠の範囲で足りる見込み（約95MB・約5.9万行）。ただし本文を外部サービスに置くこと自体が公開範囲の判断に関わるため、管理者の承認後に検討する。
