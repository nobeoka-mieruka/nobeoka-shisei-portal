# 延岡市政見える化ポータル 更新の手引き

このサイトは、データファイル（JSON）を書き換えるだけで、議員一覧・議員詳細・ダッシュボード・検索・サイトマップなどの関連ページへ自動的に反映される仕組みになっています。中学生でも読めるように、できるだけやさしい言葉で説明します。

---

## 0. 更新作業の全体の流れ

1. データファイル（`src/data/` の中のJSONファイル）を編集する
2. `npm run release:check` を実行する
3. エラーが出ていないことを確認する
4. Gitへコミットする
5. GitHubへpushする
6. Cloudflare Pagesが自動でビルド・公開してくれる（数分待つ）

これだけです。HTMLやReactのコードを直接さわる必要は、基本的にありません。

---

## 1. 議員情報を更新する方法

### 編集するファイル

`src/data/members.json`

### 必須項目（かならず入力する）

- `id`：議員ごとの一意な文字列（例：`"m27"`）。他の議員と重複させない
- `name`：氏名（例：`"山田 太郎"`）
- `nameKana`：ふりがな
- `factionId`：所属会派のID（`src/data/factions.json` に定義されているもの）
- `gender`：`"male"` / `"female"` / `"other"` / `"undisclosed"` / `"unknown"` のいずれか
- `committees`：所属委員会の配列（分からない場合は `[]`）
- `profile`：プロフィール文（未確認の場合は `"情報確認中"` のままにする）
- `sns`：SNSの配列（なければ `[]`）
- `questions` / `votes` / `reports`：それぞれ配列（なければ `[]`）

### 任意項目

- `photoUrl`：顔写真のパス（下記「写真の置き場所」を参照）
- `termCount`：当選回数
- `age` / `ageAsOf`：年齢とその基準日
- `district`：選挙区
- `role`：議長・副議長などの役職
- `profileUrl`：公式プロフィールページのURL
- `sources`：出典・参考資料の配列

### 写真の置き場所

`public/photos/` フォルダに画像を置き、`photoUrl` に `/photos/ファイル名.jpg` のように指定します。ファイル名はローマ字などで分かりやすくしてください。

### IDの付け方

既存の最大の番号の次の番号を使います（例：`m26` まであれば `m27`）。一度使ったIDは、その議員が引退・退任した後も再利用しないでください（過去の議案賛否データなどが指すIDと矛盾するのを防ぐためです）。

### SNS URLの入力方法

```json
{ "platform": "x", "url": "https://x.com/xxxxx", "verificationStatus": "verified" }
```

- `platform`：`"x"` `"facebook"` `"instagram"` `"threads"` `"youtube"` `"line"` `"blog"` `"website"` のいずれか
- `verificationStatus`：本人公式だと確認できた場合のみ `"verified"` にする。確認できていない場合は省略するか `"unverified"` にする（**推測で `"verified"` にしないでください**）

### 確認日の入力方法

`verifiedAt`（情報源をいつ確認したか）・`updatedAt`（サイト側でいつ更新したか）は、実際に確認・更新した日だけ `"2026-07-15"` のようなISO形式で入力してください。**確認していないのに今日の日付を入れないでください。** ビルドしただけでは自動的に書き換わりません。

### Excel・CSVでまとめて議員情報を取り込む方法（上級者向け）

たくさんの議員情報を一度に入力したいときは、Excel（.xlsx）またはCSVファイルから取り込む機能が使えます。**この機能は「下書きを作る」ためのものです。既存のデータを自動的に書き換えることはありません。**

