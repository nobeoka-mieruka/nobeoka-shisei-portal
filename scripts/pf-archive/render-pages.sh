#!/bin/bash
# 取得したPDFのページ数を表示し、目視照合用のページ画像（PNG）を作る。
# 使い方：bash scripts/pf-archive/render-pages.sh <作業フォルダ> [Popplerのbinフォルダ]
#   画像は <作業フォルダ>/img/<reportId>/p-N.png に出力する（リポジトリの外。コミットしない）。
set -u
DIR=${1:?作業フォルダを指定してください}
BIN=${2:-}
PDFINFO=${BIN:+$BIN/}pdfinfo
PDFTOPPM=${BIN:+$BIN/}pdftoppm
for f in "$DIR"/*.pdf; do
  [ -e "$f" ] || continue
  head -c 4 "$f" | grep -q '%PDF' || { echo "PDFではないため飛ばす：$f"; continue; }
  id=$(basename "$f" .pdf)
  pages=$("$PDFINFO" "$f" 2>/dev/null | awk '/^Pages:/{print $2}')
  echo "$id pages=$pages sha256=$(sha256sum "$f" | cut -d' ' -f1)"
  mkdir -p "$DIR/img/$id"
  ls "$DIR/img/$id"/p-*.png >/dev/null 2>&1 || "$PDFTOPPM" -r 110 -png "$f" "$DIR/img/$id/p"
done
