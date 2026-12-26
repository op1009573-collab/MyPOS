@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required to build the Windows .exe file.
  echo Please install Node.js LTS from https://nodejs.org/ and run this script again.
  pause
  exit /b 1
)

echo Installing desktop builder dependencies...
call npm install
if errorlevel 1 (
  echo npm install failed.
  pause
  exit /b 1
)

echo Building Windows installer and portable .exe...
call npm run build:win
if errorlevel 1 (
  echo Windows build failed.
  pause
  exit /b 1
)

echo Done! Your .exe files are ready inside the dist folder:
echo   - Installer: dist\NoChoiceFoodHub-1.0.0-x64-nsis.exe
echo   - Portable:  dist\NoChoiceFoodHub-Portable.exe
if exist dist explorer dist
pause