1. `templates/members-template.xlsx` をコピーして開く（Excel・Googleスプレッドシートなど）
2. 1行目（見出し行）は変更せず、2行目以降に議員情報を入力する
   - 見出し：`id` `氏名` `ふりがな` `会派ID` `性別` `所属委員会` `プロフィール` `写真パス` `当選回数` `年齢` `年齢基準日` `選挙区` `役職` `公式プロフィールURL`
   - `性別` は `male` / `female` / `other` / `undisclosed` / `unknown`、または `男性` / `女性` / `その他` / `非公開` / `不明` のいずれか
   - `所属委員会` は複数ある場合、読点（、）またはカンマ（,）で区切る
   - CSVで保存する場合は、文字化けを防ぐため必ず**UTF-8**で保存してください（Excelの「名前を付けて保存」→「CSV UTF-8（コンマ区切り）」を選ぶと安全です）
3. ターミナルで次を実行する

   ```
   npm run import:members -- 保存したファイルのパス.xlsx
   ```

4. 次のいずれかになります。
   - **エラーが表示された場合**：内容を修正して、もう一度実行してください（この場合、何も反映されていません）
   - **成功した場合**：次の場所に「下書き」が作られます
     - `generated/import-preview/members.json`：変換されたデータ（プレビュー）
     - `generated/import-preview/members-diff.txt`：既存データとの違い（新しく増えるID、含まれていないID など）
     - `backups/日時/members.json`：取込前の`src/data/members.json`のバックアップ

5. **`generated/import-preview/members.json` の中身と、`members-diff.txt` の差分を必ず人の目で確認してください。**
6. 問題がなければ、確認した内容を手作業で `src/data/members.json` へ反映してください（自動反映はしません）。SNSリンクなど、この取込機能で対応していない項目は、既存データを見ながら手動で補ってください。

議案データのExcel・CSV取込は「2. 議案を追加する方法」内の「Excel・CSVでまとめて議案情報を取り込む方法」を参照してください。一般質問・報酬データの取込は今後の課題です（詳しくは完了報告の「未完了事項」をご覧ください）。

---

## 2. 議案を追加する方法

### 議案データの入力

`src/data/billVotes.json` に、`BillVoteItem` 型（`src/types/index.ts` を参照）にしたがって1件追加します。

必須：`id`（重複不可）、`fiscalYear`、`session`、`billNumber`、`billTitle`、`summary`、`result`、`memberVotes`

### 賛否データの入力

`memberVotes` 配列に、議員ごとの賛否を入力します。

```json
{ "memberId": "m01", "memberName": "稲田 雅之", "faction": "自民党きずなの会", "vote": "approve" }
```

`vote` は `"approve"`（賛成）`"oppose"`（反対）`"abstain"`（退席）`"absent"`（欠席）`"recused"`（除斥）`"notVoting"`（採決なし）のいずれかだけを使ってください。

**議員個人の賛否が公式資料で確認できない場合は、`memberVotes` を空配列 `[]` のままにしてください。**「全会一致だから全員賛成」のように推測で埋めないでください（議長は採決に加わらない、欠席していた、などの可能性があるためです）。

### 議員IDの確認

`memberVotes[].memberId` は、必ず `members.json` に実在するIDを使ってください。`npm run validate:data` で存在しないIDを自動検出します。

### 原資料URL

`billDocumentUrl`（議案書）、`resultDocumentUrl`（議決結果）、`transcriptUrl`（会議録）などに、実在するURLだけを入力してください。存在するものだけ画面に表示されます。

### 採決日の入力

`votingDate` は `"2026-06-25"` のようなISO形式（`YYYY-MM-DD`）で入力してください。

### 未確認項目の扱い

分からない項目は省略してください（空文字 `""` ではなく、キーごと書かない）。`result` がまだ確認できない場合は `"確認中"` を使ってください。

### Excel・CSVでまとめて議案情報を取り込む方法（上級者向け）

議員データと同じ「下書きを作る」取込機能が、議案データにも使えます（TASK-021）。**この機能は「下書きを作る」ためのものです。既存のデータを自動的に書き換えることはありません。個人別賛否（`memberVotes`）はこの機能では取り込めないため、必要な場合は下書き反映後に手作業で追加してください。**

