# Phase295：自動更新・監視対象の確認と強化（基準日 2026-12-02）

担当：監視・巡回系スクリプトと巡回対象。`.github/workflows/*.yml` は編集していない（workflow スコープ無し）。`src/data/blockedTaskWatch.json` は触っていない（政治資金 worker が編集中）。git 操作、`npm run build`、`generate:*`、データを書き換える `fetch:*` は実行していない。新しいワークフロー・スケジュールは作っていない。

## 1. 監視対象のカバー状況（9分野）

凡例：covered＝新しい公表を既存の仕組みで検知できる／partial＝検知はできるが遅い・反映が手作業・誤検知がある／missing＝監視されていなかった。
「→」は今回の変更後の状態。どの仕組みも**検知だけ**を行う。内容の反映は人が一次資料で確認してから行う（正確性を確認できない更新は自動で反映しない）。

| 分野 | 公式URL | 監視している仕組み | 状況 | 今回の対応 |
|---|---|---|---|---|
| 市議会：会議日程（案）29821・開催予定表 29939 | /site/gikai/6758.html | sync-council-data.mjs（session-schedule、5日ゲート） | partial | PR 作成が無効なため、検知しても台帳に入らない（W01 が手作業で登録済み）。スクリプト側の変更は不要 |
| 市議会：質問通告書・一覧 | /site/gikai/1416.html → 1402.html | sync-council-data.mjs（question-notice、5日ゲート）＋ dry-run questions（毎日） | partial → covered | **`&nbsp;` 入りの氏名で議員IDが null になる不具合を修正**（実ページで照合 15/16 → 16/16）。PR 無効による手作業の取り込みは変わらない |
| 市議会：審議結果 | /site/gikai/1456.html | update-council-documents（毎日） | covered | なし（29912.pdf を 11/28 に自動登録済み） |
| 市議会：会議録 | kensakusystem.jp | check-pending-council-minutes／check-question-transcript-publication（毎日） | covered | なし（第27回を反映した後で既知会期を更新する） |
| 政治資金収支報告書 | 県選管 public.html（令和7年分は /public/teiki/2025/） | crawler `election-fund-report` ＋ blockedTaskWatch TASK-016B | partial → covered | **review_required の後にページがさらに変わったときも再通知するよう修正**（10/23 の無関係な検知の後、11/30 の本命の公表が通知されなかった） |
| 市長記者会見 | /site/mayor/（会見ページ 53234・52730 などが一覧に載る） | crawler `mayor-office-index` | covered | 変化したページを URL つきでログ・ジョブ要約に出すようにした（以前は件数だけ） |
| 市長交際費 | /site/mayor/49506.html（月次 PDF 29728・29729 など） | なし | missing → covered | **crawler の対象 `mayor-entertainment-expenses` を追加** |
| パブリックコメント | /soshiki/6/1699.html | crawler `public-comment-status` | covered | なし（年度ごとに URL が変わる） |
| 人口統計 | /soshiki/1/1364.html、attachment/29751.xls | dry-run population（毎日、1364.html から xls を自動で解決）＋ crawler `population`（固定 xls） | covered（dry-run）／crawler は partial | 変更なし。crawler の固定 URL は月ごとに 404 になる（提案4） |
| 広報のべおか | /site/koho/1714.html（7527.html は最新号ページ） | なし | missing → covered | **crawler の対象 `koho-nobeoka-backnumber` を追加**（7527 は同じ号を別の添付IDで載せるため、重複を避けて対象にしない） |
| 財政：当初・補正予算 | /soshiki/18/、48542.html、/soshiki/55/48610.html | dry-run finance（毎日、段階ごとの登録漏れ検知） | covered | なし（12月補正は YELLOW で検知済み） |
| 財政：財政事情 52850 | /soshiki/18/48505.html（一覧） | なし | missing → covered | **crawler の対象 `finance-situation-index` を追加** |
| 財政：予算編成方針 | 24913.pdf（令和8年度分）。令和9年度分の掲載先は未特定 | crawler `fund`＋dry-run finance（24913 のハッシュ） | partial | 掲載先ページが分からないため対象を追加していない（未解決1） |
| 監査結果 | /soshiki/78/1210.html、31306・1208 ほか | なし | missing → covered | **crawler の対象 `audit-settlement-opinion`（1210）と `audit-committee-rss`（監査委員事務局 RSS）を追加** |

