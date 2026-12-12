# セキュリティについて

延岡市政見える化ポータル（https://nobeoka-shisei-portal.pages.dev/ 、延岡市・延岡市議会の公式サイトではありません）の
脆弱性の報告と、運用上の安全対策をまとめます。

## 脆弱性の報告

- **GitHub の Issue・Pull Request・Discussions に脆弱性の詳細を書かないでください**（公開されます）。
- サイトの「お問い合わせ」（https://nobeoka-shisei-portal.pages.dev/contact ）から、「セキュリティ」と分かる件名でご連絡ください。
  再現手順・影響する URL・確認した日時を添えていただけると助かります。
- 個人情報（ご自身・第三者とも）は、必要な範囲を超えて送らないでください。
- 調査のための大量アクセス・負荷試験・データの改ざんや削除の試行は行わないでください。

## 対象

- 公開サイト（Cloudflare Pages）と Pages Functions（`/api/answer`・`/api/site-stats`・`/people`）
- このリポジトリのソースコード・GitHub Actions

延岡市・延岡市議会・宮崎県などの公式サイトの問題は、それぞれの公式窓口へご連絡ください。

## 運用上の対策（概要）

- 依存パッケージ：PR ごとに `npm audit`（本番の依存は high 以上で失敗）と `npm audit signatures`、Dependabot アラートと週1回の更新 PR
- GitHub：main はルールセットで保護（PR・必須チェック・強制プッシュと削除の禁止）。Actions の権限は既定で読み取りのみ、外部 Action はコミット SHA で固定
- 秘密情報：GitHub の Secret scanning・Push protection、コミット前の秘密情報検査。API トークンは Cloudflare の環境変数のみに置き、リポジトリには含めない
- 公開サイト：CSP（インライン script はハッシュで限定）・HSTS・X-Frame-Options 等のヘッダー（`public/_headers`）

詳細は `docs/security-audit-2026-12-11.md` を参照してください。
