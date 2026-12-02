# Phase296 全データ鮮度監査（基準日 2026-12-02）

機械可読版：同じフォルダの `p296-freshness.json`（datasets / changes / parentRequests / unresolved）。
前回の Phase282〜292（コミット a43ef3e2）で更新した分野は、その報告書の値を引用し、再調査していない。

## 1. 結論

- 対象：src/data の97ファイル（templates ディレクトリを除く）。current 52、stale-updated 1、stale-unconfirmed 1、not-applicable 43（生成物・設定・別worker担当・空ファイル）。
- 実行した検証：`validate:freshness` errors=0 warnings=0。`validate:sources` errors=0 warnings=23（既存。NDL等の非市ドメイン）。`validate:completeness` 0件。
- **更新 1件**：`municipalityComparison.json`（7市比較）。財政指標の出典を、宮崎県「指標でみる宮崎県」市町村編10財政の令和7年度版（2026-06-12掲載、令和6年度決算）へ更新した。前回は令和6年度版（令和5年度決算）のままだった。
  - 7市×11項目＝77値。置き換える前に、旧版の77値すべてが登録値と一致することを確かめ、列の対応を検証した。
  - 延岡市の令和6年度値は archiveFiscalYears.json の FY2024 と一致する（財政力指数0.525〔0.53〕、実質公債費比率8.6、将来負担比率15.9、経常収支比率97.2）。
  - あわせて、延岡市の注記に残っていた人口の旧値（108,044人）を、29751.xls の7月1日の値 107,959人に直した。population.value はもともと正しい値だった。
- **親への必須依頼**：`src/pages/CompareMunicipalitiesPage.tsx` の見出しと説明文（L133・L148・L152・L166）に「令和5年度決算」「令和5年1月1日」と直接書かれている。データと同じコミットで「令和6年度決算」「令和6年1月1日」に直す必要がある（src/ は担当外のため未編集）。
- TASK-217・TASK-219・第27回会議録：いずれも未公開。**WAITING_EXTERNAL を維持**し、データは変更していない（第4節）。

## 2. 鮮度表

