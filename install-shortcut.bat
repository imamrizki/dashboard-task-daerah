@echo off
cd /d "%~dp0"
echo Memasang shortcut Dashboard Akses Daerah ke Desktop dan Start Menu...
echo.
choice /c YN /m "Jalankan server otomatis (tersembunyi) setiap login Windows"
if errorlevel 2 (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-shortcut.ps1"
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-shortcut.ps1" -Autostart
)
echo.
pause
