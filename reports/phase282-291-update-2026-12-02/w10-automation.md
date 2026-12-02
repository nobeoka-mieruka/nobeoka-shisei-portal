# Phase291（Worker 10）自動更新・データ品質 調査報告（基準日 2026-12-02）

担当範囲：GitHub Actions の稼働状況、自動巡回の第28回定例会（令和8年12月定例会）追従、差分検知・重複防止、Sync council data の検出内容、Cloudflare Pages 反映、出典リンク切れ。
src/data 配下は編集していない（必要な修正は §8「親への反映依頼」）。git 操作はしていない。

## 1. GitHub Actions 稼働状況（2026-10-20〜12-01）

| ワークフロー | 実行数 | 失敗 | 備考 |
|---|---|---|---|
| Update council documents（日次） | 43 | 0 | 毎回 commit（大半は lastCheckedAt・attemptCount の更新のみ） |
| Civic archive crawler（5日ゲート） | 42 | 0 | 直近の実処理 12/01（126.8時間経過で実行） |
| Sync council data（5日ゲート） | 42 | 0 | 実処理は 11/19・11/24・11/30 のみ（他は SYNC_RAN=false） |
| Auto-update pipeline (dry-run audit) | 44 | 0 | 最新 11/30 22:18 UTC |

- 10/20 以降、失敗ゼロ。10/18 の台帳不整合（前回 §9）は再発していない。
- 定期実行の開始が cron 時刻から大きく遅れている（例：Update council documents は cron UTC 21:00 に対し、実際の開始は翌 00:30〜09:38 UTC）。GitHub 側の混雑による遅延で、日付をまたぐことはあっても1日1回は実行されている。12月の重点日の当日中に反映される保証はない（翌日になる場合がある）。

### dry-run 判定（2026-11-30 実行 #46525805407）

| Updater | 判定 | 内容 |
|---|---|---|
| bills | GREEN 28 | 第28回の審議結果 29912.pdf を含む 28件すべて GREEN |
| questions | GREEN 13 / 除外 14 | 判定対象は councilWatchedDocuments.json に載っている 9月定例会の通告書のみ。12月定例会の通告書18件は台帳未登録のため対象外（§4） |
| finance | YELLOW 3 | (1) 令和8年度12月補正（一般会計）未登録：予算書 attachment/29932.pdf・概要書 29933.pdf（/soshiki/18/48542.html）／(2) 12月補正（1次）（企業会計）未登録：予算書 29914.pdf（/soshiki/55/48610.html）／(3) 24913.pdf（CI に基準ハッシュが無いための既知の YELLOW。§5 で改善） |
| population | YELLOW 1 | 人口 xls が attachment/29751.xls に変わり、基準日 2026-11-01（人口 107,496、男 51,097、女 56,399、世帯 49,962）を新規検出。未登録 |

## 2. 直近の自動更新コミット

### 18571546（2026-10-23）「BLOCKEDタスクの一次資料に変化を検知（review_required）」

- 生成元：civic-archive-sync.yml の `check-blocked-resume.mjs`。
- 検知：TASK-016B（市長の後援会 pf-org-001＝みうら久知後援会の令和7年分政治資金収支報告書待ち）の監視先「宮崎県 政治資金収支報告書の公表」ページ（https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public.html）のハッシュが変化（00e2dec7… → 1314e14e…）。blockedTaskWatch.json の status を blocked→review_required に変更。
- 10/23 の変化の中身：同ページに「令和8年10月1日公表分」（/public/kaisan/2026/20260916182422.html、解散団体分）が追加されたもの。活動中の後援会とは関係しない。
- **その後（11/30）に再開条件が成立している**：同ページ（更新日 2026年11月30日）に「令和7年分（令和8年11月30日公表）」（/public/teiki/2025/index.html）が掲載された。資金管理団体の一覧（/public/teiki/2025/sonota/03sonotanoseijidantai_shikinkanridantai.html）に「みうら久知後援会（PDF：435KB）」= https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2025/sonota/documents/435.pdf がある。
- 一度 review_required になったエントリは再通知しない仕様のため、11/30 の公表は自動では知らされない。10/23 以降、人による確認（lastAcknowledgedHash の更新）はされていない。→ 親への依頼 P1。
- このコミットで TASK-011 が判定結果から消えているのは、TASK-011 が監視リストから外された（以前に解消済み）ため。異常ではない。