| ファイル | 収録の最新日／基準 | 公式資料の最新公表 | 状態 | 対応 |
|---|---|---|---|---|
| adminReviewQueue.json | 生成物 | — | not-applicable | 生成物（管理キュー）。編集対象外 |
| archiveAiCategoryCandidates.json | 生成物 | — | not-applicable | 生成物（AI分類候補）。編集対象外 |
| archiveAiJobs.json | 2026-08-04（ジョブ記録） | — | not-applicable | 内部ジョブ記録。公式資料と対応しない |
| archiveAiSummaries.json | 0件 | — | not-applicable | 空 |
| archiveCommitteeMembers.json | lastVerifiedAt 2026-09-01、termStart 2025-05-09（歴代委員） | — | current | 歴代アーカイブ。現行委員会はcommittees.json（W02で10/14現在を確認済み） |
| archiveCouncilDocuments.json | decisionDate 2026-07-03 | 2026-11-27 | current | 第26回まで。第27回以降は会議録・閉会後資料待ち（第27回会議録未公開） |
| archiveCouncilLeadership.json | 歴代（〜2012年）、accessed 2026-08-29 | — | current | 歴史データ（会議録からの抽出）。現職の議長・副議長はcouncilLeadershipTerms.json（2026-05-08就任）。第27・28回の審議結果に議長・副議長選挙なし |
| archiveCouncilRelations.json | 0件 | — | not-applicable | 空 |
| archiveCrawlerState.json | 2026-10-01 | — | not-applicable | クローラ状態（別worker担当領域） |
| archiveCrawlerTargets.json | - | — | not-applicable | 別worker担当（編集禁止） |
| archiveEntityExtractionCandidates.json | 0件 | — | not-applicable | 空 |
| archiveFiscalYears.json | FY2025決算（審査意見書）・人口2026-11-01 | 2026-11-13 | current | W04・W05で更新済み（Phase282〜292で確認済み・再調査なし） |
| archiveMayorTerms.json | 2025-07-20 就任（現職） | — | current | 市長選挙以降の変更なし |
| archiveMayors.json | 現職まで | — | current | 変更要因なし |
| archiveMemberAffiliations.json | 2025-03-21 | — | current | 会派の現況はfactions.json（10/14現在、W02確認済み） |
| archiveMemberProfiles.json | lastVerified 2026-10-20 | — | current | W02で名簿変更なしを確認（Phase282〜292で確認済み・再調査なし） |
| archiveMemberTerms.json | termEnd 2026-10-13 | — | current | W02（Phase282〜292で確認済み・再調査なし） |
| archivePolicies.json | 2026-06-23 | — | current | W03で公約一次資料に変化なし |
| archivePolicyCategories.json | 分類定義 | — | not-applicable | 分類マスタ |
| archivePolicyFiscalRelations.json | 0件 | — | not-applicable | 空 |
| archivePolicyQuestionRelations.json | 2件 | — | not-applicable | 関連付けデータ |
| archiveRelationCandidates.json | 生成物 | — | not-applicable | 生成物（関連候補）。編集対象外 |
| billProposalRoles.json | 役割定義 | — | not-applicable | マスタ |
| billVotes.json | 議案第73号（2026-11-27原案可決） | 2026-11-27 | current | 1456.html は2026-11-27更新のまま（29912.pdf、議案第73号のみ）。第28回の残り議案は12/18採決予定のため未掲載 |
| billVotesIndex.json | 生成物 | — | not-applicable | 生成物（議案索引）。編集対象外 |
| blockedTaskClassification.json | lastChecked 2026-12-01 | — | not-applicable | 管理データ |
| blockedTaskWatch.json | - | — | not-applicable | 別worker担当（編集禁止） |
| budgetRevisionBillsIndex.json | 生成物 | — | not-applicable | 生成物（補正予算索引）。編集対象外 |
| budgetRevisions.json | 令和8年度9月補正（2次分、2026-09-18議決） | 2026-11-27 | current | 12月補正（議案第56〜61号）は案の段階。議決（12/18予定）後に登録＝TASK-217 WAITING_EXTERNAL維持 |
| cityGuideCategories.json | カテゴリ定義 | — | not-applicable | マスタ |
| cityGuideConfig.json | 代表電話 0982-34-2111 | — | current | 変更要因なし |
| cityGuideEntries.json | lastChecked 2026-07-22〜08-11 | — | current | 担当課名は組織一覧（2026-12-02取得）と一致。個別の電話番号は全件再照合していない |
| cityOrganizationDivisions.json | dataAsOf 2026-08-11 | — | current | 2026-12-02取得の組織一覧と部局16区分が一致（変更なし） |
| cityOrganizationSections.json | dataAsOf 2026-08-11（83課） | — | current | 組織一覧の83課とID・名称が一致（差は全角/半角括弧の表記のみ）。電話・FAX・フロアの個別ページは再照合していない |
| citySpecialPosts.json | 監査委員 2026-06-12選任、lastVerified 2026-09-05 | — | current | 特別職ページ（2026-04-01更新）・監査委員（2025-05-09更新）・農業委員会（2026-04-01更新）に変更なし。第27回の人事同意（教育委員会委員・公平委員会委員・人権擁護委員候補）は本データの役職区分外。第28回では12/18に固定資産評価審査委員会委員の選任が予定（区分外、結果未公表） |
| civicEventTimeline.json | 生成物 | — | not-applicable | 生成物（年表）。編集対象外 |
| civicTimelineEvents.json | 2026-09-17（都市計画決定告示） | — | current | 手入力の厳選年表。定期公表資料と対応しない |
| committeeActivityReports.json | visitDate 2026-01-22 | — | current | 委員会視察報告。新しい公表は見当たらない |
| committeeMeetingSchedule.json | 2026-11-27現在版（29939.pdf） | 2026-11-27 | current | 6758.html は2026-11-27更新のまま（Phase282〜292で確認済み・再調査なし） |
| committeeReportActivity.json | meetingDate 2026-07-03 | — | current | 会議録由来。第27回会議録未公開のため据え置き |
| committees.json | lastVerified 2026-10-20、任期2026-05-16〜 | — | current | W02（名簿・委員会は10/14現在のまま） |
| compensationComparison.json | 延岡市 令和7年4月1日現在 | 2026-04-30 | current | 延岡市「人事行政の運営状況」は2026-04-30更新で令和7年4月1日現在のまま。宮崎市は令和8年度版を公表済みだが、延岡市と基準日をそろえるため更新しない |
| compensationPendingMunicipalities.json | 5件 | — | not-applicable | 未登録自治体の一覧 |
| councilDebateSpeeches.json | meetingDate 2026-07-03 | — | current | 会議録検索の2026年分は第24〜26回のみ（2026-12-02確認） |
| councilDocumentSources.json | 2026-11-28 | — | not-applicable | 自動取得の記録 |
| councilExtractionSources.json | 2026-11-28 | — | not-applicable | 自動取得の記録 |
| councilLeadershipTerms.json | 議長・副議長 2026-05-08就任 | — | current | 第27回・第28回（11/27現在）の審議結果に議長・副議長選挙なし |
| councilReports.json | 報告第23号（2026-10-05） | 2026-11-27 | current | 第28回の審議結果（11/27現在）に報告案件の掲載なし |
| councilSessions.json | 第28回（会期中）lastVerified 2026-12-02 | 2026-11-27 | current | W01（Phase282〜292で確認済み・再調査なし）。第27回会議録は2026-12-02時点でも未公開 |
| councilSpeechIndex.json | 生成物 | — | not-applicable | 生成物（発言索引（会議録由来、2026-06-25まで））。編集対象外 |
| councilSpeechSummaries.json | 2026-06-25（第26回） | — | current | 会議録由来。第27回会議録未公開のため最新 |
| councilWatchedDocuments.json | 2026-12-02 | — | not-applicable | 別worker担当（編集禁止） |
| dataCoverage.ts | 収録範囲 | — | not-applicable | 表示文言。今回の変更で記述の変更は不要 |
| dataQualitySummary.json | 生成物 | — | not-applicable | 生成物（品質集計）。編集対象外 |
| electionResults.json | 2025-07-20 市長選挙 | — | current | W08：補欠選挙の告示なし、次回市議選（任期満了2027-05-01）の期日未告知 |
| executiveCompensationComparison.json | 延岡市 令和7年4月1日現在／日向市 令和6年4月1日現在 | 2026-04-30 | stale-unconfirmed | 延岡市分は最新。日向市分（令和6年4月1日現在）の令和7年度版は、登録済みURL（display.php?cont=211025164943）がトップページへ転送され所在を確認できず未確認 |
| factions.json | officersAsOf 2026-10-14 | — | current | W02（Phase282〜292で確認済み・再調査なし） |
| financeDashboard.json | 令和7年度決算・人口2026-11-01 | 2026-11-01 | current | W04・W05（Phase282〜292で確認済み・再調査なし） |
| forestEnvironmentTax.json | sourcePageUpdatedAt 2026-10-07 | — | current | W04で2026-10-07更新のまま変更なしを確認（Phase282〜292で確認済み・再調査なし） |
| formerMembers.json | lastVerified 2026-12-02 | — | current | W02（Phase282〜292で確認済み・再調査なし） |
| generalQuestions.json | 12月定例会の通告16件（12/8〜10予定） | 2026-12-01 | current | W02（Phase282〜292で確認済み・再調査なし） |
| kohoNobeokaIssues.json | 広報のべおか12月号 | 2026-12-01 | current | W09（Phase282〜292で確認済み・再調査なし） |
| kohoOcrSearchIndex.json | 生成物 | — | not-applicable | 生成物（OCR索引）。編集対象外 |
| mayor.json | verifiedAt 2026-12-02 | — | current | W03（Phase282〜292で確認済み・再調査なし） |
| mayorAssetDisclosures.json | 令和7年12月31日現在（2026-05-15更新） | 2026-05-15 | current | 次回は令和8年分（例年5月頃） |
| mayorEntertainmentExpenses.json | 2026-10-30（10月分） | — | current | 11月分は公表期限12/15で未公表 |
| mayorPolicyProgress.json | referenceDate 2026-07-31 | — | current | W03（一次資料に変化なし） |
| mayorPressConferences.ts | 2026-11-20 定例記者会見 | — | current | W03（Phase282〜292で確認済み・再調査なし） |
| mayorPromiseMeasures.json | asOf 2026-07-31 | — | current | W03（一次資料に変化なし） |
| mayorPromiseMeasuresIndex.json | 生成物 | — | not-applicable | 生成物（索引）。編集対象外 |
| mayorPromises.json | lastVerified 2026-12-02 | — | current | W03（Phase282〜292で確認済み・再調査なし） |
| mayorPromisesIndex.json | 生成物 | — | not-applicable | 生成物（索引）。編集対象外 |
| memberSpeechAnalysis.json | 生成物 | — | not-applicable | 生成物（会議録由来の集計）。編集対象外 |
| members.json | verifiedAt 2026-08-12（現職25人） | — | current | W02で名簿・会派・委員会は10/14現在から変更なしを確認 |
| miyazakiCompensationComparison.json | 令和7年4月1日現在（県「令和7年度市町村公務員制度の概況」） | 2026-03-31 | current | 令和8年度版は未公表（県ページは2026-03-31更新のまま） |
| municipalityComparison.json | 財政：令和5年度決算 → 令和6年度決算 | 2026-06-12 | stale-updated | 宮崎県「指標でみる宮崎県」市町村編10財政 令和7年度版（2026-06-12掲載）で7市×11項目（77値）を更新。旧版の値77件は全件一致を確認してから置換。延岡市の人口注記の誤記（108,044人→107,959人）を訂正。表示文言（CompareMunicipalitiesPage.tsx）の更新が必要＝親への依頼1 |
| nationalCompensationRanking.json | 令和7年12月31日現在（2026-06-04公表） | 2026-06-04 | current | 年1回（例年6月）公表 |
| nobeokaCensusPopulation.json | 令和7年国勢調査確定値 | 2026-09-29 | current | W05（Phase282〜292で確認済み・再調査なし） |
| ogManifest.json | 生成物 | — | not-applicable | 生成物（OGP）。編集対象外 |
| petitionIntroducers.json | verifiedAt 2026-09-23 | — | current | 会議録由来。陳情第7号（10/5採択）の紹介議員は第27回会議録未公開のため未確認 |
| photoDimensions.json | 生成物 | — | not-applicable | 生成物（画像寸法）。編集対象外 |
| politicalFundOrganizations.json | - | — | not-applicable | 別worker担当（編集禁止） |
| politicalFundReports.json | - | — | not-applicable | 別worker担当（編集禁止） |
| prefectureCompensationRanking.json | 令和7年4月1日現在 | 2026-03-31 | current | 同上（令和8年度版未公表） |
| publicComments.json | 2026-12-01（ハートフルプラン21） | 2026-12-01 | current | W07（Phase282〜292で確認済み・再調査なし） |
| questionCollectionStatus.json | 2026-12-02 | — | current | W02（Phase282〜292で確認済み・再調査なし） |
| relatedRecordsIndex.json | 生成物 | — | not-applicable | 生成物（関連索引）。編集対象外 |
| searchIndex.json | 生成物 | — | not-applicable | 生成物（検索索引）。編集対象外 |
| searchIndexMeta.json | 生成物 | — | not-applicable | 生成物（検索索引）。編集対象外 |
| searchSynonyms.json | 設定（2026-09-02） | — | not-applicable | 設定 |
| similarMunicipalityComparison.json | 令和7年4月1日現在 | 2026-04-30 | current | 延岡市「人事行政の運営状況」が最新のまま |
| similarMunicipalityFinanceComparison.json | 令和6年度決算（総務省 主要財政指標一覧） | — | current | 令和7年度版は例年翌年3月頃の公表。今回は総務省ページを取得していない |
| siteUpdate.json | 生成物 | — | not-applicable | 生成物（最終更新日）。編集対象外 |
| themeCrossLinks.json | 設定 | — | not-applicable | 設定 |
| themeKeywordMatches.json | 生成物 | — | not-applicable | 生成物（テーマ照合）。編集対象外 |
| themes.json | テーマ定義（17件） | — | not-applicable | マスタ。日付を持たない |
| updateHistory.json | u210（2026-12-02） | — | not-applicable | 編集禁止（親が統合時に追記） |

