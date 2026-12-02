@echo off
rem Copies the Repentance+ Steam Cloud save out of Program Files (which Chrome won't let pages
rem open) into Documents\Isaac Goal Picker, then opens the picker. Read-only: the real save is
rem never modified. Use "Pick & remember" on the copy once; after that, run this and press Refresh.
setlocal

set "DEST=%USERPROFILE%\Documents\Isaac Goal Picker"
if not exist "%DEST%" mkdir "%DEST%"

rem Find Steam (registry first, default path otherwise).
set "STEAM=C:\Program Files (x86)\Steam"
for /f "tokens=2*" %%a in ('reg query "HKCU\Software\Valve\Steam" /v SteamPath 2^>nul') do set "STEAM=%%b"
set "STEAM=%STEAM:/=\%"

set "FOUND="
for /d %%u in ("%STEAM%\userdata\*") do (
  if exist "%%u\250900\remote\rep+persistentgamedata1.dat" (
    copy /y "%%u\250900\remote\rep+persistentgamedata*.dat" "%DEST%\" >nul
    set "FOUND=%%u"
  )
)

if not defined FOUND (
  echo No Repentance+ save found under "%STEAM%\userdata".
  echo If Steam Cloud is off, the save is already in Documents\My Games\Binding of Isaac Repentance+.
  pause
  exit /b 1
)

echo Copied save from "%FOUND%\250900\remote" to "%DEST%".
start "" "https://matheuscorreia.github.io/isaac-goal-picker/"
