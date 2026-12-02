# Phase293（TASK-218）政治資金収支報告書（令和7年分）の照合・登録

作業日：2026-12-02　担当：Phase293 worker

## 1. 結論

- 宮崎県選挙管理委員会は 2026-11-30（令和8年11月30日）に「令和7年分政治団体収支報告書の定期公表」を行った。
  - 公表ページ：https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public/teiki/2025/index.html
- 既存の21団体（pf-org-001〜021）は、全団体の令和7年分が公表されていた。
  - 原本PDF（すべて画像スキャン）を目視で照合した。
  - `politicalFundReports.json` に令和7年分21件（`pfr-pf-org-0XX-r7`）を新規登録した。
- pf-org-001（みうら久知後援会＝三浦市長の後援会）は、県の「資金管理団体」一覧に掲載されていた。
  - URLの `sonota` は、県の公表区分「その他の政治団体」のフォルダである。資金管理団体の一覧（03…shikinkanridantai.html）もこの区分の下位ページにある。
  - 報告書本体（PDF1ページ）の記載内容：
    - 政治団体の区分：「その他の政治団体」
    - 資金管理団体の指定：「有」（公職の種類：延岡市長・現職、届出者：三浦久知）
  - 既存の運用（pf-org-003・015・016も同じ一覧に掲載され「資金管理団体」）に合わせ、`organizationType` を「確認中」から「資金管理団体」に確定した。
  - あわせて、代表者・会計責任者・提出先も確定した（`verificationStatus`：pending から confirmed）。
- blockedTaskWatch の TASK-016B は、`status` を review_required から blocked に戻した。
  - `lastAcknowledgedHash` は現在の正規化ハッシュ（7cb3b47e…）で承認した。
  - `lastTransitionAt` は null にした。
  - 再開条件は成立・処理済み。TASK-011の前例どおり、エントリを削除してよい状態である（親判断）。
- **令和6年分の既存データに、原本と食い違う誤りを3団体で発見した。** 指示どおり上書きしていない。親への依頼 R1 を参照。

## 2. 確認した資料

| 資料 | URL |
|---|---|
| 公表トップ（更新日2026-11-30） | https://www.pref.miyazaki.lg.jp/senkyo/kense/senkyo/seijishikin/public.html |
| 令和7年分定期公表 index | …/seijishikin/public/teiki/2025/index.html |
| 資金管理団体一覧 | …/teiki/2025/sonota/03sonotanoseijidantai_shikinkanridantai.html |
| その他の政治団体 50音別（あ・か・さ・た・な・は・ま・や～わ）・国会議員関係 | …/teiki/2025/sonota/04sonotanoseijidantai_*.html ほか |
| 解散団体（令和7年分再掲） | …/public/kaisan/2025/kaisandantai/index.html（対象団体なし） |
| 令和7年分 個別PDF 21件 | …/teiki/2025/sonota/documents/{435,024,070,071,073,074,077,083,106,119,181,211,305,307,362,367,389,414,424,512,555}.pdf |
| 令和6年分 照合用PDF | 2024/…/documents/176.pdf・551.pdf・075.pdf、documents/104008/104008_20260109102356-1.pdf、documents/104010/104010_20260109102106-1.pdf |

一覧の掲載区分（令和7年分）：
- 資金管理団体一覧に掲載：pf-org-001・003・015・016
- その他の政治団体の50音別一覧に掲載：残り17団体

いずれも既存の `organizationType` と整合している。

## 3. 読み取り方法

- PDFはテキスト層がない（pdfjs抽出で0文字）。そのためReadツールとpdftoppmでページを画像化し、目視で読み取った。
  - pf-org-001は全12ページを本worker自身が読んだ。
  - 他の20団体は4つの読み取り専用サブエージェントで全ページを転記した。そのうえで、本workerが以下を確認した。
    - 前年繰越＋本年収入－支出＝翌年繰越の算術検算
    - 令和6年分の翌年繰越との照合
    - 疑義のあるページ（181 p2、362 p2、414 p1、071 p1、077 p1、074 p4）を本worker自身が再確認した
