@echo off
setlocal
cd /d "%~dp0"
set "BITACORA_PORTABLE_NODE=%TEMP%\trade-journal-node-v24.22.3\node-v24.22.3-win-x64"
if exist "%BITACORA_PORTABLE_NODE%\npm.cmd" set "PATH=%BITACORA_PORTABLE_NODE%;%PATH%"
where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo Instala Node.js 24 LTS desde https://nodejs.org/ y vuelve a abrir este archivo.
  pause
  exit /b 1
)
if not exist "node_modules\.bin\electron-forge.cmd" (
  call npm ci
  if errorlevel 1 goto :error
)
if not exist "node_modules\electron\dist\electron.exe" (
  call npm run runtime
  if errorlevel 1 goto :error
)
call npm start
if errorlevel 1 goto :error
exit /b 0
:error
echo Ha ocurrido un error al arrancar Bitacora Trading.
pause
exit /b 1
