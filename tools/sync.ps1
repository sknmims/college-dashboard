<#
Keeps two folders the same, such as your trimester folder and its copy in OneDrive.
The newer file wins, nothing is ever deleted, and any file about to be replaced is backed up first.

  .\sync.ps1 -WhatIf      show what would happen
  .\sync.ps1              sync now
  .\sync.ps1 -Schedule    sync at sign-in and every 30 minutes (-Unschedule stops it)

Folders come from "root" and "odRoot" in ~\.mail-dashboard\profile.json, or from -Local and -Cloud.
#>
[CmdletBinding(SupportsShouldProcess)]
param([string]$Local, [string]$Cloud, [string]$Store = (Join-Path $HOME '.mail-dashboard'), [switch]$Schedule, [switch]$Unschedule)
$ErrorActionPreference = 'Stop'; $task = 'College folder sync'

if ($Unschedule) { Unregister-ScheduledTask -TaskName $task -Confirm:$false; "Stopped. '$task' is gone from Task Scheduler."; return }
if (-not $Local -or -not $Cloud) {
  $p = Get-Content -LiteralPath (Join-Path $Store 'profile.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if (-not $Local) { $Local = $p.root }; if (-not $Cloud) { $Cloud = $p.odRoot }
}
# A missing folder means a renamed or signed-out drive, not an empty one, so stop instead of creating it.
foreach ($d in $Local, $Cloud) { if (-not $d -or -not (Test-Path -LiteralPath $d -PathType Container)) { throw "Folder not found: $d" } }
$Local = (Get-Item -LiteralPath $Local -Force).FullName.TrimEnd('\'); $Cloud = (Get-Item -LiteralPath $Cloud -Force).FullName.TrimEnd('\')
if ("$Local\".StartsWith("$Cloud\", 'OrdinalIgnoreCase') -or "$Cloud\".StartsWith("$Local\", 'OrdinalIgnoreCase')) { throw 'One folder is inside the other.' }

if ($Schedule) {
  $run = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Local `"$Local`" -Cloud `"$Cloud`""
  $every = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 30)
  $set = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
  if ($PSCmdlet.ShouldProcess($task, 'Create scheduled task')) { Register-ScheduledTask -TaskName $task -Action $run -Trigger $every, (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME) -Settings $set -Force | Out-Null; "Syncing at sign-in and every 30 minutes. Stop it with -Unschedule." }
  return
}

$skip = '^(desktop\.ini|thumbs\.db|\.ds_store|~\$.*|~.*\.tmp|.*\.(tmp|partial|crdownload))$'
function Get-Map($root) { $m = @{}; Get-ChildItem -LiteralPath $root -Recurse -File -Force | Where-Object { $_.Name -notmatch $skip } | ForEach-Object { $m[$_.FullName.Substring($root.Length + 1)] = $_ }; $m }
$a = Get-Map $Local; $b = Get-Map $Cloud; $stamp = Get-Date -Format 'yyyy-MM-dd HHmmss'; $log = @(); $n = @{ new = 0; updated = 0; failed = 0 }

foreach ($rel in (@($a.Keys) + @($b.Keys | Where-Object { -not $a.ContainsKey($_) }) | Sort-Object)) {
  $x = $a[$rel]; $y = $b[$rel]
  if ($x -and $y) {
    if ($x.Length -eq $y.Length -and [Math]::Abs(($x.LastWriteTimeUtc - $y.LastWriteTimeUtc).TotalSeconds) -le 2) { continue }
    try { if ($x.Length -eq $y.Length -and (Get-FileHash -LiteralPath $x.FullName).Hash -eq (Get-FileHash -LiteralPath $y.FullName).Hash) { continue } } catch { $n.failed++; $log += "busy      $rel"; continue }
  }
  # ponytail: newer wins, and a file deleted on one side comes back from the other. Remembering the last sync would allow real deletes.
  $up = -not $y -or ($x -and $x.LastWriteTimeUtc -ge $y.LastWriteTimeUtc); $from = if ($up) { $x } else { $y }; $to = Join-Path $(if ($up) { $Cloud } else { $Local }) $rel
  $where = if ($up) { 'to OneDrive' } else { 'to PC' }; $old = $x -and $y
  if (-not $PSCmdlet.ShouldProcess("$rel ($where)", $(if ($old) { 'Update' } else { 'Copy' }))) { continue }
  try {
    if ($old) { $keep = Join-Path $Store "sync-backup\$stamp\$(if ($up) { 'OneDrive' } else { 'PC' })\$rel"; [void][IO.Directory]::CreateDirectory((Split-Path $keep)); [IO.File]::Copy($to, $keep, $true) }
    [void][IO.Directory]::CreateDirectory((Split-Path $to)); [IO.File]::Copy($from.FullName, $to, $true)
    if ($old) { $n.updated++ } else { $n.new++ }; $log += "$(if ($old) { 'updated' } else { 'copied ' })   $rel $where"
  } catch { $n.failed++; $log += "failed    ${rel}: $($_.Exception.GetBaseException().Message)" }
}
if (-not $WhatIfPreference) {
  if ($log) { [void][IO.Directory]::CreateDirectory($Store); Add-Content -LiteralPath (Join-Path $Store 'sync.log') -Value ($log | ForEach-Object { "$stamp  $_" }) -Encoding UTF8; $log }
  "$($n.new) copied, $($n.updated) updated, $($n.failed) failed, $($a.Count) files on this PC."
  if ($n.failed) { exit 1 }
}
