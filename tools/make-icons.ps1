# Membuat ikon aplikasi (PNG untuk PWA + ICO untuk shortcut) dengan desain "D" bergradasi seperti logo di header.
# Hasil sudah disertakan di folder icons/; jalankan ulang hanya jika ingin mengubah desain:
#   powershell -ExecutionPolicy Bypass -File tools\make-icons.ps1
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root 'icons'
New-Item -ItemType Directory -Force $outDir | Out-Null

function New-IconBitmap([int]$size, [bool]$maskable) {
    $bmp = New-Object System.Drawing.Bitmap $size, $size
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $g.TextRenderingHint = 'AntiAliasGridFit'
    $g.Clear([System.Drawing.Color]::Transparent)

    $rect = New-Object System.Drawing.Rectangle 0, 0, $size, $size
    $c1 = [System.Drawing.ColorTranslator]::FromHtml('#38bdf8')
    $c2 = [System.Drawing.ColorTranslator]::FromHtml('#818cf8')
    $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, $c1, $c2, 45

    if ($maskable) {
        # maskable: isi penuh sampai tepi, OS yang memotong bentuknya
        $g.FillRectangle($brush, $rect)
    } else {
        $r = [int]($size * 0.22)
        $d = $r * 2
        $path = New-Object System.Drawing.Drawing2D.GraphicsPath
        $path.AddArc(0, 0, $d, $d, 180, 90)
        $path.AddArc($size - $d, 0, $d, $d, 270, 90)
        $path.AddArc($size - $d, $size - $d, $d, $d, 0, 90)
        $path.AddArc(0, $size - $d, $d, $d, 90, 90)
        $path.CloseFigure()
        $g.FillPath($brush, $path)
    }

    $fontSize = if ($maskable) { $size * 0.40 } else { $size * 0.56 }
    $font = New-Object System.Drawing.Font 'Segoe UI', $fontSize, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
    $fmt = New-Object System.Drawing.StringFormat
    $fmt.Alignment = 'Center'
    $fmt.LineAlignment = 'Center'
    $textRect = New-Object System.Drawing.RectangleF 0, ($size * 0.02), $size, $size
    $g.DrawString('D', $font, [System.Drawing.Brushes]::White, $textRect, $fmt)
    $g.Dispose()
    return $bmp
}

function Save-Png($bmp, $name) {
    $bmp.Save((Join-Path $outDir $name), [System.Drawing.Imaging.ImageFormat]::Png)
}

$b192 = New-IconBitmap 192 $false; Save-Png $b192 'icon-192.png'
$b512 = New-IconBitmap 512 $false; Save-Png $b512 'icon-512.png'
$bm = New-IconBitmap 512 $true;    Save-Png $bm 'icon-maskable-512.png'

# ICO berisi satu gambar PNG 256x256 (didukung Windows Vista ke atas)
$b256 = New-IconBitmap 256 $false
$ms = New-Object System.IO.MemoryStream
$b256.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
$png = $ms.ToArray()
$out = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter $out
$w.Write([UInt16]0); $w.Write([UInt16]1); $w.Write([UInt16]1)          # ICONDIR
$w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0)  # 256x256, tanpa palet
$w.Write([UInt16]1); $w.Write([UInt16]32)                              # planes, bit depth
$w.Write([UInt32]$png.Length); $w.Write([UInt32]22)                    # ukuran & offset data
$w.Write($png)
$w.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $outDir 'app.ico'), $out.ToArray())

Write-Host "Ikon dibuat di $outDir"
Get-ChildItem $outDir | Select-Object Name, Length
