@echo off
REM One-click launcher for Windows: installs (first run), builds, starts and opens the browser.
cd /d "%~dp0"
for /f "tokens=1 delims=." %%v in ('node -v') do set NV=%%v
set NV=%NV:v=%
if %NV% LSS 20 (
  echo Node.js 20 or newer is required. You have v%NV%. Install the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)
if not exist node_modules call npm install
call npm start
pause