### 1f771194（2026-11-28）第28回定例会の審議結果を自動登録

- 議案等審議結果ページ（/site/gikai/1456.html、2026年11月27日更新）に「第28回延岡市議会定例会(12月定例会)」attachment/29912.pdf（33KB）が掲載され、日次更新が新規検出した。
- 自動で次を登録・公開：councilSessions.json に会期 `2026-12`（第28回、会期日程や開会日は無し）、billVotes.json に `2026-12-gian-73`（議案第73号 工事請負変更契約の締結（市営住宅（旭ケ丘南団地）63-1-3棟・63-2-4棟エレベーター設置工事その1）、議決日 2026-11-27、原案可決、市長提出、verificationStatus=verified）、updateHistory u200・u201、PDF の保存（/council-documents/2026/2026-12/results/deliberation-results.pdf）。
- 開会日（11/27）に先に議決された議案（先議）の結果と考えられる。会議日程（29821.pdf）で開会日と先議の扱いを照合しておくとよい（親への依頼 P3）。

### 2f291f2d・b4ed2fec・a0bcae51（11/29〜12/01）

- 実データの変化なし。councilDocumentSources.json の lastCheckedAt、blockedTaskClassification.json（TASK-004）の lastCheckedAt・attemptCount（113回）、台帳・レポートの日時だけを更新。
- 一般質問の会議録公開監視（question-transcript-publication.json）：NO_CHANGE。第27回（9月定例会）の会議録はまだ会議録検索システムに無い（令和8年は第24〜26回のみ）。

## 3. 第28回定例会（12月定例会）への追従

2026-12-02 時点の公式ページの状況と、それを検知する仕組み：

| 資料 | 公式の状況（12/02確認） | 検知する仕組み | 追従 |
|---|---|---|---|
| 会議日程 attachment/29821.pdf | /site/gikai/6758.html（11/27更新）に掲載 | sync-council-data（5日ゲート） | 11/24・11/30 の実行で「新規2件」として検出済み。ただし PR 作成無効のため台帳に入っていない（§4） |
| 常任委員会・特別委員会開催予定表 attachment/29939.pdf | 同上 | 同上 | 同上（上記の新規2件のもう1件） |
| 質問通告書（18件、29982〜） | /site/gikai/1416.html → 1402.html（12/01更新、12月8日〜10日の個人質問） | sync-council-data（5日ゲート） | 未検出。前回の実処理は 11/30 00:32 UTC で、次の実処理は 12/05 以降の実行。そこで検出される見込み |
| 議案等審議結果 | 1456.html に 29912.pdf（先議分） | update-council-documents（日次） | 検出・登録済み。最終日（12/18）の結果は、同じ URL の差し替えでも別 URL の追加でも検知できる（§5） |
| 会議録 | 第27回・第28回とも未公開 | update-council-documents 内の check-pending-council-minutes／check-question-transcript-publication（日次） | 公開されれば翌日の実行で検知（第27回は TASK-004 の議案第48号と 9月の一般質問13件） |
| 予算書・補正予算 | 12月補正の予算書・概要書を公開済み | dry-run finance（日次） | 検出済み（YELLOW、未登録） |

判断：
- 審議結果（日次）・会議録（日次）は 12/8〜12/18 の重点日にそのまま追従できる。対象 URL や会期判定の追加は不要。
- 会議日程・通告書は 5日ゲートのため検知が最大5日遅れるが、検知しても PR 作成が無効でデータに入らない構造（§4）が先に効いているので、ゲートだけ短くしても効果がない。スケジュールは変更していない（重複スケジュールも追加していない）。
- 12月定例会の一般質問「予定」を generalQuestions.json に登録すれば、check-question-transcript-publication が質問日から会期 `2026-12` を自動で監視対象に加える。監視スクリプトの変更は不要。
- check-pending-council-minutes.mjs の既知会期は「第24〜26回」。第27回の会議録が出た日に MANUAL_REVIEW として通知する（意図どおり）。第27回を反映した後で既知会期に「第27回定例会」を追加する必要がある（今回は会議録が未公開なので変更しない）。

## 4. Sync council data（PR 作成無効）の検出内容

