<#
.SYNOPSIS
  重い処理（npm run build 等）を1つ実行し、その間のメモリを記録する（Windows 用、読み取りのみ）。

.DESCRIPTION
  2026-12-08 のメモリ不足調査で使った monitor.ps1 を運用向けにまとめたもの。
  - 開始前：利用可能メモリ・コミット済み・Node.js プロセス数・使用中ポートを記録し、
    利用可能メモリが -MinAvailableGB 未満なら実行しない（終了コード 3）。
  - 実行中：1〜2秒ごとに、利用可能・コミット済み・Node.js の数とメモリ・実行中の工程を CSV へ記録。
  - 終了後：工程別のピーク、最低利用可能メモリ、残っている Node.js プロセス、ポートの解放状況を要約。
  - 監視ジョブは try/finally で必ず止める（Ctrl+C・例外でも残さない）。
  - メモリ保護・Node.js のヒープ上限・仮想メモリの設定は変更しない。プロセスを終了させることもしない（記録だけ）。

.EXAMPLE
  pwsh -File scripts/ops/measure-memory.ps1 -Command "npm run build" -OutDir .claude/memlog
#>
param(
  [Parameter(Mandatory = $true)][string]$Command,
  [string]$OutDir = (Join-Path ([IO.Path]::GetTempPath()) "nobeoka-memlog"),
  [double]$MinAvailableGB = 6,
  [int[]]$Ports = @(4173, 4187, 4193, 4194, 4195)
)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$csv = Join-Path $OutDir "memory-$stamp.csv"
$log = Join-Path $OutDir "command-$stamp.log"
$summaryPath = Join-Path $OutDir "summary-$stamp.md"

function Get-MemoryNow {
  $perf = Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory
  [pscustomobject]@{
    AvailMB = [math]::Round($perf.AvailableBytes / 1MB)
    CommittedMB = [math]::Round($perf.CommittedBytes / 1MB)
    CommitLimitMB = [math]::Round($perf.CommitLimit / 1MB)
  }
}
function Get-NodeProcs { @(Get-CimInstance Win32_Process -Filter "Name='node.exe'") }
function Get-ListeningPorts([int[]]$ports) {
  @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $ports -contains $_.LocalPort } |
    Select-Object -ExpandProperty LocalPort -Unique)
}