- 収録しなかったもの：
  - 個人寄附者の氏名・住所（市長・議員本人を除く）
  - 事務所の番地
  - 電話番号

## 4. 新規登録（politicalFundReports.json、令和7年分、publishedDate=2026-11-30、verifiedAt=2026-12-02）

| ID | 団体 | 前年繰越 | 本年収入 | 支出 | 翌年繰越 |
|---|---|---:|---:|---:|---:|
| pfr-pf-org-001-r7 | みうら久知後援会 | 0 | 2,780,000 | 2,741,382 | 38,618 |
| pfr-pf-org-002-r7 | いなだまさゆき後援会 | 0 | 0 | 0 | 0 |
| pfr-pf-org-003-r7 | 小野正二後援会 | 9,553 | 8 | 0 | 9,561 |
| pfr-pf-org-004-r7 | 小野挙後援会 | 0 | 0 | 0 | 0 |
| pfr-pf-org-005-r7 | 甲斐行雄後援会 | 684,965 | 60,000 | 0 | 744,965 |
| pfr-pf-org-006-r7 | 甲斐忠篤後援会 | 0 | 228,250 | 228,250 | 0 |
| pfr-pf-org-007-r7 | 甲斐正幸後援会 | 1,550 | 0 | 0 | 1,550 |
| pfr-pf-org-008-r7 | 梶本英一後援会 | 0 | 0 | 0 | 0 |
| pfr-pf-org-009-r7 | 河野治満後援会 | 0 | 0 | 0 | 0 |
| pfr-pf-org-010-r7 | 北林幹雄後援会 | 0 | 0 | 0 | 0 |
| pfr-pf-org-011-r7 | こみかど綾後援会 | 460,000 | 60,000 | 0 | 520,000 |
| pfr-pf-org-012-r7 | しばひろのぶ後援会 | 0 | 0 | 0 | 0 |
| pfr-pf-org-013-r7 | 中城あかね後援会 | 0 | 0 | 0 | 0 |
| pfr-pf-org-014-r7 | 長友幸子後援会 | 87,567 | 194,496 | 194,392 | 87,671 |
| pfr-pf-org-015-r7 | はやせけんいち後援会 | 3,368,644 | 60,000 | 493,735 | 2,934,909 |
| pfr-pf-org-016-r7 | 比江島久美子後援会 | 2,442 | 0 | 2,442 | 0 |
| pfr-pf-org-017-r7 | 平田信広後援会 | 84,220 | 0 | 0 | 84,220 |
| pfr-pf-org-018-r7 | まえだりょう後援会 | 60,000 | 60,000 | 0 | 120,000 |
| pfr-pf-org-019-r7 | 松田みつお後援会 | 9,613 | 0 | 0 | 9,613 |
| pfr-pf-org-020-r7 | みやた博徳後援会 | 242,030 | 0 | 63,800 | 178,230 |
| pfr-pf-org-021-r7 | 吉本やすし後援会 | 62,253 | 420,081 | 463,650 | 18,684 |

- 21件すべてで算術的整合を確認した（登録スクリプト内でも検算した）。
- 内訳とページ番号は、各レコードの `notes` に記載した。
- 収入・支出の内訳の扱いは、既存の令和6年分の慣例に合わせた。
  - 0円の団体は内訳をnullにした。
  - 事業収入・借入金・交付金は、様式ページがないためnullにした。
- pf-org-006の支出内訳では、`electionExpenses`・`publicationExpenses` をnull（確認中）にした。
  - 理由：支出の総括表（PDF4ページ）で、220,550円が訂正印つきで「選挙関係費」行に食い込んで記入されている。
  - 明細（PDF6ページ）では機関紙発行事業費となっている。
  - 合計は確定している。

## 5. 既存レコードの変更（politicalFundOrganizations.json）