- リポジトリ変数 BOT_PULL_REQUESTS_ENABLED は未設定のまま。検出結果はジョブ要約と Artifact にだけ残り、councilWatchedDocuments.json には入らない（設定変更はユーザー判断のため行っていない）。
- 直近の実処理（11/30、#46329529376）の検出：
  - 会議日程：検出2・**新規2**・URL変更の疑い2（29821.pdf 第28回会議日程、29939.pdf 開催予定表。台帳の 28674.pdf（第27回日程）・29336.pdf（前の予定表）はページから消えている）。11/24 の実行でも同じ「新規2」を検出しており、台帳に入らないため毎回同じものを新規として出し続ける。
  - 意見書・決議 44件・委員会活動報告書 6件：変化なし。
  - 質問通告一覧：変化なし（11/30 時点ではまだ第27回のページ。12/01 に第28回へ切り替わった）。
  - 議員名簿：変化なし。
- 影響：
  - dry-run（questions）が見る台帳も更新されないため、12月の通告書18件は dry-run の判定対象にもならない。
  - Civic archive crawler は、コミット済みの reports/sync-council-data-report.json（2026-10-20 のローカル実行分）を毎回読み込むため、「general-question: unchanged」「member-roster: changed」を 10/20 の結果のまま表示し続けている（12/01 の実行でも 10/20 の結果）。

## 5. 差分検知・重複防止・失敗時ログの確認

- 新規 PDF の検出：1456.html のリンクを毎日照合し、新しい URL を新規登録（29912 で実際に動いた）。
- 同じ URL のファイル差し替え：保存済み PDF と公式 PDF の SHA-256 を毎回比較し、違えば保存し直して `updatedPendingReview`（人の確認待ち）にする。
- 別 URL への差し替え：新しい URL は同じ会期 `2026-12` に `results-2` として追加し、消えた URL は `removed`／`removedPendingReview` にする（PDF は削除しない）。既知の PDF の多くが一度に消えた場合は中止する。
- 重複登録の防止：議案 ID は `会期-gian-番号`（例 2026-12-gian-73）で決まり、同じ ID があれば上書きせず照合だけする。人が登録したデータ（extractionSource≠automatic）は上書きせず、内容が違えば「手動データとの不一致」として報告する。
- 失敗時：取得エラーは記録して次の資料へ進み、各スクリプトのレポートと Artifact（90日保存）に残る。dry-run は gate.mjs で RED・サーキットブレーカー・検証失敗があるとジョブを失敗させる（TASK-212）。
- 24913.pdf の YELLOW（既知の問題）：state/ が .gitignore のため CI では前回のハッシュが無く、毎回 outcome=new→YELLOW になっていた。12/02 に再取得したハッシュは 18b35924…（Last-Modified 2025-11-14）で、TASK-213 で人が照合したものと同じ。→ §6 の変更で、人が確認済みのハッシュを Git 管理するようにした。

## 6. 加えた変更

1. `scripts/auto-update/finance/acknowledged-hashes.json`（新規）
   - 人が原本を照合済みのハッシュを記録するファイル。fundPolicyPdf（24913.pdf）＝18b3592480a6487fe02aafb6a9f091e4e255117b0944367ec848b3db62895444、acknowledgedAt 2026-10-21、根拠 TASK-213。
2. `scripts/auto-update/finance/update-finance.mjs`
   - `loadAcknowledgedHashes()`・`decideBinaryHashOutcome()` を追加。確認済みハッシュがあればそれと比べる（一致：unchanged→GREEN。不一致：updated→YELLOW。人がファイルを更新するまで毎回 YELLOW を出す）。無ければ従来どおり state/ と比べる。レポートの extractionStatus に比較基準（acknowledged / previous-run / none）を出す。
   - 確認済みハッシュは自動では書き換えない。state/ の扱いと、YELLOW を出す条件（new/updated）は変更していない。
   - 判定を6パターンでスクラッチ検証（6/6）。`node --check`、oxlint、test-finance-source-hierarchy（1007 checks 0 failures）、test-display-consistency-and-dryrun-gate（15件成功）、typecheck は通過。
   - 次回の dry-run から 24913.pdf は GREEN になり、finance は 12月補正の2件だけが YELLOW として残る見込み。
3. `scripts/check-external-links.mjs`
   - `--out=<path>` オプションを追加。キャッシュは reports/external-link-check.json から読むだけで、結果は指定したパスへ書き出す（並行作業中に共有レポートを書き換えないため）。オプションを付けない場合の動きは従来どおり。

