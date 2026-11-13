# Sinkronisasi js/data.js dari data/list-daerah.json
# Jalankan setiap kali list-daerah.json diperbarui: powershell -ExecutionPolicy Bypass -File sync-data.ps1
$root = $PSScriptRoot
$jsonPath = Join-Path $root 'data\list-daerah.json'
$dataPath = Join-Path $root 'js\data.js'
$utf8 = New-Object System.Text.UTF8Encoding($false)

$json = [System.IO.File]::ReadAllText($jsonPath, $utf8).Trim()
$null = $json | ConvertFrom-Json  # validasi JSON

$current = [System.IO.File]::ReadAllText($dataPath, $utf8)
$marker = '// Alias akses mentah'
$idx = $current.IndexOf($marker)
if ($idx -lt 0) { throw "Marker '$marker' tidak ditemukan di js/data.js" }
$footer = $current.Substring($idx)

$header = "// Dataset terintegrasi langsung dari data/list-daerah.json`n" +
          "// File ini DIHASILKAN oleh sync-data.ps1 (bagian RAW_LIST_DAERAH) - jangan edit manual`n" +
          "// Dipakai sebagai cadangan saat dashboard dibuka tanpa web server (file://)`n`n" +
          "window.RAW_LIST_DAERAH = $json;`n`n"

[System.IO.File]::WriteAllText($dataPath, $header + $footer, $utf8)
Write-Host "js/data.js disinkronkan dari data/list-daerah.json"