1. `templates/bills-template.xlsx` をコピーして開く
2. 1行目（見出し行）は変更せず、2行目以降に議案情報を入力する
   - 見出し：`id` `会計年度` `会期` `会期ID` `議案番号` `件名` `概要` `提出日` `議決日` `付託委員会` `提出者` `提出者区分` `議決結果` `採決方法` `分類` `トピック` `議案書URL` `審議結果PDF URL` `会議録URL` `最終確認日`
   - `提出者区分` は `mayor`（市長提出）/ `member`（議員提出）/ `committee`（委員会提出）/ `other` のいずれか
   - `議決結果` は `src/types/index.ts` の `BillVoteResult` に定義された値のいずれか（例：`原案可決` `否決` `認定` `同意` `採択` `確認中` など）
   - `議決結果` が `確認中` 以外の場合、`議案書URL` `審議結果PDF URL` `会議録URL` のいずれか1つ以上の入力が必須です（根拠資料のない確定結果は登録できません）
   - `提出日` `議決日` `最終確認日` は `YYYY-MM-DD` 形式
   - `トピック` は複数ある場合、読点（、）またはカンマ（,）で区切る
3. ターミナルで次を実行する

   ```
   npm run import:bills -- 保存したファイルのパス.xlsx
   ```

4. 次のいずれかになります。
   - **エラーが表示された場合**：内容を修正して、もう一度実行してください（この場合、何も反映されていません）
   - **成功した場合**：次の場所に「下書き」が作られます
     - `generated/import-preview/bills.json`：変換されたデータ（プレビュー）
     - `generated/import-preview/bills-diff.txt`：既存データとの違い（新しく増えるID、含まれていないID など）
     - `backups/日時/billVotes.json`：取込前の`src/data/billVotes.json`のバックアップ
5. **`generated/import-preview/bills.json` の中身と、`bills-diff.txt` の差分を必ず人の目で確認してください。**
6. 問題がなければ、確認した内容を手作業で `src/data/billVotes.json` へ反映してください（自動反映はしません）。取り込んだデータには`extractionSource: "manual"`が自動で設定され、手入力データであることが区別されます。

---

## 3. 一般質問を追加する方法

### 編集するファイル

`src/data/generalQuestions.json`

### 入力する主な項目

- `memberId` / `memberName`：質問した議員
- `questionDate`：質問日（`YYYY-MM-DD`）
- `sessionName` / `sessionType`：定例会・臨時会の名称と区分
- `questionType`：`"一般質問"` または `"代表質問"`
- `title`：質問タイトル
- `summary`：200字程度の要約（全文転載はしない）
- `topics`：テーマのタグ（自由に追加可能。既存の傾向に合わせると検索しやすくなります）
- `questionItems`：質問項目の一覧（見出しのみ、全文は書かない）

### 会議録

`transcriptUrl` に会議録のURLを入力します。会議録がまだ公開されていない場合は空欄のままにし、`notes` にその旨を書いておくと親切です。

### 答弁概要

`answerSummary` / `answerSpeaker` / `answerDepartment` は、会議録で答弁内容を確認できた場合だけ入力してください（現状は未実装の任意項目です）。

---

## 4. 市長公約を更新する方法

### 編集するファイル

`src/data/mayorPromises.json`

### 状態の選択

`statusLabel` は次のいずれかだけを使ってください。

`"進行中"` `"検討中"` `"実施済み"` `"確認中"`

### 根拠資料・確認日

`evidenceItems` に根拠資料への参照を追加し、`lastVerified` に実際に確認した日を入力してください。

### 独自判断をしない注意

**「達成した」「達成していない」を運営者の判断だけで決めないでください。** 公式資料や本人の公式発信で確認できた事実だけを `progressSummary`（箇条書き）に記載し、状態は上記4区分のいずれかに分類してください。根拠が確認できない場合は `"確認中"` にしてください。

---

## 5. 定例会・議会資料PDFを追加する方法

### 編集するファイル

`src/data/councilSessions.json`（PDFの実ファイルは `public/council-documents/` 配下）

### 手順の概要