4. `scripts/auto-update/population/resolve-population-source.mjs`（親の追加依頼、W05 の調査より）
   - PINNED_POPULATION_XLS_URL を 29305.xls（404）から 29751.xls（令和8年11月1日現在、12/02 に HTTP 200 を確認）へ更新し、ID 変更履歴のコメントに追記。
   - scripts/test-population-source-resolution.mjs はモジュールの定数を使わず自前の固定値（28990）で検証しているため、変更は不要。53件成功。
5. `scripts/auto-update/population/update-population.mjs`（親の追加依頼）
   - loadProductionBaseline() が archiveFiscalYears.json の最大基準日（年1回しか進まない）だけを既知の最新値にしていたため、登録済みの月でも毎回「新しい基準日」と判定されていた。
   - financeDashboard.json の populationTrend.latest も読み、基準日が新しい方を既知の最新値とする（読めない・欠けている場合は従来どおり archiveFiscalYears だけ）。src/data は読むだけ。
   - 親が populationTrend.latest を 2026-11-01／107,496 に更新すると、次回の dry-run で 29751.xls の 11月1日の値は unchanged→GREEN になる。値が違えば updated→YELLOW。
   - `node --check`・oxlint は通過。
6. `.github/workflows/sync-council-data.yml`
   - PR 作成が無効な場合にジョブ要約へ出す案内文が、存在しない `npm run sync:council-data` を案内していたため、`node scripts/sync-council-data.mjs --force` に直した（文言だけ。動作は変わらない）。test-workflow-branch-policy は 50 checks 0 failures。

これ以外のワークフローは変更していない。スケジュールの追加・変更もしていない。

## 7. Cloudflare Pages（本番）

- https://nobeoka-shisei-portal.pages.dev/ ：HTTP 200（12/02 03:09 GMT）。
- origin/main = HEAD = 2f291f2d。コミットのチェック「Cloudflare Pages」は success。
- 本番の sitemap.xml は 2f291f2d の public/sitemap.xml とバイト単位で一致（2,248 URL、最新 lastmod 2026-11-28）。
- 本番の /council-documents/2026/2026-12/results/deliberation-results.pdf の SHA-256 はリポジトリの記録（f509534f…）と一致。トップページの表示は「最終更新 2026年12月1日」。
- 本番とリポジトリの差分はない。

## 8. 出典 URL のリンク切れ

既存の scripts/check-external-links.mjs に `--out` を付けて、結果をスクラッチに書き出した（C:\Users\ym198\AppData\Local\Temp\claude\8a742ed3ee477386\edeb6d30-5fb1-442e-9d5a-1d446710f23b\scratchpad\w10\external-link-check.json）。共有の reports/external-link-check.json は書き換えていない（実行前後の SHA-256 が一致）。前回のキャッシュ（10/20）は14日を超えていたため、952 URL をすべて再確認した。

- 結果：ok 882／redirect 13／404 47／server_error 4／error 6（会議録検索システムの URL は従来どおり対象外）。
- 前回 ok だった、または前回は無かった URL のうち、今回異常になったもの：30件。
  - **9月定例会の質問通告書13件（attachment/28849〜28861.pdf）が 404**：12/01 に 1402.html が第28回へ切り替わり、削除された。generalQuestions.json・civicEventTimeline.json・councilWatchedDocuments.json・searchIndex.json が参照している。6月定例会の14件と同じ手順（removed-suspected → 保存版の確認 → removed-confirmed）で扱う必要がある。次回の dry-run（questions）では「消失候補13件」になり、サーキットブレーカーが発動する可能性がある。
  - 第27回会議日程 28674.pdf、前の開催予定表 29336.pdf が 404（第28回版 29821・29939 に差し替え。councilWatchedDocuments.json・committeeMeetingSchedule.json・civicEventTimeline.json）。
  - 人口 xls 29305 が 404（archiveCrawlerTargets・archiveFiscalYears・financeDashboard・municipalityComparison。29751 へ）。
  - 市のページ soshiki/40/52207.html、soshiki/60/52197.html が 404（civicEventTimeline・publicComments）。
  - 西都市の PDF 2件が 404（municipalityComparison）。
  - 一時的な可能性があるもの：日向市 4件が 503、web.archive.org 3件・YouTube 3件が接続エラー（機械アクセスの拒否やタイムアウトの可能性）。日を改めて再確認する。

## 9. 親への反映依頼