## 3. 重点確認の詳細

| 対象 | 確認した一次資料 | 結果 |
|---|---|---|
| 副市長・教育長・行政委員 | /soshiki/1/1760.html（2026-04-01更新）、/soshiki/78/1207.html（2025-05-09更新）、/soshiki/80/3159.html（2026-04-01更新）、審議結果 29234.pdf・29912.pdf | 変更なし。第27回で同意された教育委員会委員・公平委員会委員・人権擁護委員候補（議案第50〜53号）は、citySpecialPosts の役職区分（CitySpecialPostRole）の対象外 |
| 組織・市役所案内 | /soshiki/（2026-12-02取得） | 83課のID・名称と部局の構成がデータと一致した（差は括弧の全角・半角だけ）。個別の電話番号は全件を照合していない |
| 議員報酬・市長給料 | /soshiki/16/14315.html（2026-04-30更新、令和7年4月1日現在のまま）、12月補正予算書 29932.pdf の給与費明細書 | 延岡市の新しい版はない。12月補正では特別職（長等・議員）の給与費の補正額は0。給与条例改正議案の有無は、提出議案の一覧が未公開のため確認できない |
| 他市の報酬 | 宮崎市 2144.html（令和8年度版あり）、都城市 3844.html（令和7年度公表分が最新）、宮崎県 概況（令和7年度版が最新）、日向市（所在不明） | 基準日をそろえるため、宮崎市だけを先に更新することはしない。日向市の executiveCompensation は stale-unconfirmed |
| 7市比較の財政 | data.stat.pref.miyazaki.lg.jp sihyou-43（CKAN API） | 令和7年度版で更新（上記） |
| 類似団体の財政 | 既存の出典（総務省 令和6年度） | 令和6年度が最新と判断した（総務省ページは今回取得していない） |
| 森林環境譲与税 | W04 の確認（2026-10-07更新のまま） | 変更なし |
| 選挙 | W08 の確認 | 変更なし |

