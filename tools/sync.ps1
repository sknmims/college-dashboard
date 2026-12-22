<#
Keeps two folders the same, such as your trimester folder and its copy in OneDrive.
The newer file wins and any file about to be replaced is backed up first. Nothing is deleted, except a file you delete
in the College dashboard: the OneDrive flow leaves a note in "College dashboard\Deleted", and the PC's copy goes too, backed up first.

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
$stamp = Get-Date -Format 'yyyy-MM-dd HHmmss'; $log = @(); $n = @{ new = 0; updated = 0; failed = 0 }
# College's notes: a path in them stays inside the folders, and a file they take goes to the backup first.
$bad = { param($p) -not $p -or $p -match '(^|\\)\.\.?(\\|$)|^\\|:' -or $p -like 'College dashboard\*' }
function Remove-Backed($file, $kind, $side, $rel) { $keep = Join-Path $Store "sync-backup\$stamp\$kind\$side\$rel"; [void][IO.Directory]::CreateDirectory((Split-Path $keep)); [IO.File]::Copy($file, $keep, $true); [IO.File]::Delete($file) }
# Deletes from College. Each note says "path|size". A copy goes only at that size, so a file changed since stays. Then the note goes from both sides.
$notes = Join-Path $Cloud 'College dashboard\Deleted'
if (Test-Path -LiteralPath $notes) {
  foreach ($note in Get-ChildItem -LiteralPath $notes -File -Filter *.txt) {
    $rel, $size = (Get-Content -LiteralPath $note.FullName -Raw -Encoding UTF8).Trim() -split '\|', 2; $rel = $rel -replace '/', '\'
    if ((& $bad $rel) -or $size -notmatch '^\d+$') { $log += "bad note  $($note.Name)"; continue }
    foreach ($side in @(@($Local, 'PC'), @($Cloud, 'OneDrive'))) {
      $x = Get-Item -LiteralPath (Join-Path $side[0] $rel) -Force -ErrorAction SilentlyContinue
      if (-not $x -or $x.PSIsContainer -or $x.Length -ne [long]$size -or -not $PSCmdlet.ShouldProcess("$rel ($($side[1]))", 'Delete')) { continue }
      try { Remove-Backed $x.FullName 'deleted' $side[1] $rel; $log += "deleted   $rel ($($side[1]))" }
      catch { $n.failed++; $log += "failed    ${rel}: $($_.Exception.GetBaseException().Message)" }
    }
    if ($PSCmdlet.ShouldProcess($note.Name, 'Remove note')) { foreach ($r in $Local, $Cloud) { Remove-Item -LiteralPath (Join-Path $r "College dashboard\Deleted\$($note.Name)") -Force -ErrorAction SilentlyContinue } }
  }
}
# Moves from College. Each note says "from|to|size". OneDrive has moved its copy already; the PC's copy follows at that size, so the old one isn't copied back. Then the note goes.
$moves = Join-Path $Cloud 'College dashboard\Moved'
if (Test-Path -LiteralPath $moves) {
  foreach ($note in Get-ChildItem -LiteralPath $moves -File -Filter *.txt) {
    $from, $to, $size = (Get-Content -LiteralPath $note.FullName -Raw -Encoding UTF8).Trim() -split '\|', 3; $from = $from -replace '/', '\'; $to = $to -replace '/', '\'
    if ((& $bad $from) -or (& $bad $to) -or $size -notmatch '^\d+$' -or ($from -split '\\')[0] -ne ($to -split '\\')[0]) { $log += "bad note  $($note.Name)"; continue }
    if (-not (Test-Path -LiteralPath (Join-Path $Cloud $to))) { continue } # OneDrive hasn't brought the move down yet: the note waits for the next run
    $hold = $false
    foreach ($side in @(@($Local, 'PC'), @($Cloud, 'OneDrive'))) {
      $x = Get-Item -LiteralPath (Join-Path $side[0] $from) -Force -ErrorAction SilentlyContinue; $dest = Join-Path $side[0] $to; $d = Get-Item -LiteralPath $dest -Force -ErrorAction SilentlyContinue
      if (-not $x -or $x.PSIsContainer -or $x.Length -ne [long]$size) { continue }
      try {
        if (-not $d) { if ($side[1] -eq 'PC' -and $PSCmdlet.ShouldProcess("$from -> $to (PC)", 'Move')) { [void][IO.Directory]::CreateDirectory((Split-Path $dest)); [IO.File]::Move($x.FullName, $dest); $log += "moved     $from -> $to (PC)" } }
        # a sync ran between OneDrive's move and its note, so the old copy came back: it goes, backed up first
        elseif ($d.Length -eq [long]$size -and $PSCmdlet.ShouldProcess("$from ($($side[1]))", 'Remove old copy')) { Remove-Backed $x.FullName 'moved' $side[1] $from; $log += "old copy  $from ($($side[1]))" }
      } catch { $n.failed++; $hold = $true; $log += "failed    ${from}: $($_.Exception.GetBaseException().Message)" }
    }
    if (-not $hold -and $PSCmdlet.ShouldProcess($note.Name, 'Remove note')) { foreach ($r in $Local, $Cloud) { Remove-Item -LiteralPath (Join-Path $r "College dashboard\Moved\$($note.Name)") -Force -ErrorAction SilentlyContinue } }
  }
}
$a = Get-Map $Local; $b = Get-Map $Cloud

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
