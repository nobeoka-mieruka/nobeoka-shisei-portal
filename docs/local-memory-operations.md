# ローカル環境のメモリ運用（Phase56〜59、2026-12-08）

長時間の自動運用中に2回、メモリ不足で検証処理が止まった（2026-12-08 午前）。再起動後に計測した結果と、再発防止の手順をまとめる。

## 1. 計測結果（2026-12-08 13:00〜13:03 JST、`npm run build` 1回）

環境：搭載16GB、開始前の利用可能 7.8GB、コミット済み 12.1GB／上限 30.4GB。ほかの重い処理なし。結果：終了コード0、175秒。

| 工程 | 時間 | 利用可能の最小(MB) | コミット済みの最大(MB) | Node.js 1プロセスの最大(MB) |
|---|---|---|---|---|
| データ生成・検証・サイトマップ | 13:00:20〜13:00:43 | 7,113 | 13,481 | 129 |
| TypeScript（tsc -b） | 13:00:44〜13:01:07 | 6,654 | 13,885 | 889 |
| Vite build（クライアント） | 13:01:09〜13:01:18 | 5,837 | 15,377 | **2,220** |
| prerender 内の SSR ビルド（vite build --ssr） | 13:01:19〜13:01:25 | **5,727** | **15,553** | 2,136 |
| prerender：2,362ページの静的HTML生成 | 13:01:26〜13:02:21 | 6,953 | 13,869 | 606（83→606で単調増加） |
| SEO検証（2,363ページ） | 13:02:23〜13:03:00 | 6,930 | 13,842 | 217 |
| 内容検証・バンドル・内部リンク・和暦・文章品質 | 13:03:01〜13:03:13 | 7,081 | 13,666 | 242 |

- ピークは Vite のビルド2回（各 約2.1〜2.2GB）。ビルド全体の上乗せはコミット済みで 約2.6GB。
- 「prerender で止まった」ように見えた時点は、prerender の中で動く SSR ビルドのピークにあたる。
- ページ生成部分は 606MB まで、ページ数に比例して増える（約0.22MB／ページ）。

## 2. メモリ不足の直接原因

ビルド単体は16GBの環境で十分に収まる。再起動前は、開始時点の空きが約4.5GBで、コミット済みが今より約8.9GB多かった。そこへビルドのピーク（＋2.6GB）が重なったことが直接の原因と考えられる。

積み上がりの一因として、**監査スクリプトが起動した vite preview が終了後も残る不具合**を確認した。`spawn("npx", …, { shell: true })` に `server.kill()` を送っても、Windows では cmd.exe しか止まらず、npx と vite 本体（計 約160MB）が残っていた。audit:hydration を1回実行するごとに1組残る。対象：audit-hydration、audit-prefecture-attribution-rendering、audit-screenreader-semantics、audit-tap-targets（audit-responsive は taskkill /T で対応済みだった）。

## 3. 対策（Phase56・57）

- `scripts/lib/managed-process.mjs`：vite を `node <vite>/bin/vite.js` として直接起動し（shell・npx を挟まない）、起動したPIDを根とするプロセスツリーだけを止める（Windows：`taskkill /PID <pid> /T /F`、Linux：プロセスグループへ SIGTERM）。正常終了・例外・未処理の Promise 拒否・SIGINT／SIGTERM／SIGHUP・時間切れのすべてで止める。名前やポートでほかのプロセスを探して止めることはしない。停止後にポートが解放されたかも確認する。
- 上の5つの監査スクリプトをこの部品に置き換えた。前回の vite preview がポートを使っている場合は、黙って古いサーバーに接続せず、エラーで止める。
- `scripts/test-managed-process.mjs`（`npm test` に含む）：子と孫のプロセスが、明示停止・正常終了・例外・Promise の拒否・時間切れの各場合で残らないことを確認する（CI は Linux、ローカルは Windows で実行）。
- `scripts/ops/measure-memory.ps1`：重い処理を1つ実行し、開始前の利用可能メモリ、実行中の最低値、工程別のピーク、コミット済み、Node.js の数、終了後に残ったプロセス、ポートの解放状況を記録する。利用可能メモリが基準未満なら実行しない。監視ジョブは try/finally で必ず止める。プロセスを止めることはしない（記録だけ）。

```powershell
pwsh -NoProfile -File scripts/ops/measure-memory.ps1 -Command "npm run build" -OutDir .claude/memlog
```

## 4. 運用ルール（Phase59。CLAUDE.md にも要点を記載）

1. 重い処理（build、test、audit:*、Playwright）を始める前に、利用可能メモリ 6GB 以上・Node.js 0・Playwright 0 を確認する。満たさなければ始めない。
2. ビルド・テスト・監査は同時に実行しない。1つずつ。
3. 監査の後は、vite preview（ポート 4173／4187／4193／4194 等）と Playwright の Chromium が残っていないことを確認する。残っていたら、自分が起動したもの（コマンドラインと起動時刻で確認）だけを止める。
4. 監視スクリプトを使った場合は、監視プロセスが終わっていることを確認する。
5. メモリ不足で処理が止められた場合は、自動で再試行しない。状況を記録し、原因を確認してから再開する。
6. 作業の終わりに、残っているプロセスとポートを確認する（Node.js、Chromium、preview のポート）。
7. メモリ保護機能・Node.js のヒープ上限・仮想メモリの設定は変更しない。
8. 長時間の運用では、数時間ごとに Claude Code を再起動してメモリを解放する。

## 5. ビルドの軽量化（Phase58 調査。構造変更は管理者の確認待ち）

| 項目 | 現状（実測・確認結果） | 改善案 | 規模 |
|---|---|---|---|
| 大きなJSONの直接 import | `councilSpeechSummaries.json`（7.3MB）を12ファイル、`billVotes.json`（3.2MB）を16ファイルが直接 import。クライアント出力に 5.2MB・2.9MB のチャンクとして入り、SSR ビルドにも入る | 既存の `buildTimeModulePlugin`（ビルド時に計算して結果だけ埋め込む。/questions/・議員詳細・トップで使用中）を、ほかのページにも広げる。ビルドのメモリと、スマホでの読み込み量の両方が減る見込み | 大（管理者確認待ち） |
| 検索インデックス | `src/data/searchIndex.json` 4.3MB。`public/search-index/*.json` は合計 約3.4MB で実行時に読み込む方式 | 現在の方式で問題なし。会議録全文（Phase71〜80）は年度別に分割し、単一の大きなJSONにしない | — |
| 広報OCR索引 | `kohoOcrSearchIndex.json` 0.97MB を `kohoSearch.ts` が import（出力 806KB） | public/ に移して実行時に読み込む | 中 |
| SSR ビルドの構成 | prerender.mjs が `npx vite build --ssr` を execSync で実行（npx のプロセスが1つ余分に動く） | `node <vite>/bin/vite.js build --ssr` を直接実行する（数十MB の節約） | 小 |
| prerender のページ生成 | 2,362ページで 83→606MB と単調増加 | モジュール内のキャッシュ（Map 等）が残り続けていないか調べる。現状は問題にならない | 小（調査） |
| データ生成 | 生成スクリプトは各 129MB 以下 | 対応不要 | — |
