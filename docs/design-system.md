# デザインシステム（延岡市政見える化ポータル）

作成：2026-12-10（W1 UI・UX全面改善／Phase B）。実装は `src/index.css` の `@theme`（Tailwind CSS v4 のデザイントークン）。React・TypeScript・Vite・Tailwind CSS の構成は変えない。

## 1. 原則
- 非公式サイトであることを常に明示する（ヘッダーの「非公式」、トップの表示、フッター）。
- 特定の政党・候補者を想起させる色を使わない。落ち着いた青と灰色を基本にする。
- 情報の意味を色だけで伝えない（文字・記号・アイコンを併用する）。
- 本文は16px以上、主要な操作領域は44×44px以上を目標にする。
- 新しい大きなライブラリ・大容量画像・大規模アニメーションを追加しない。

## 2. 色（ライトテーマ）
| 役割 | トークン | 値 | 用途 |
|---|---|---|---|
| メイン | `on-primary-container` | #15354B | 強調面の見出し・文字 |
| リンク・操作 | `primary` | #245D82 | リンク、ボタン、フォーカス枠 |
| 操作面の文字 | `on-primary` | #FFFFFF | ボタンの文字 |
| 強調の背景 | `primary-container` | #D8E7F1 | ヒーロー、選択中 |
| 背景 | `background` | #EDF4F8 | ページの背景 |
| カード | `surface`・`surface-container-lowest` | #FFFFFF | カード・入力欄 |
| 本文 | `on-surface` | #334155 | 本文 |
| 補足 | `on-surface-variant` | #475569 | 補足説明 |
| 枠線 | `outline`・`outline-variant` | #64748B・#CBD5E1 | 入力欄の枠・区切り線 |
| 面の段階 | `surface-container-low`〜`highest` | #F5F9FC〜#D9E4EC | 区画の背景 |

コントラスト比（WCAG 2.2 AA の基準 4.5:1 以上）：

| 組み合わせ | 比 |
|---|---:|
| 本文／背景 | 9.3:1 |
| 本文／カード | 10.4:1 |
| リンク／カード | 7.1:1 |
| リンク／背景 | 6.4:1 |
| ボタン文字 | 7.1:1 |
| 補足／背景 | 6.8:1 |

ダークテーマ（端末の設定に従う）は従来の値のまま。今後、同じ基準で見直す。

## 3. 文字
| クラス | 大きさ | 行間 | 用途 |
|---|---|---|---|
| `text-xs` | 14px | 1.6 | 補足・注記・バッジ（本文には使わない） |
| `text-sm` | 16px | 1.75 | 本文（既存のページで本文に多く使われているため16pxにした） |
| `text-base` | 17px | 1.8 | 読み物の本文・入力欄 |
| `text-lg` 以上 | Tailwind の既定 | ― | 見出し |

- 大きさは rem で指定し、ブラウザの拡大や文字サイズの設定にそのまま従う。独自の文字サイズ変更ボタンは設けない（ブラウザの機能と重複し、200%拡大との相性も悪いため）。
- 書体は端末の日本語ゴシック体（Noto Sans JP、ヒラギノ角ゴ、system-ui）。Webフォントは読み込まない（Phase301）。

## 4. 形・余白・影
- 角丸：`radius-sm` 8px（入力欄）、`radius-lg` 16px（カード）、`rounded-full`（ボタン・チップ）。
- 影：`shadow-e1`（カード）、`shadow-e2`（検索欄など浮かせる要素）。
- 余白：ページの左右 16px（`px-4`）、768px以上は 24px（`sm:px-6`）。カードの内側 12〜16px。

## 5. 共通部品（既存の部品を使う。新しく作らない）
| 部品 | 実装 |
|---|---|
| パンくず | `components/Breadcrumbs` |
| 区画 | `components/SectionCard` |
| 件数表示 | `components/StatCard` |
| 0件の案内 | `components/EmptyState` |
| 用語の説明 | `components/GlossaryNote` |
| 訂正の依頼 | `components/CorrectionRequestButton` |
| 最終更新 | `components/LastUpdated` |
| 絞り込み | `components/FilterSelect` |
| CSV | `components/CsvDownloadButton` |

- **ボタン：** `min-h-11`（44px）と `rounded-full`。主ボタンは `bg-primary text-on-primary`。
- **リンク：** `text-primary underline`（下線で色以外の手がかりを付ける）。
- **フォーカス：** `focus-visible:outline-2 outline-primary outline-offset-2`。

## 6. 検証
- `scripts/audit-ui-templates.mjs`：テンプレートごとに8画面幅（320〜1920px）で、横スクロール・44px未満の操作要素・16px未満の文字の割合・axe-core を測る。
  - GitHub Actions の `quality-audit.yml` でも実行できる。
- 変更の前後を同じ条件で比べる（`reports/ui-audit/templates-before.json` と `templates-after*.json`）。
- エミュレーションの結果であり、実機での検査ではない。自動検査で違反0件でも WCAG に適合したとは言わない。
