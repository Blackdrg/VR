@echo off
setlocal
cd /d "%~dp0"

if "%PORT%"=="" set PORT=4173
set NODE_ENV=development
set DEV_AUTH_BYPASS=1

docker start gimik-pg >nul 2>&1
start "" "http://localhost:%PORT%"
npx react-router-serve ./build/server/index.js