1. **[高] TASK-016B（政治資金）**：宮崎県が令和7年分の定期公表を 2026-11-30 に実施した。みうら久知後援会の収支報告書 https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2025/sonota/documents/435.pdf （掲載先は「資金管理団体」の一覧 /teiki/2025/sonota/03sonotanoseijidantai_shikinkanridantai.html）。原本を照合して年度別収支を登録し、blockedTaskWatch.json の TASK-016B の lastAcknowledgedHash を現在のハッシュへ更新して status を整理する（10/23 の検知は解散団体分で無関係だったことも記録）。pf-org-001 の organizationType は「確認中」だが、県の一覧では資金管理団体として掲載されている（確認してから反映）。
2. **[高] 第28回の会議日程・開催予定表・質問通告書を台帳へ反映**：councilWatchedDocuments.json に 29821.pdf（第28回会議日程）・29939.pdf（開催予定表）と、1402.html の質問通告書18件（12月8〜10日）を入れる。ローカルで `node scripts/sync-council-data.mjs --force`（npm script は無い。ワークフローの案内文にある `npm run sync:council-data` は package.json に存在しない）を実行して人が確認する方法が既存の手順。28674.pdf・29336.pdf の扱い（ページから消えたもの）もこのとき判断する。
3. **[中] 会期 `2026-12` の補完**：自動登録された councilSessions.json の `2026-12` に会期（開会 11/27〜閉会予定）や会議日程の出典が無い。29821.pdf を元に担当 worker が補完する。議案第73号（11/27 議決）が先議であることを日程で照合する。12月定例会の議案を手入力する場合、ID は自動抽出と同じ `2026-12-gian-番号` にする（重複登録を防ぐため）。
4. **[中] 財政：令和8年度12月補正**：budgetRevisions.json に「12月補正」（一般会計、予算書 29932.pdf・概要書 29933.pdf）と「12月補正（1次）（企業会計）」（予算書 29914.pdf）が未登録。原本で補正前・補正額・補正後・議案番号を確認して登録する。
5. **[中] 人口 2026-11-01 現在**：attachment/29751.xls（人口 107,496、男 51,097、女 56,399、世帯 49,962：dry-run の抽出値なので原本で照合してから登録）。financeDashboard.json の populationTrend.latest を更新すれば、§6-5 の修正で dry-run の YELLOW も解消する。
6. **[低] archiveCrawlerTargets.json の population**：固定 URL attachment/29305.xls が 404（12/01 の巡回で「削除候補（404 連続3回）」）。現在の資料は 29751.xls。毎月 ID が変わるので、固定 URL を差し替えるか、dry-run（population、出典 URL を自動解決）に任せて crawler 側を外すかを判断する。
7. **[高] 9月定例会の質問通告書13件（28849〜28861.pdf）が 404**：councilWatchedDocuments.json の status を removed-suspected にし、generalQuestions.json などの出典を保存版へ差し替えるか検討する（6月定例会の14件と同じ扱い）。放置すると dry-run（questions）がサーキットブレーカーで RED になる可能性がある。
8. **[中] その他の 404**：28674.pdf・29336.pdf（第28回版へ差し替え）、soshiki/40/52207.html・soshiki/60/52197.html、西都市の PDF 2件。各担当 worker で出典を確認する。外部リンク監査のキャッシュ（reports/external-link-check.json）を更新する場合は、スクラッチの結果を親が取り込む。
9. **[低] TASK-004**：第27回の会議録は未公開（12/01 時点）。変更なし。

## 10. 未解決・ユーザー判断事項

- BOT_PULL_REQUESTS_ENABLED の設定（Sync council data・dry-run の PR 方式）：ユーザー判断。未設定のままなら、会議日程・通告書・意見書の新規資料は人がローカルで巡回して取り込む運用が続く。
- Civic archive crawler が古い sync-council-data-report.json（10/20）を読み続ける問題：PR 方式が無効な限り、レポートは CI の Artifact にしか残らない。対応案：(a) sync-council-data.yml で reports/sync-council-data-report.json を actions/cache に保存し、civic-archive-sync.yml で復元する、(b) crawler 側でレポートの日時が N 日より古ければ「stale」と表示する。どちらも複数ワークフローにまたがるため、今回は提案だけにした。
- GitHub Actions の定期実行の遅延（最大約12時間）：12月の重点日に即日反映が必要なら、その日に workflow_dispatch で手動実行する（新しいスケジュールは追加しない）。
- 第27回反映後の check-pending-council-minutes.mjs 既知会期の更新（会議録公開後）。