- pf-org-001 の変更内容：
  - organizationType：確認中 から 資金管理団体
  - representativeName：null から 三浦 久知
  - treasurerName：null から 佐藤 翔平
  - verificationStatus：pending から confirmed
  - disclosureAuthority：確認中 から 宮崎県選挙管理委員会
  - officialListUrl：hisatomo-m.jp/donation/ から 2025/…/435.pdf
  - verifiedAt：2026-10-01 から 2026-12-02
  - notes：追記（所在地は延岡市古城町4丁目まで）
- pf-org-018：代表者・会計責任者が変わっていた。
  - representativeName：前田 遼 から 牧野 修一
  - treasurerName：藤原 弘嗣 から 前田 篤志
  - 根拠：令和7年分PDF1ページ（活字）。旧値はnotesに記録した。
- pf-org-002〜021（018を含む20団体）：
  - notesに、令和7年分でも同じ団体名・同じ区分で掲載されていることの確認とPDF URLを追記した。
  - verifiedAtを2026-12-02にした。
  - `officialListUrl` は、令和6年分レコードの出典との対応を保つため変更していない。
- 個別の注記：
  - 004：県の一覧のリンク名は「小野拳後援会」と誤記されているが、PDF本体は「小野挙後援会」であることを注記した。
  - 010：会計責任者欄が北林尚子から別の氏名に変わっている。手書きで判読不確実なため未更新。
  - 017：会計責任者の名が手書きで判読不確実なため、据え置いた。

## 6. blockedTaskWatch.json（TASK-016Bのみ）

| 項目 | 変更前 | 変更後 |
|---|---|---|
| status | review_required | blocked |
| lastAcknowledgedHash | 00e2dec7… | 7cb3b47e68291c4fb79540522279b91e6c2803566b615cb5c9aef9cf0f5f0f86 |
| lastAcknowledgedAt | 2026-08-10T07:40:00+09:00 | 2026-12-02T13:00:00+09:00 |
| lastTransitionAt | 2026-10-23T21:53:28.667Z | null |
| lastCheckedAt | 2026-10-23T21:53:28.667Z | 2026-12-02T13:00:00+09:00 |
| notes | — | 処理経緯を追記 |

- 新しいハッシュは、`scripts/lib/city-site-fetch.mjs` の `fetchCitySiteBuffer` と `sha256OfBufferForDiff` で public.html を2回取得して算出した。2回とも一致した。
- validate-dataの仕様上、statusは blocked/review_required のみ許可される。
- 運用ルールの根拠：`check-blocked-resume.mjs` の冒頭コメントでは、人が内容を確認・処理した後にlastAcknowledgedHashを更新すると定めている。validate-dataは、blockedに戻す際にlastTransitionAtをnullにすることを求めている。

## 7. 検証

- `npm run validate:data`：errors=0（warnings=21。いずれも既存のcouncilSessions・archive系で、政治資金関係は0）
- `npm run validate:political-funds`：errors=0 warnings=0。収支・繰越の整合を確認できた団体・年分は38件（残る3件は、令和6年分に繰越がnullの005・007・016）
- `npm run typecheck`：エラーなし
- 表示側（`src/lib/politicalFunds.ts`）は、年分を新しい順に並べて複数年度に対応済みで、nullは「確認中」と表示される。**src/pages・src/componentsは変更していない。**

## 8. 親への反映依頼