## 4. TASK-217／TASK-219／第27回会議録

- 議案等審議結果 /site/gikai/1456.html：更新日は2026-11-27のまま。第28回は 29912.pdf（11月27日現在、議案第73号の原案可決のみ）。
- 会議日程 /site/gikai/6758.html：2026-11-27更新のまま。決算・予算の関係 /site/gikai/1455.html は2026-10-16、/site/gikai/43039.html は2026-03-31の更新から変わっていない。
- 会議録検索システム：`node scripts/discover-nobeoka-minutes.mjs --year=2026`（読み取り専用。--output なしで実行）の結果、会期は「第24回定例会（6日）」「第25回臨時会（1日）」「第26回定例会（6日）」の3件だけだった。**第27回は未公開**。
- 判定：TASK-217＝WAITING_EXTERNAL 維持（12/18の採決後）、TASK-219＝WAITING_EXTERNAL 維持（閉会後）、TASK-004（第27回会議録）＝WAITING_EXTERNAL 維持。

## 5. 親への依頼

1. **必須**：`src/pages/CompareMunicipalitiesPage.tsx` の L133・L148・L152・L166 で、「令和5年度決算」を「令和6年度決算」に、「令和5年1月1日」を「令和6年1月1日」に直す（municipalityComparison.json と同じコミットで）。
2. 任意：updateHistory.json に、7市比較の財政指標を令和6年度決算へ更新したことを1件追加する。
3. 任意：generate:* を実行して生成物へ反映する。

