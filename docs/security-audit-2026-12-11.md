# セキュリティ監査と改善（2026-12-11）

対象：延岡市政見える化ポータル（本番 https://nobeoka-shisei-portal.pages.dev/ ・main 1ccab805 時点）。
方法：読み取り中心（ソースコード・設定・GitHub の設定 API・本番への GET/HEAD 数回）。攻撃試験・負荷試験・本番データの変更はしていない。

## 1. 依存パッケージ

### 改善前（main 1ccab805）
| 区分 | critical | high | moderate | low |
|---|---|---|---|---|
| 全体（`npm audit`） | 0 | 1 | 0 | 0 |
| 本番の依存（`npm audit --omit=dev`） | 0 | 0 | 0 | 0 |

**以前報告された High 1件の原因**：`xlsx@0.18.5`（SheetJS。開発用・直接依存）。
- GHSA-4r6h-8v6p-xvw6（CVE-2023-30533）プロトタイプ汚染：0.19.3 で修正
- GHSA-5pgg-2g8v-p4x9（CVE-2024-22363）ReDoS：0.20.2 で修正
- npm レジストリの `xlsx` は 0.18.5 で更新が止まっており、`npm audit fix` では直らない（「修正版なし」と判定されていた理由）。
  修正版は SheetJS 公式 CDN（https://cdn.sheetjs.com/ ）だけで配布されている。
- 利用箇所：`scripts/` の `XLSX.read`（人口・類似団体の公式 Excel の解析、議員・議案の取り込み）。サイト・Functions には入らない。
- 攻撃可能性：自動更新（GitHub Actions）が公式サイトから取得した Excel を解析する経路。配布元が改ざんされた場合などに、
  汚染・処理の停止が理論上あり得た（権限は読み取りのみの実行環境）。

### 改善（PR #125）
- `xlsx` を `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` に固定（lockfile に sha512）。0.20.3 が公式の最新版（2026-12-11 確認）。
- 0.20.3 は依存を持たないため、間接依存 8件（adler-32・cfb・codepage・crc-32・frac・ssf・wmf・word）が減った（147 → 139 パッケージ）。
- 互換性：延岡市の人口 xls・総務省の類似団体 xls の解析結果は旧版と完全一致。xlsx 形式（国勢調査・54シート）はセル内改行 `\r\n`→`\n` の 2セルのみ差。
- 反映後：critical 0・high 0・moderate 0・low 0（全体・本番とも）。`npm audit signatures`：署名 56件・証明書 32件を確認。

**SheetJS の新版の確認（手動）**：Dependabot は URL 指定の依存を更新しないため、四半期に1回程度
https://cdn.sheetjs.com/ と https://git.sheetjs.com/sheetjs/sheetjs/src/branch/master/CHANGELOG.md を確認し、
新版があれば `npm install --save-dev --save-exact https://cdn.sheetjs.com/xlsx-<版>/xlsx-<版>.tgz` → 公式 Excel の解析結果を新旧で比較 → PR。

## 2. Web アプリケーション

