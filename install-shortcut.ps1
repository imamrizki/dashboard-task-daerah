# Memasang shortcut aplikasi di Windows (Desktop + Start Menu), opsional autostart server saat login.
#   powershell -ExecutionPolicy Bypass -File install-shortcut.ps1 [-Autostart] [-Uninstall]
# Parameter -DesktopDir / -ProgramsDir / -StartupDir hanya untuk pengujian (mengalihkan lokasi shortcut).
param(
    [switch]$Autostart,
    [switch]$Uninstall,
    [string]$DesktopDir,
    [string]$ProgramsDir,
    [string]$StartupDir
)

$root = $PSScriptRoot
if (-not $DesktopDir)  { $DesktopDir  = [Environment]::GetFolderPath('Desktop') }
if (-not $ProgramsDir) { $ProgramsDir = [Environment]::GetFolderPath('Programs') }
if (-not $StartupDir)  { $StartupDir  = [Environment]::GetFolderPath('Startup') }

$appName   = 'Dashboard Akses Daerah'
$stopName  = 'Hentikan Dashboard Akses Daerah'
$startupName = 'Dashboard Akses Daerah (server latar belakang)'

$links = @{
    Desktop = Join-Path $DesktopDir "$appName.lnk"
    Menu    = Join-Path $ProgramsDir "$appName.lnk"
    Stop    = Join-Path $ProgramsDir "$stopName.lnk"
    Startup = Join-Path $StartupDir "$startupName.lnk"
}

if ($Uninstall) {
    foreach ($p in $links.Values) {
        if (Test-Path $p) { Remove-Item $p -Force; Write-Host "Dihapus: $p" }
    }
    Write-Host 'Shortcut dihapus. (Server yang sedang berjalan tidak dihentikan; gunakan stop-server.vbs.)'
    return
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host 'Node.js belum terpasang. Unduh dari https://nodejs.org lalu jalankan ulang.' -ForegroundColor Red
    exit 1
}
if (-not (Test-Path (Join-Path $root 'node_modules'))) {
    Write-Host 'Memasang dependensi (npm install)...'
    Push-Location $root
    npm install --no-audit --no-fund
    Pop-Location
}
if (-not (Test-Path (Join-Path $root 'icons\app.ico'))) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'tools\make-icons.ps1') | Out-Null
}

$shell = New-Object -ComObject WScript.Shell
$wscript = Join-Path $env:SystemRoot 'System32\wscript.exe'
$icon = Join-Path $root 'icons\app.ico'

function New-AppShortcut([string]$path, [string]$script, [string]$extraArgs, [string]$description) {
    New-Item -ItemType Directory -Force (Split-Path $path) | Out-Null
    $s = $shell.CreateShortcut($path)
    $s.TargetPath = $wscript
    $s.Arguments = ('"{0}" {1}' -f (Join-Path $root $script), $extraArgs).Trim()
    $s.WorkingDirectory = $root
    $s.IconLocation = $icon
    $s.Description = $description
    $s.Save()
    Write-Host "Dibuat: $path"
}

New-AppShortcut $links.Desktop 'launcher.vbs' '' 'Buka Dashboard Akses Daerah & Server'
New-AppShortcut $links.Menu    'launcher.vbs' '' 'Buka Dashboard Akses Daerah & Server'
New-AppShortcut $links.Stop    'stop-server.vbs' '' 'Hentikan server dashboard di latar belakang'

if ($Autostart) {
    New-AppShortcut $links.Startup 'launcher.vbs' 'server' 'Jalankan server dashboard saat login Windows'
    Write-Host 'Autostart aktif: server berjalan tersembunyi setiap login Windows (vault tetap terkunci sampai Anda membukanya).'
} elseif (Test-Path $links.Startup) {
    Remove-Item $links.Startup -Force
    Write-Host 'Autostart sebelumnya dinonaktifkan.'
}

Write-Host ''
Write-Host 'Selesai. Buka "Dashboard Akses Daerah" dari Desktop / Start Menu (klik kanan > Pin ke taskbar bila perlu).'