## 6. 未確認・残課題

- TASK-217（12月補正予算の議決）：1456.html は2026-11-27更新のまま（29912.pdf＝議案第73号のみ）。議案第56〜61号は12/18採決予定で未議決 → WAITING_EXTERNAL維持（データ未変更）
- TASK-219（第28回閉会後資料）：会期中（〜12/18予定）。審議結果の最終版・意見書・会議録とも未公開 → WAITING_EXTERNAL維持
- 第27回（9月定例会）会議録：会議録検索システムの2026年分は第24回・第25回・第26回のみ（discover-nobeoka-minutes.mjs --year=2026、2026-12-02）。未公開 → TASK-004 WAITING_EXTERNAL維持
- 第28回の提出議案一覧（議案第56〜61号以外の人事・条例・専決処分）：未公開。12月補正予算書（29932.pdf）の給与費明細書では特別職（長等・議員）の補正額は0で、給与・報酬改定の予算計上は確認できない。給与条例改正議案の有無は、議案一覧が出るまで未確認
- 12/18予定の固定資産評価審査委員会委員の選任：結果未公表（citySpecialPosts の役職区分外）
- 日向市の特別職給料（executiveCompensationComparison、令和6年4月1日現在）：令和7年度版の所在を確認できず
- 宮崎市「人事行政の運営等の状況の概要」令和8年度版が公表済み：延岡市の令和8年4月1日現在版（14315.html は2026-04-30更新時点で令和7年版のまま）が出た時点で、報酬比較の4市をそろえて更新するのが望ましい
- cityOrganizationSections／cityGuideEntries の電話・FAX・フロア：組織の構成と名称は一致を確認したが、83課の個別ページは再照合していない
- 陳情第7号（議員定数削減、10/5採択）の紹介議員：会議録未公開のため未確認
- 市長交際費11月分（公表期限12/15）、人口12月1日現在：未公表
