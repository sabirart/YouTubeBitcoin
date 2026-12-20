@echo off
REM Builds YouTubeBitcoin-Setup.exe on YOUR Windows PC (needs Node.js 22+ and internet, only on this PC).
REM The finished installer needs NOTHING on the user's PC: no Node.js, no Python, no yt-dlp, no ffmpeg.
REM Windows needs administrator rights here (electron-builder unpacks a helper tool that uses symbolic links).
net session >nul 2>&1
if errorlevel 1 (
  echo Asking Windows for administrator permission... click YES.
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
cd /d "%~dp0"
REM Remove a half-unpacked helper from an earlier failed try
if exist "%LOCALAPPDATA%\electron-builder\Cache\winCodeSign" rmdir /s /q "%LOCALAPPDATA%\electron-builder\Cache\winCodeSign"
echo === 1/4 Server ===
cd server || goto :fail
call npm ci --include=dev || goto :fail
call npm run build || goto :fail
call npm run bundle || goto :fail
cd ..
echo === 2/4 Website ===
cd web || goto :fail
call npm ci --include=dev || goto :fail
call npm run build || goto :fail
cd ..
echo === 3/4 Collecting yt-dlp (checksum-verified) and ffmpeg ===
cd desktop || goto :fail
call npm ci --no-audit --no-fund || goto :fail
call node scripts\prepare.cjs || goto :fail
echo === 4/4 Building the installer ===
call npx electron-builder --win nsis --publish never || goto :fail
echo.
echo DONE. Installer: %~dp0desktop\release\YouTubeBitcoin-Setup.exe
explorer "%~dp0desktop\release"
pause
exit /b 0
:fail
echo.
echo BUILD FAILED - read the message above.
pause
exit /b 1