1. `public/council-documents/<年度>/<定例会ID>/<資料分類>/` にPDFを置く（または公式サイトへの外部リンクのみにする）
2. `src/data/templates/councilSessionTemplate.ts` をコピーして `councilSessions.json` に追加する
3. `npm run validate:data` で確認する

詳しい手順（フォルダ名・ファイル名のルール、資料分類の意味、`storageType`の使い分け、議案データとの連携方法など）は、`docs/council-document-registration.md` にまとめています。**この機能を触るときは必ずそちらも参照してください。**

### 自動更新（審議結果PDF）

「議案等審議結果」ページについては、GitHub Actions（`.github/workflows/update-council-documents.yml`）が毎日自動確認し、新しいPDFがあれば自動でコミット・pushします。手動で今すぐ確認したい場合は `npm run fetch:council-documents -- --dry-run` を実行してください。詳しくは `docs/council-document-registration.md` の「自動更新の仕組み」を参照してください。

### 未確認項目の扱い

会期の開始日・終了日など、公式資料で確認できていない項目は省略してください（他のデータベースと同じく、空文字や推測値を入れないでください）。

---

## 5-2. 注記欄（`notes` など）の書き方と、内部の番号の扱い

データには、出典や調査の経緯を書く自由記述の欄があります。役割は次のとおりです。

| 欄 | 役割 | 画面に出るか |
| --- | --- | --- |
| `sourceRefs` / `sourceRef` | 出典そのもの（資料名・URL・公表日・確認状況）を項目に分けて記録する | 出る（出典一覧として） |
| `notes` / `note` / `sourceNote` / `termNote` / `definitionNote` | その項目の補足説明・調査の経緯 | 出る（本文として） |
| `verificationNote` | 「いつ・どの資料で・どう確認したか」の作業記録 | 一部のページで出る |
| `generatedFrom` | どのデータから作った値かの記録 | 出ない（内部の監査用） |

出典として使える資料名・URLがあるときは、注記欄に書かずに `sourceRefs` へ入れてください
（後から出典の一覧として表示・検証できるため）。

注記欄に、当サイト内部の番号（`civic-047`・`csp-35`・`fm32` など）やファイル名を書いても構いません。
**出典をたどるために必要なので、後から消さないでください。** 画面に出すときは
「整理番号civic-047」「市政年表データ」のように、市民が読める日本語へ自動で言い換えています
（`src/lib/citizenTermLabels.ts`）。

新しい種類の番号や項目名を注記へ書いた場合は、`npm run build` の最後に実行される
`scripts/test-text-quality.mjs` が「意味の分からない英数字が画面に出ている」ことを検出します。
その場合は、データを消すのではなく `src/lib/citizenTermLabels.ts` へ日本語の言い換えを追加してください。

---

## 6. 公開する方法

1. 上記の手順でデータファイル（JSON）を編集する
2. 検索・AI回答用の派生データを作り直す（検索インデックス → 収録状況 → 根拠の指紋 の順に自動で実行されます。作り直したファイルも一緒にコミットします。CI の「Derived search data is fresh」は、これを忘れると失敗します）

   ```
   npm run data:derive
   ```

3. ターミナルで次を実行する

   ```
   npm run release:check
   ```

4. エラー（`[FAIL]`）が出ていないことを確認する。警告（`[WARN]`）は出ても公開はできますが、できれば直してください
5. 変更をコミットする

   ```
   git add -A
   git commit -m "議員データを更新"
   ```

6. GitHubへpushする

   ```
   git push origin main
   ```

7. Cloudflare Pagesのダッシュボードで、自動ビルドが成功したことを確認する（数分かかります）

---

## こまったときは

- `npm run validate:data` を実行すると、ID重複や存在しない参照などのエラーを個別に確認できます
- `npm run typecheck` を実行すると、型のミスが分かります
- エラーメッセージにはファイル名と内容が表示されるので、そのファイルの該当箇所を確認してください
- 分からない場合は、無理に公開せず、分かる人に確認してから進めてください