追加した5件は、事前に2回ずつ取得して HTTP 200 と、正規化ハッシュ（`sha256OfBufferForDiff`）が安定していることを確認した。財政課の RSS（soshiki-2-18.xml）は 52850（11/1 公表）が載っていなかったため使わず、一覧ページ 48505 を対象にした。監査の RSS には 1210 の更新が載らないことがあるため、1210 も別に対象にした。

## 2. 既知の構造課題

### (a) review_required になった BLOCKED 監視が再通知されない → 修正（scripts/check-blocked-resume.mjs）
- 通知したときのハッシュを `lastNotifiedHash` として記録する。この項目はスクリプトだけが書き、人の承認を表す `lastAcknowledgedHash` とは別。
- review_required のまま、現在のハッシュが通知時から変わっていれば `renotified_review_required` として通知する。status は review_required のまま、`lastTransitionAt` を更新し、`BLOCKED_RESUME_CHANGED=true` を出す。後続のフル検証ゲートとコミットは既存のワークフローの手順がそのまま動く。
- `lastNotifiedHash` が無い既存エントリは、前回のレポート（reports/blocked-resume-check-report.json の newHash。新しく追加した notifiedHashes 欄も読む）を基準にする。どちらも無ければ再通知しない（従来どおり）。
- 変えていない点：`ready` へは変更しない。`lastAcknowledgedHash` は書き換えない。同じ内容なら再通知しない。
- 現時点の TASK-016B は、政治資金 worker が承認済みハッシュ 7cb3b47e… で blocked に戻している。そのため次の巡回は no_change になる見込み。

### (b) Civic archive crawler が古い sync-council-data-report.json を読み続ける → 修正（scripts/run-archive-crawler.mjs）
- 既存実装のレポートが 168時間（7日）より古いか、実行日時が無い場合は、その結果を今回の結果として使わない。`skipped` にして理由（実行日時・何日前か）を記録する。error にしなかったのは、error だと lastSuccessfulRunAt が進まず、5日ゲートが毎日開いてしまうため。
- 120時間ゲートで巡回しなかった回のレポート（ran=false）も `skipped` にする（従来は error）。
- あわせて見つかった同じ根の問題：CI では `archiveCrawlerState.json` がコミットされない（PR 方式が既定でオフ）。そのため毎回 2026-08-10 時点の状態と比べてしまい、一度変わった対象は毎回「変更」、人口 xls は毎回「404 連続3回目」と表示されていた。
  - 修正：前回の巡回結果を `targetBaseline` としてゲート状態ファイル（scripts/_archive-crawler-sync-state.json）にも保存する。このファイルは既存の actions/cache で実行をまたいで保持されている。コミット済みの state より新しければ、こちらを比較の基準にする。ワークフローの変更は不要。
  - 制約：変更後の最初の CI 実行だけは、まだ targetBaseline が無いので従来どおりコミット済みの state と比べる。
- 新規・変更・削除候補になった対象を、URL つきでログとジョブ要約の「変化があった公式ページ（要確認）」に出す。

### (c) sync-council-data.mjs の氏名欄の `&nbsp;` で議員IDが null → 修正（scripts/sync-council-data.mjs）
- 表のセルを `htmlCellToText()` で平文にする。タグを除き、`&nbsp;`・`&#160;`・数値文字参照・`&amp;` などを戻し、U+00A0 を空白にする。氏名は `normalizeNoticeMemberName()` で空白を除いてから名簿と照合する。会派名・質問方式の欄にも同じ変換がかかる。
- 実際の 1402.html（第28回）で読み取り専用の照合をした結果：16件中、修正前は15件、修正後は16件が一致（猪之鼻 哲＝m02）。名簿に無い氏名は従来どおり照合しない。

## 3. 変更したファイル

