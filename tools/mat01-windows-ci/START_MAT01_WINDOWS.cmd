@echo off
setlocal DisableDelayedExpansion
where node.exe >nul 2>nul
if errorlevel 1 (
  echo NODE_NOT_AVAILABLE - STOP. No installation performed.
  pause
  exit /b 2
)
node.exe "%~dp0mat01-windows.cjs"
set "MAT01_EXIT=%ERRORLEVEL%"
echo.
echo Synthetic qualification only. No private backup, live import or migration.
echo Send only MAT01_WINDOWS_RECEIPT.json. Do not repeat if a check fails.
pause
exit /b %MAT01_EXIT%
