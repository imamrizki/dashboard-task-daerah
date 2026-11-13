' Menghentikan server dashboard yang berjalan di latar belakang (vault otomatis terkunci karena hanya ada di memori).
Option Explicit

Const PORT = 8765

Dim sh
Set sh = CreateObject("WScript.Shell")
sh.Run "powershell -NoProfile -ExecutionPolicy Bypass -Command ""Get-NetTCPConnection -LocalPort " & PORT & " -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }""", 0, True
MsgBox "Server dashboard dihentikan. Vault terkunci dan semua sesi SFTP ditutup.", vbInformation, "Dashboard Akses Daerah"
