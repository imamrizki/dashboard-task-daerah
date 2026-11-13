@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js belum terpasang. Unduh dari https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install --no-audit --no-fund
start "" http://localhost:8765
node server.js
pause
