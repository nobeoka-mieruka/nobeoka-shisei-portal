#!/bin/bash
# インターネットアーカイブ保存版の政治資金収支報告書PDFを、1件ずつ間隔を空けて取得する。
#
# 使い方：bash scripts/pf-archive/fetch-archive-pdfs.sh <作業フォルダ>
#   作業フォルダには build-queue.mjs が出力した queue.txt（「reportId URL」の行）を置く。
#   PDFは <作業フォルダ>/<reportId>.pdf に保存する（リポジトリの外に置くこと。コミットしない）。
#
# 取得の規則：
#   - 要求は常に1件ずつ。成功・失敗にかかわらず、次の要求まで60秒以上空ける。
#   - HTTP 429 を受けたら、次の要求まで10分以上空ける。
#   - 429 が2回続いたら、その時点で取得を停止する（再開は人が判断する）。
#   - 1件あたり最大3回まで。失敗した件は最後に1回だけ再試行する。
#   - 既に有効なPDF（先頭が %PDF で1KB超）がある件は取得しない。手作業で保存されたPDFは上書きせず、
#     source=manual として sha256 とともに記録する。
#   - ダウンロードは .part に保存し、%PDF で始まり1KB超であることを確かめてから .pdf に改名する。
#   - 全ての要求を fetch-log.tsv に記録する（reportId、URL、UTC時刻、HTTPステータス、試行回数、バイト数）。
set -u
DIR=${1:?作業フォルダを指定してください}
LOG=$DIR/fetch-log.tsv
QUEUE=$DIR/queue.txt
[ -s "$QUEUE" ] || { echo "queue.txt がありません：$QUEUE" >&2; exit 1; }
[ -s "$LOG" ] || printf 'reportId\turl\tutc\thttp_status\tattempt\tbytes\n' > "$LOG"

GAP_OK=60
GAP_429=600
c429=0
next_wait=0
failed=()
declare -A mine

valid() { [ -s "$DIR/$1.pdf" ] && [ "$(stat -c %s "$DIR/$1.pdf")" -gt 1024 ] && head -c 4 "$DIR/$1.pdf" | grep -q '%PDF'; }

scan_manual() {
  local id url
  while read -r id url; do
    if [ -z "${mine[$id]:-}" ] && valid "$id" && ! grep -q "^$id	source=manual" "$LOG"; then
      printf '%s\tsource=manual\t%s\t-\tmanual\t%s\t%s\n' "$id" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
        "$(stat -c %s "$DIR/$id.pdf")" "$(sha256sum "$DIR/$id.pdf" | cut -d' ' -f1)" >> "$LOG"
    fi
  done < "$QUEUE"
}

wait_s() { # 15秒ずつ待ち、その間に手作業で保存されたPDFを確認する
  local left=$1
  while [ "$left" -gt 0 ]; do sleep 15; left=$((left - 15)); scan_manual; done
}

# 戻り値：0＝取得済み、1＝失敗、2＝429が2回続いたため停止
fetch_one() {
  local id=$1 url=$2 att=$3 raw ts code bytes
  [ "$next_wait" -gt 0 ] && wait_s "$next_wait"
  scan_manual
  if valid "$id"; then next_wait=0; return 0; fi
  # 保存時の元のバイト列を得るため、タイムスタンプの後ろに id_ を付ける（同じ保存版）
  raw=$(echo "$url" | sed -E 's#/web/([0-9]+)/#/web/\1id_/#')
  ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  rm -f "$DIR/$id.part"
  code=$(curl -sS -L --max-time 180 -o "$DIR/$id.part" -w '%{http_code}' "$raw" 2>/dev/null)
  bytes=$(stat -c %s "$DIR/$id.part" 2>/dev/null || echo 0)
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$id" "$raw" "$ts" "$code" "$att" "$bytes" >> "$LOG"
  if [ "$code" = "429" ]; then
    rm -f "$DIR/$id.part"
    c429=$((c429 + 1))
    if [ "$c429" -ge 2 ]; then echo "STOP 429が2回続いたため停止 $(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$LOG"; return 2; fi
    next_wait=$GAP_429
    return 1
  fi
  c429=0
  next_wait=$GAP_OK
  if [ "$code" = "200" ] && [ "$bytes" -gt 1024 ] && head -c 4 "$DIR/$id.part" | grep -q '%PDF'; then
    if valid "$id"; then rm -f "$DIR/$id.part"; else mv "$DIR/$id.part" "$DIR/$id.pdf"; mine[$id]=1; fi
    return 0
  fi
  rm -f "$DIR/$id.part"
  return 1
}

stopped=0
while read -r id url; do
  scan_manual
  valid "$id" && continue
  if [ "$stopped" -eq 1 ]; then failed+=("$id $url"); continue; fi
  ok=0
  for att in 1 2 3; do
    fetch_one "$id" "$url" "$att"; rc=$?
    [ "$rc" -eq 0 ] && { ok=1; break; }
    [ "$rc" -eq 2 ] && { stopped=1; break; }
  done
  [ "$ok" -eq 0 ] && failed+=("$id $url")
done < "$QUEUE"

if [ "$stopped" -eq 0 ]; then
  for line in "${failed[@]+"${failed[@]}"}"; do
    set -- $line
    fetch_one "$1" "$2" "final"; rc=$?
    [ "$rc" -ne 0 ] && echo "FAILED_FINAL $1" >> "$LOG"
    [ "$rc" -eq 2 ] && { stopped=1; break; }
  done
fi
for line in "${failed[@]+"${failed[@]}"}"; do
  set -- $line
  valid "$1" || echo "NOT_FETCHED $1" >> "$LOG"
done
scan_manual
echo "DONE $(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$LOG"
[ "$stopped" -eq 1 ] && exit 2
exit 0
