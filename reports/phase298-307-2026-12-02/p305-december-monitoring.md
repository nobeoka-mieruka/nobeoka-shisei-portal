# Phase305：12月定例会（第28回）の自動監視強化（基準日 2026-12-02）

担当：監視台帳（councilWatchedDocuments.json）・巡回対象（archiveCrawlerTargets.json）・回帰テスト。
sync-council-data.mjs・scripts/auto-update/*・.github/workflows/* は別の担当が編集中のため触っていない（必要な変更は .json の proposedScriptChanges に記録）。TASKS.md・PROJECT_PLAN.md・updateHistory.json・package.json は編集していない。`npm run build` と git 操作は実行していない。
公式サイトへのアクセスは、順番に1件ずつ取得した（合計およそ15回）。

## 1. 監視の対応状況

| 対象 | 公式の掲載先 | 検知する仕組み | 間隔 | 判定 |
|---|---|---|---|---|
| 12/8〜10 一般質問：質問通告書16件 | 1416.html → 1402.html | 監視台帳（question-notice）に登録済み | 5日ゲート | 既存で検知可能 |
| 12/8〜10 一般質問：答弁（会議録） | 会議録検索システム | check-question-transcript-publication（質問の予定16件から会期 2026-12 を自動で待ち対象にする） | 毎日 | 既存で検知可能 |
| 12/8〜10 一般質問：録画配信 | 28033.html | 無かった → 議会新着RSSで補う | 5日ゲート | **新規** |
| 12/11・12/14〜15・12/16 委員会：開催予定表の改訂 | 6758.html（29939.pdf） | sync-council-data（会議日程）。同じURLの差し替えはハッシュの変化、別URLは新規として検知 | 5日ゲート | 既存で検知可能 |
| 委員会の審査結果・12/18 採決結果 | 1456.html | update-council-documents（審議結果PDFを毎日再取得） | 毎日 | 既存で検知可能 |
| 会議日程の確定版 | 6758.html | sync-council-data（会議日程） | 5日ゲート | 既存で検知可能 |
| 12月補正予算：議決結果 | 1456.html | 同上（審議結果） | 毎日 | 既存で検知可能 |
| 12月補正予算：予算書の追加（追加提案など） | /soshiki/18/48542.html | dry-run finance | 毎日 | 既存で検知可能 |
| 会議録（第27回・第28回） | 会議録検索システム | check-pending-council-minutes（既知会期は第24〜26回のみ）＋ check-question-transcript-publication | 毎日 | 既存で検知可能 |
| 市議会だより（次号） | 1457.html | 無かった | 5日ゲート | **新規** |
| 意見書・決議（12/18） | 19435.html | sync-council-data（意見書・決議） | 5日ゲート | 既存で検知可能 |

## 2. 新しく登録したもの（archiveCrawlerTargets.json：25件 → 27件）

| ID | URL | 理由 |
|---|---|---|
| council-newsletter | /site/gikai/1457.html | 市議会だよりの新しい号を検知する仕組みが無かった。generalQuestions.json の newsletterUrl・billVotes.json の関連資料（第109号）の掲載元。 |
| council-news-rss | /rss/10/site-26.xml | 議会サイト全体の新着（会議日程・審議結果・通告書・市議会だより・YouTube配信・意見書・訃報）。取り込みは既存の仕組みが行い、これは見落とし防止の補助。YouTube配信ページ（28033.html）は単独では登録しなかった（RSSで更新が分かるため、重複を避けた）。 |

2件とも、2026-12-02 に2回取得し、HTTP 200 と正規化ハッシュ（sha256OfBufferForDiff）が一致することを確認した。
監視台帳（councilWatchedDocuments.json）の件数は 104件のまま（新規登録なし）。台帳の分類は sync-council-data.mjs が管理しているため、市議会だよりを台帳に入れるには分類の追加が必要になる（提案2）。日程案 29821.pdf と開催予定表 29939.pdf の2件に、今日の再確認の記録（確定版の掲載なし、ハッシュ一致）を notes に追記した。

blockedTaskWatch.json は変更していない。TASK-217・TASK-219 は BLOCKED ではなく公式資料の公開待ちで、検知は既存の日次の仕組み（審議結果・会議録）で足りるため、エントリを追加しなかった。

## 3. 確定日程の確認結果（2026-12-02）

- 会議日程ページ（6758.html）の更新日は 2026年11月27日のまま。掲載は「第28回延岡市議会（定例会）会議日程」29821.pdf（令和8年11月20日）と開催予定表 29939.pdf（令和8年11月27日）の2件だけ。
- 29821.pdf と 29939.pdf のハッシュは台帳の登録値と一致（差し替えなし）。**確定版の会議日程は掲載されていない。** データの日程は変更していない（開催日・会期は引き続き未登録）。
- 議会新着RSSの最新項目は 2026-12-01（質問通告書の掲載）。12/2 時点で会議日程の更新は無い。

## 4. 公開状況（2026-12-02）

| タスク | 確認した資料 | 状況 | 対応 |
|---|---|---|---|
| TASK-217（12月補正、議決後） | 1456.html（更新日 11月27日）：第28回は 29912.pdf（先議の議案第73号）のみ。48542.html：12月補正の予算書 29932.pdf・概要書 29933.pdf は掲載済み | 補正予算は未議決（12/18 採決予定） | WAITING_EXTERNAL のまま |
| TASK-219（第28回閉会後の資料） | 6758.html・1456.html・1457.html（最新号は第109号、更新日 11月2日）・28033.html（更新日 10月13日、12月定例会の配信一覧は未掲載） | 一般質問・委員会・最終日はいずれも未実施 | WAITING_EXTERNAL のまま |
| TASK-004（第27回会議録） | 会議録検索システムの令和8年の会期一覧 | 第24回定例会・第25回臨時会・第26回定例会のみ。第27回は未公開 | blocked のまま |

## 5. スクリプト変更の提案（proposedScriptChanges。本作業では編集していない）

1. 【sync-council-data・ワークフロー】12/7〜12/25 の会期中だけ、会議日程・意見書の巡回間隔を5日から1日に短くする（例：sync-council-data.yml に `SYNC_GATE_HOURS` を渡し、会期中は 20時間にする）。いまは開催予定表の改訂や 12/18 の意見書の検知が最大5日遅れる。
2. 【sync-council-data】市議会だより（1457.html）を `council-newsletter` 分類として syncGenericListing で巡回し、号ごとの PDF をハッシュつきで台帳に入れる。validate-data の分類一覧にも追加が必要。今回は巡回対象（ページ全体のハッシュ）で代わりに検知する。
3. 【check-pending-council-minutes.mjs】新しい会期が見つかったときの通知文が「第27回」に固定されている。第28回が先に（または同時に）見つかった場合に備え、見つかった会期名ごとに文を出し分ける。第27回を反映したら既知会期に追加する（W10 から継続）。
4. 【ワークフロー（Civic archive crawler）】巡回の5日ゲートは対象全体に効くため、市議会だより・議会新着RSSも最大5日遅れる。会期中は crawler を `--force` で毎日動かすか、議会関係の対象だけ毎日巡回する。
5. 【archiveCrawlerState.json】追加した2件の初期エントリが無いため、validate:data の警告が2件増える（26→28）。次に state がコミットされると消える。

## 6. 検証

- `node scripts/test-monitoring-phase305.mjs`（新規、ネットワークなし）：36 checks, 0 failures
- `node scripts/test-monitoring-phase295.mjs`：53 checks, 0 failures
- `node scripts/test-question-notice-lifecycle.mjs`：32件成功
- `npm run validate:data`：errors=0、warnings=28（追加した2件の state 未登録の警告で +2）
- `npm run typecheck`：成功
- `npx oxlint scripts/test-monitoring-phase305.mjs`：指摘なし
- package.json には新しいテストを追加していない（親が `test` に `node scripts/test-monitoring-phase305.mjs` を加えるとよい）。

## 7. 変更したファイル

- src/data/archiveCrawlerTargets.json（2件追加）
- src/data/councilWatchedDocuments.json（2件の notes に今日の確認を追記）
- scripts/test-monitoring-phase305.mjs（新規）
- reports/phase298-307-2026-12-02/p305-december-monitoring.md・.json（本報告）
