@echo off
cd /d "%~dp0"
echo Menjalankan server Photobooth Natal 2026 - GKOI Maranatha...
start "" http://localhost:3026
node server/index.mjs
pause