| 項目 | 結果 | 対応 |
|---|---|---|
| CSP | `default-src 'self'`、script はハッシュ 2件＋GA・Cloudflare 計測のみ、`object-src 'none'`・`base-uri`・`form-action`・`frame-ancestors` 設定済み。全 2,408 HTML のインライン script が CSP のハッシュと一致することを確認 | 残：`style-src 'unsafe-inline'`（React の style 属性のため） |
| HSTS | `max-age=31536000; includeSubDomains`（pages.dev はブラウザの HSTS プリロード対象） | なし |
| X-Content-Type-Options / X-Frame-Options / Referrer-Policy / Permissions-Policy | 設定済み | **COOP（Cross-Origin-Opener-Policy: same-origin）を追加** |
| CORS | 静的ファイルは Cloudflare Pages 既定の `Access-Control-Allow-Origin: *`（Cookie・認証なしの公開データのため実害なし） | `/api/answer` に Origin・Content-Type の検査を追加（下記） |
| XSS | `dangerouslySetInnerHTML`・`innerHTML`・`eval` の使用なし。外部リンク 142件すべて `rel` 付き。JSON-LD は `JSON.stringify` のまま `<script>` に埋め込み | **プリレンダーの JSON-LD で `<` を `\u003c` に**（多重防御。現データでは出力は変わらない） |
| SQL・コマンドインジェクション、パストラバーサル | 本番にデータベース・シェル実行・ファイルパス入力なし（静的サイト＋Functions 3件） | なし |
| オープンリダイレクト | URL パラメータでの転送なし。`_redirects` は固定の 301 のみ | なし |
| API の入力検証 | `/api/answer`：本文サイズの上限なし、他サイトのページから閲覧者のブラウザで呼び出し可能（text/plain なら事前確認なしで送信できた）、`//example.com` 形式の URL を許容、本文 `null` で例外 | **Origin 不一致・JSON 以外・64KB 超を拒否、`//`・`/\` を拒否、`null` を安全に拒否**。テスト 6件を追加 |
| エラーからの情報漏えい | **`/api/site-stats?debug=1` で、同じ Cloudflare アカウントの他の 2 サイトの siteTag と閲覧件数が誰でも見られた**。`?nocache` で誰でも毎回 Cloudflare API を呼ばせられた（アカウント全体の API 上限を消費させられる） | **環境変数 `SITE_STATS_DEBUG=1` のときだけ有効に**（本番は未設定＝無効） |
| ソースマップ | `dist/assets/*.map` 0件、本番で 404 | なし |
| 秘密情報・ローカル設定の誤公開 | `/.env`・`/.git/config`・`/package.json`・`/.claude/settings.local.json` は本番で 404。リポジトリに `.env` 等なし（`.env.example`・`.dev.vars.example` のみ） | なし |
| 外部 JavaScript | Google タグ（gtag）と Cloudflare Web Analytics のみ（CSP で限定） | なし |

## 3. 機密情報・個人情報

- GitHub：Secret scanning・Push protection 有効、未解決アラート 0。コミット前の共通検査（`E:\_documents\scripts\hooks`）あり。
- Cloudflare API トークンは Pages の環境変数のみ。応答・ログに含めない実装（`redactSecrets`）。
- 政治資金収支報告書：私人の氏名・住所等を公開データに含めない検査が既存のテスト（`test-political-fund-*`）にある。
- 非公開の調査資料は `E:\_private\nobeoka-shisei-portal\claude-research\` に分離済み（2026-12-10）。公開リポジトリの `.claude/` には、スクリプトが使う取得データのみ。
- 改善：上記の site-stats デバッグ応答（他サイトの情報）を非公開化。

## 4. GitHub・CI

- main：ルールセット 2件（PR 必須・必須チェック `checks`・`workflow-lint`、強制プッシュ・削除の禁止）。自動マージ無効。
- Actions：既定の権限は読み取り、ジョブごとに最小権限、`pull_request_target` 不使用、`persist-credentials: false`。actionlint・ShellCheck は SHA-256 照合。
- 改善：
  - **外部 Action（actions/checkout 等 6種・41か所）をコミット SHA で固定**（現在の v4 タグと同じコミット。動作は変わらない）
  - **PR ごとに `npm audit`（本番の依存は high 以上で失敗、全体は警告）と `npm audit signatures`**
  - **Dependabot の更新 PR（`.github/dependabot.yml`）**：週1回・minor/patch をまとめて1件・メジャーは対象外・Actions も同様
  - `SECURITY.md`（脆弱性の報告窓口）
- 残（リポジトリ設定。変更は管理者の判断）：
  - 「Allow GitHub Actions to create and approve pull requests」が有効（`can_approve_pull_request_reviews: true`）。bot の PR 作成に必要か確認のうえ、承認だけでも無効化を推奨
  - Private vulnerability reporting が無効（有効化すると、SECURITY.md の窓口を GitHub 上にも用意できる）
  - Dependabot security updates が無効（アラートは有効）
  - Secret scanning の「non-provider patterns」が無効

## 5. Cloudflare・本番

- 本番の応答ヘッダーは `public/_headers` のとおり配信されていることを確認。
- Pages Functions は 3件（`/api/answer`・`/api/site-stats`・`/people`）。`/people` は既知の 3 値以外を静的配信へ戻す安全な実装。
- `/api/answer` の上限は Cache API による概算（IP ごと 20回/時・1日 200回）。厳密な制限が必要になった場合は、Cloudflare の
  Rate limiting rules（無料枠あり）の追加を検討する（ダッシュボードの設定は未確認。この監査では変更していない）。

## 6. バックアップ・ロールバック

- 毎日 12:30 の全プロジェクトのバックアップ（`Backup-AllProjects.ps1`）と bundle の復元試験、F: への複製（`E:\_documents\05_バックアップ・復元手順書.md`）。
- 本番の戻し方：Cloudflare Pages のデプロイ一覧から直前の版を「Rollback」、または `git revert` の PR（`E:\_documents\04_Cloudflare運用ルール.md`）。
- 今回の作業前の控え：`E:\_backups\moves\shisei-security-2026-12-11\`（main の bundle・package.json・lockfile・未コミットの作業記録）。

## 7. 性能・既存機能（同じ測定方法：`npm run build` 内の `check:bundle-size`）

| 指標 | 基準 | PR #124 後の実績 | 今回（security/hardening） |
|---|---|---|---|
| 初期ロードの最大チャンク（gzip） | 102.7KB | 70.8KB | **70.8KB** |
| 初期ロード JS（gzip） | 141.9KB | — | 144.6KB（OK 判定） |
| 初期ロード CSS（gzip） | 9.9KB | — | 10.2KB（OK 判定） |

- 今回の変更は `src/` を変えていないため、画面のコードと初期ロード容量は main と同じ。
- build：2,405 ページ、validate:content エラー 0、内部リンク切れ 0、公開画面のリンク切れ 0、CSP のハッシュ一致。
- validate:data（errors 0）・typecheck・lint（エラー 0）・npm test すべて合格。収録データ・検索対象は一切減らしていない。
- quality-audit（GitHub Actions run 48712287772、このブランチのプレビュー）：66 テンプレート×8 画面幅（375〜1280px を含む）で読み込みエラー 0・横はみ出し 0。
  Lighthouse（モバイル・ラボ）のアクセシビリティ最小 94（前回 12-10 の 93）、Best Practices 96。SEO 69 はプレビュー環境に付く noindex によるもので前回と同じ。
  性能スコアはページにより ±15 程度ばらついたが、転送量は前回と同等で `src/` は変更していないため、ランナーの計測誤差と判断した。

## 8. 評価（市政ポータル単体・固定の基準）

全 10 プロジェクト共通の評価（`E:\_documents\13_進捗記録.md` の基準 D、91点）とは別に管理する。

| 観点 | 配点 | 改善前（main 1ccab805） | PR #125・#126 反映後の見込み |
|---|---|---|---|
| 依存パッケージの安全性 | 25 | 19（high 1・開発用、CI での監査なし、更新 PR の仕組みなし） | 24（0件・CI 監査・署名検証・Dependabot。xlsx は手動確認） |
| Web アプリケーションの安全性 | 20 | 15（デバッグ応答の公開・API の入力検証の不足・JSON-LD 未エスケープ） | 18（残：`style-src 'unsafe-inline'`、回答 API の上限が概算） |
| 機密情報・個人情報保護 | 15 | 13（他サイトの siteTag・件数の公開） | 14（残：non-provider patterns 無効） |
| GitHub・CI の安全性 | 10 | 7（Action のタグ指定、依存監査なし） | 8（残：Actions の PR 承認権限、承認数 0、PVR 無効） |
| Cloudflare・本番環境の安全性 | 10 | 7（公開のデバッグ・キャッシュ迂回） | 8（残：Rate limiting rules 未確認） |
| バックアップ・復元 | 10 | 9 | 9 |
| 性能・既存機能の維持 | 10 | 10 | 10 |
| **合計** | 100 | **80** | **91** |
