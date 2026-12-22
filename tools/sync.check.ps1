# Run: powershell -ExecutionPolicy Bypass -File sync.check.ps1. Tests sync.ps1 on throwaway folders.
$ErrorActionPreference = 'Stop'; $t = Join-Path ([IO.Path]::GetTempPath()) ("sync-check-" + [guid]::NewGuid()); $a = "$t\pc"; $b = "$t\cloud"; $s = "$t\store"; $sync = Join-Path $PSScriptRoot 'sync.ps1'
function Put($path, $text, $hoursAgo) { [void][IO.Directory]::CreateDirectory((Split-Path $path)); [IO.File]::WriteAllText($path, $text); (Get-Item -LiteralPath $path).LastWriteTimeUtc = [DateTime]::UtcNow.AddHours(-$hoursAgo) }
function Want($ok, $what) { if (-not $ok) { throw "Failed: $what" } }
function Text($path) { [IO.File]::ReadAllText($path) }
try {
  Put "$a\new [1].txt" 'one' 1; Put "$b\Course A\sub\cloud.txt" 'two' 1; Put "$a\both.txt" 'newer pc' 1; Put "$b\both.txt" 'older' 5; Put "$a\back.txt" 'old pc' 5; Put "$b\back.txt" 'newer cloud' 1; Put "$a\same.txt" 'same' 1; Put "$b\same.txt" 'same' 9; Put "$a\~`$open.docx" 'lock' 1; Put "$a\desktop.ini" 'x' 1
  & $sync -Local $a -Cloud $b -Store $s -WhatIf | Out-Null; Want (-not (Test-Path "$b\both.txt.bak") -and (Text "$b\both.txt") -eq 'older' -and -not (Test-Path $s)) 'a dry run changes nothing'
  $r = & $sync -Local $a -Cloud $b -Store $s; Want ($r[-1] -like '2 copied, 2 updated, 0 failed*') "counts: $($r[-1])"
  Want ((Text "$b\new [1].txt") -eq 'one' -and (Text "$a\Course A\sub\cloud.txt") -eq 'two') 'new files go both ways'; Want ((Text "$b\both.txt") -eq 'newer pc' -and (Text "$a\back.txt") -eq 'newer cloud') 'the newer file wins'
  $k = Get-ChildItem "$s\sync-backup" -Recurse -File | Sort-Object Name | ForEach-Object { Text $_.FullName }; Want (($k -join ',') -eq 'old pc,older') "replaced files are kept: $k"
  Want (-not (Test-Path -LiteralPath "$b\~`$open.docx") -and -not (Test-Path "$b\desktop.ini")) 'lock and system files are skipped'
  $r = & $sync -Local $a -Cloud $b -Store $s; Want ($r -like '0 copied, 0 updated, 0 failed*') 'a second run does nothing'
  $e = ''; try { & $sync -Local $a -Cloud "$t\gone" -Store $s } catch { $e = "$_" }; Want ($e -like 'Folder not found*' -and -not (Test-Path "$t\gone")) 'a missing folder stops it'
  Put "$a\Course A\gone.txt" 'bye' 1; Put "$b\Course A\gone.txt" 'bye' 1; Put "$a\Course A\keep.txt" 'changed' 1; Put "$b\Course A\keep.txt" 'changed' 1
  Put "$b\College dashboard\Deleted\1.txt" 'Course A/gone.txt|3' 0; Put "$b\College dashboard\Deleted\2.txt" 'Course A/keep.txt|3' 0; Put "$b\College dashboard\Deleted\3.txt" '..\same.txt|4' 0
  $r = & $sync -Local $a -Cloud $b -Store $s; Want (-not (Test-Path "$a\Course A\gone.txt") -and -not (Test-Path "$b\Course A\gone.txt")) 'a College delete takes both copies'
  Want ((Test-Path "$a\Course A\keep.txt") -and (Test-Path "$b\Course A\keep.txt") -and (Test-Path "$a\same.txt")) 'a changed file, or a bad note, deletes nothing'
  Want (-not (Test-Path "$b\College dashboard\Deleted\1.txt") -and -not (Test-Path "$a\College dashboard\Deleted\1.txt")) 'used notes are cleared'
  Want (@(Get-ChildItem "$s\sync-backup" -Recurse -File -Filter gone.txt).Count -eq 2) 'deleted files are kept in the backup'
  Put "$a\Course A\mv.txt" "mov" 1; Put "$b\Course A\Lectures\mv.txt" "mov" 1; Put "$a\Course A\x.txt" "xxx" 1; Put "$b\Course A\x.txt" "xxx" 1
  Put "$b\College dashboard\Moved\1.txt" "Course A/mv.txt|Course A/Lectures/mv.txt|3" 0; Put "$b\College dashboard\Moved\2.txt" "Course A/x.txt|Course B/x.txt|3" 0
  $r = & $sync -Local $a -Cloud $b -Store $s; Want ((Test-Path "$a\Course A\Lectures\mv.txt") -and -not (Test-Path "$a\Course A\mv.txt") -and -not (Test-Path "$b\Course A\mv.txt")) "a College move takes the PC copy along, and the old one is not copied back"
  Want ((Test-Path "$a\Course A\x.txt") -and -not (Test-Path "$a\Course B\x.txt") -and -not (Test-Path "$b\College dashboard\Moved\1.txt")) "a move to another course does nothing, and used notes are cleared"
  Put "$a\Course A\r.txt" "rrr" 1; Put "$b\Course A\r.txt" "rrr" 1; Put "$a\Course A\Notes\r.txt" "rrr" 1; Put "$b\Course A\Notes\r.txt" "rrr" 1; Put "$b\College dashboard\Moved\3.txt" "Course A/r.txt|Course A/Notes/r.txt|3" 0
  $r = & $sync -Local $a -Cloud $b -Store $s; Want (-not (Test-Path "$a\Course A\r.txt") -and -not (Test-Path "$b\Course A\r.txt") -and (Test-Path "$a\Course A\Notes\r.txt") -and (Test-Path "$b\Course A\Notes\r.txt")) "an old copy that came back before its move note is cleared on both sides"
  Put "$a\Course A\w.txt" "www" 1; Put "$b\College dashboard\Moved\4.txt" "Course A/w.txt|Course A/Notes/w.txt|3" 0
  $r = & $sync -Local $a -Cloud $b -Store $s; Want ((Test-Path "$b\College dashboard\Moved\4.txt") -and -not (Test-Path "$a\Course A\Notes\w.txt")) "a note waits until OneDrive has the moved file"
  Remove-Item "$b\College dashboard\Moved\4.txt"
  $f = [IO.File]::Open("$a\same.txt", 'Open', 'ReadWrite', 'None'); try { $r = & $sync -Local $a -Cloud $b -Store $s } finally { $f.Close() }; Want ((Text "$b\same.txt") -eq 'same') 'a file in use is left alone'
  'All sync checks passed'
} finally { Remove-Item -LiteralPath $t -Recurse -Force }