| ファイル | 内容 |
|---|---|
| scripts/sync-council-data.mjs | (c) の修正。テストから読み込めるように、直接実行したときだけ main() を呼ぶ形にした（ワークフローからの `node scripts/sync-council-data.mjs`、update-questions.mjs からの呼び出しは動きが変わらない） |
| scripts/check-blocked-resume.mjs | (a) の修正。判定を `evaluateBlockedWatch()` に切り出した。レポートに `notifiedHashes` 欄を追加 |
| scripts/run-archive-crawler.mjs | (b) の修正、比較の基準を実行間で引き継ぐ処理、変化した対象の URL つき列挙。純粋関数を export し、直接実行したときだけ main() を呼ぶ形にした |
| src/data/archiveCrawlerTargets.json | 監視対象を5件追加（20→25件）。mayor-entertainment-expenses、koho-nobeoka-backnumber、finance-situation-index、audit-settlement-opinion、audit-committee-rss |
| scripts/test-monitoring-phase295.mjs（新規） | 上記の回帰テスト 53件（ネットワークにはアクセスしない） |

## 4. 検証

- `node --check`：変更した3スクリプトとテスト、すべて OK
- `node scripts/test-monitoring-phase295.mjs`：53 checks, 0 failures
- 関連する既存テスト：test-question-notice-lifecycle（32件）、test-question-transcript-publication（34件）、test-display-consistency-and-dryrun-gate（15件）、test-workflow-branch-policy（50件）、test-population-source-resolution、いずれも成功
- `npm run validate:data`：errors=0、warnings=26。今回の対象追加で「対象が archiveCrawlerState.json に無い」という警告が5件増えた（21→26。親への依頼2）
- `npm run typecheck`：成功。`npm run lint`：エラー0、警告4（既存）
- 1402.html の氏名照合（読み取り専用）：16/16 一致

## 5. 提案（ワークフロー変更などで、今回は実施していない）

1. `package.json` の `test` に `node scripts/test-monitoring-phase295.mjs` を加える（package.json は今回の編集範囲外）。
2. （任意）sync-council-data.yml で reports/sync-council-data-report.json を actions/cache に保存し、civic-archive-sync.yml で復元する。そうすれば crawler が最新の会議日程・通告の検出結果を統合できる。今回の修正で、古い結果を最新のように表示することは無くなった。
3. （任意）crawler で「変化あり」になったとき、ジョブ要約だけでなく Issue などで通知する。現状、人が気づけるのはジョブ要約とログだけ。新しい通知手段になるため、ユーザーの判断事項。
4. crawler の `population` は固定の xls URL で、月ごとに 404（削除候補）になる。dry-run population が 1364.html から毎日 xls を解決しているので、crawler 側は URL を /soshiki/1/1364.html に変えるか、対象から外すとよい。notes には「解決に失敗したときの fallback」とあるため、意味が変わる。データ担当の判断として変更していない。
5. 年度で URL が変わる対象（交際費 49506＝令和8年度、パブコメ 1699＝令和8年度運用状況）は、4月に新年度のページへ差し替える必要がある。年次チェックリストに入れるとよい。
6. BOT_PULL_REQUESTS_ENABLED（PR 方式）の設定はユーザーの判断（前回から継続）。

## 6. 親への依頼

1. `package.json` の test に新しいテストを追加する（提案1）。
2. `src/data/archiveCrawlerState.json` に、追加した5件の初期エントリを入れる（lastStatus:null・lastContentHash:null・consecutiveNotFoundCount:0 など）。または、validate:data の警告5件を一時的なものとして受け入れる（次に state がコミットされると消える）。
3. 政治資金 worker（blockedTaskWatch.json）へ：今後は check-blocked-resume.mjs がエントリに `lastNotifiedHash` を書く（validate-data の検査対象外の項目で、影響はない）。TASK-016B のエントリを削除しても、crawler の `election-fund-report` は残るので、県選管ページの変化は今後も検知できる。令和8年分（2027年11月ごろ公表見込み）の待ちを BLOCKED 監視にするなら、新しいエントリを登録する。
4. 第27回の会議録が公開され反映されたら、check-pending-council-minutes.mjs の既知会期に「第27回定例会」を追加する（W10 から継続）。

## 7. 未解決

1. 令和9年度予算編成方針の掲載先ページが分からない（財政課ページ・RSS・一覧のどこにも無い。W04）。公開されたら掲載ページを crawler の対象に追加する。
2. 追加した5件は、次の CI 実行では「新規（比較基準なし）」として表示される（初回のみ）。
3. 変更後の最初の CI 実行は、まだ targetBaseline が無いため、コミット済みの古い state との比較になる（2回目以降は解消）。