- **R1（高）令和6年分の既存データの誤り（原本と相違。上書きしていない）**
  - pfr-pf-org-011-r6（こみかど綾後援会）
    - 原本（2024/…/176.pdf p2）：前年繰越400,000円、収入総額460,000円、翌年繰越460,000円
    - 登録値：前年繰越40,000、翌年繰越100,000
    - 令和7年分の前年繰越460,000円とも原本が一致する。
  - pfr-pf-org-021-r6（吉本やすし後援会）
    - 原本（551.pdf p2）：前年繰越2,253円、本年収入60,000円、翌年繰越62,253円
    - 登録値：22,530／600,000／622,530（桁ずれ）
    - 内訳の政治団体寄附も60,000円（登録値は600,000）。
    - notesの「各150,000円（計600,000円）」も、15,000円・計60,000円の誤りとみられる（その7ページの再確認が必要）。
  - pfr-pf-org-005-r6（甲斐行雄後援会）
    - 原本（104010_…-1.pdf p2・p3）：本年収入60,000円、政治団体寄附60,000円（その7は合計60,000円、各行15,000円が訂正印つき）
    - 登録値：600,000
    - 前年繰越624,965円・翌年繰越684,965円も原本p2で読める。現在はnullで、令和7年分の前年繰越684,965円と一致する。
    - notesの「各150,000円（計600,000円）」も誤りとみられる。
  - 修正するかどうかと、その手順（更新履歴への訂正記載を含む）は親またはユーザーの判断に委ねる。訂正する場合は、上記の原本ページを再確認のうえ反映すること。
- **R2（中）原本どうしの相違**
  - はやせけんいち後援会：令和6年分原本の翌年繰越368,644円に対し、令和7年分原本（活字、362.pdf p2）の前年繰越は3,368,644円。
  - 令和7年分は原本どおり登録し、notesに相違を明記した。本サイトでどちらが正しいかは判断しない。
- **R3** TASKS.md：
  - TASK-218をDONEにする。
  - TASK-016Bを更新する（pf-org-001は解消済み）。
  - 残るpf-org-016の令和6年分繰越額は、令和7年分の前年繰越2,442円が参考になる。ただし令和6年分原本の判読は未了で、推定での補完はしない。
  - PROJECT_PLAN.mdを更新する。
- **R4** `blockedTaskClassification.json` の TASK-016B を更新する（WAITING_EXTERNAL から解消）。
  - 同ファイルのnotesには「pf-org-016は既に解消済み（confirmed）」とあるが、pfr-pf-org-016-r6 は reportStatus=確認中のまま。記述の整合を確認すること。
  - `archiveCrawlerTargets.json` の election-fund-report のnotesと、blockedTaskWatchのTASK-016Bエントリの扱い（削除、または令和8年分監視への付け替え）も判断が必要。
- **R5** `updateHistory.json` に追記する。
  - 内容：令和7年分21団体の収支報告書を登録、市長後援会の区分確定。
  - あわせて generate系（searchIndex・siteUpdate・dataQualitySummary・sitemap等）を再生成する。
- **R6（収録基準の判断）** 既存マスター外で、延岡市議・元市議と同名の団体が令和6年分・令和7年分の両方の一覧に掲載されている。
  - いのはなさとし後援会：現職 m02 猪之鼻哲と同名。令和7年分は025.pdf、令和6年分は024.pdf。
  - うちだりさ後援会：元議員 fm47 と同名。令和7年分は046.pdf、令和6年分は044.pdf。
  - TASK-016Aの基準では、本人との対応関係をユーザーが個別に確認してから登録している。そのため今回は追加していない。
  - 「中城よしかつ後援会」（306.pdf）は、members・formerMembersに該当者がいないため対象外とした。

## 9. 未解決

- pf-org-006 令和7年分：支出のうち220,550円の項目区分（選挙関係費か、機関紙誌の発行事業費か）。総括表の訂正記入のため確定できない。
- pf-org-010・017：令和7年分の会計責任者名は、手書きで判読不確実なため未更新。
- pf-org-007：代表者名は令和7年分では「小田兼裕」または「小ノ田兼裕」と読め、判読が揺れるため既存値を維持した。
- pf-org-005・007・016：令和6年分の繰越額nullは据え置いた（令和7年分から逆算して補完していない）。
- archiveCrawlerState.json の election-fund-report は lastContentHash=00e2…（2026-08-10）のままである。2026-10-23の検知時のハッシュ（1314e14e…）はコミットされていない可能性がある。本workerは編集していない。