$before = Get-MemoryNow
$nodeBefore = Get-NodeProcs
$portsBefore = Get-ListeningPorts $Ports
"[measure-memory] 開始前：利用可能 {0}MB／コミット済み {1}MB（上限 {2}MB）／Node.js {3}／使用中ポート {4}" -f `
  $before.AvailMB, $before.CommittedMB, $before.CommitLimitMB, $nodeBefore.Count, (($portsBefore -join ',') -replace '^$', 'なし') | Write-Host
if ($before.AvailMB -lt $MinAvailableGB * 1024) {
  Write-Host "[measure-memory] 利用可能メモリが $MinAvailableGB GB 未満のため実行しません。ほかの処理を終えてから再度実行してください。"
  exit 3
}

# 監視ジョブ（読み取りのみ）。親（このスクリプト）が消えたら自分も終わる。
$monitor = Start-Job -ArgumentList $csv, $PID -ScriptBlock {
  param($csv, $parentPid)
  "time,phase,avail_mb,committed_mb,node_count,node_ws_total_mb,node_priv_max_mb" | Out-File $csv -Encoding utf8
  while (Get-Process -Id $parentPid -ErrorAction SilentlyContinue) {
    $perf = Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory
    $nodes = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'")
    $ws = 0; $max = 0; $cmd = ''
    foreach ($n in $nodes) {
      $ws += $n.WorkingSetSize
      if ($n.CommandLine -notmatch 'npm-cli|npx-cli' -and [double]$n.PrivatePageCount -gt $max) { $max = [double]$n.PrivatePageCount; $cmd = $n.CommandLine }
    }
    $phase = switch -Regex ($cmd) {
      '^$' { 'idle'; break }
      'tsc' { 'typescript'; break }
      'vite.*--ssr|build --ssr' { 'vite-ssr'; break }
      'vite' { 'vite'; break }
      'prerender' { 'prerender'; break }
      'validate-seo' { 'validate-seo'; break }
      'validate-content' { 'validate-content'; break }
      'internal-links|broken-link' { 'link-check'; break }
      'generate-search-index' { 'search-index'; break }
      'generate-|validate-data' { 'data-generate'; break }
      default { 'other' }
    }
    "{0},{1},{2},{3},{4},{5},{6}" -f (Get-Date -Format 'HH:mm:ss'), $phase,
      [math]::Round($perf.AvailableBytes / 1MB), [math]::Round($perf.CommittedBytes / 1MB),
      $nodes.Count, [math]::Round($ws / 1MB), [math]::Round($max / 1MB) | Out-File $csv -Append -Encoding utf8
    Start-Sleep -Milliseconds 1000
  }
}

$exitCode = $null
$sw = [Diagnostics.Stopwatch]::StartNew()
try {
  # cmd /c 経由で実行し、出力を時刻付きでログへ（画面にも出す）。
  cmd /c $Command 2>&1 | ForEach-Object { "$(Get-Date -Format HH:mm:ss) $_" } | Tee-Object -FilePath $log
  $exitCode = $LASTEXITCODE
} finally {
  Stop-Job $monitor -ErrorAction SilentlyContinue
  Remove-Job $monitor -Force -ErrorAction SilentlyContinue
}

Start-Sleep -Seconds 2
$after = Get-MemoryNow
$nodeAfter = Get-NodeProcs | Where-Object { $nodeBefore.ProcessId -notcontains $_.ProcessId }
$portsAfter = Get-ListeningPorts $Ports | Where-Object { $portsBefore -notcontains $_ }
$rows = @(Import-Csv $csv)
$byPhase = $rows | Group-Object phase | ForEach-Object {
  $g = $_.Group
  [pscustomobject]@{
    phase = $_.Name; samples = $g.Count; from = $g[0].time; to = $g[-1].time
    avail_min_mb = ($g | Measure-Object { [int]$_.avail_mb } -Minimum).Minimum
    committed_max_mb = ($g | Measure-Object { [int]$_.committed_mb } -Maximum).Maximum
    node_priv_max_mb = ($g | Measure-Object { [int]$_.node_priv_max_mb } -Maximum).Maximum
  }
} | Sort-Object from

$lines = @(
  "# メモリ計測 $stamp",
  "",
  "- コマンド：``$Command``（終了コード $exitCode、$([int]$sw.Elapsed.TotalSeconds) 秒）",
  "- 開始前：利用可能 $($before.AvailMB)MB／コミット済み $($before.CommittedMB)MB（上限 $($before.CommitLimitMB)MB）／Node.js $($nodeBefore.Count)",
  "- 実行中：利用可能の最小 $(($rows | Measure-Object { [int]$_.avail_mb } -Minimum).Minimum)MB／コミット済みの最大 $(($rows | Measure-Object { [int]$_.committed_mb } -Maximum).Maximum)MB／Node.js 1プロセスの最大 $(($rows | Measure-Object { [int]$_.node_priv_max_mb } -Maximum).Maximum)MB",
  "- 終了後：利用可能 $($after.AvailMB)MB／コミット済み $($after.CommittedMB)MB",
  "- 実行後に残った Node.js（開始前からあったものを除く）：$(@($nodeAfter).Count) 件",
  "- 実行後に新たに使用中のポート：$((@($portsAfter) -join ',') -replace '^$', 'なし')",
  "",
  "| 工程 | 時間 | 利用可能の最小(MB) | コミット済みの最大(MB) | Node.js 最大(MB) |",
  "|---|---|---|---|---|"
)
foreach ($p in $byPhase) { $lines += "| $($p.phase) | $($p.from)〜$($p.to) | $($p.avail_min_mb) | $($p.committed_max_mb) | $($p.node_priv_max_mb) |" }
foreach ($n in @($nodeAfter)) { $lines += ""; $lines += "残存 Node.js：PID $($n.ProcessId) $($n.CommandLine)" }
$lines | Out-File $summaryPath -Encoding utf8
$lines | Write-Host
Write-Host "[measure-memory] 記録：$csv／$log／$summaryPath"
if (@($nodeAfter).Count -gt 0 -or @($portsAfter).Count -gt 0) {
  Write-Host "[measure-memory] 注意：実行後に残ったプロセスまたはポートがあります。内容を確認し、自分が起動したものだけを止めてください（自動では止めません）。"
}
exit $exitCode
