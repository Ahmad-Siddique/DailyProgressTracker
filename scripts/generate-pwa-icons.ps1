# Generates the installable PWA icon set from the Dayboard mark.
# Run: powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/generate-pwa-icons.ps1
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

function New-RoundedRectPath {
  param([float]$X, [float]$Y, [float]$W, [float]$H, [float]$R)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = 2 * $R
  $path.AddArc($X, $Y, $d, $d, 180, 90)
  $path.AddArc($X + $W - $d, $Y, $d, $d, 270, 90)
  $path.AddArc($X + $W - $d, $Y + $H - $d, $d, $d, 0, 90)
  $path.AddArc($X, $Y + $H - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-DayboardIcon {
  param([int]$Size, [string]$OutputPath, [switch]$Maskable)

  $bitmap = New-Object System.Drawing.Bitmap(
    $Size,
    $Size,
    [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
  )
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml("#1c1916"))

  $scale = if ($Maskable) { 0.58 } else { 0.8125 }
  $inner = [float]($Size * $scale)
  $origin = [float](($Size - $inner) / 2)
  $radius = [float]($inner * 0.21)

  $rect = New-Object System.Drawing.RectangleF($origin, $origin, $inner, $inner)
  $gradient = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $rect,
    [System.Drawing.ColorTranslator]::FromHtml("#c4893f"),
    [System.Drawing.ColorTranslator]::FromHtml("#8f5628"),
    45
  )
  $shape = New-RoundedRectPath -X $origin -Y $origin -W $inner -H $inner -R $radius
  $graphics.FillPath($gradient, $shape)

  $fontSize = [float]($inner * 0.53)
  $font = New-Object System.Drawing.Font(
    "Georgia",
    $fontSize,
    [System.Drawing.FontStyle]::Bold,
    [System.Drawing.GraphicsUnit]::Pixel
  )
  $brush = New-Object System.Drawing.SolidBrush(
    [System.Drawing.ColorTranslator]::FromHtml("#faf8f5")
  )
  $format = New-Object System.Drawing.StringFormat
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Center
  $textRect = New-Object System.Drawing.RectangleF(
    0,
    [float](-$Size * 0.015),
    $Size,
    $Size
  )
  $graphics.DrawString("D", $font, $brush, $textRect, $format)

  $bitmap.Save($OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)

  $graphics.Dispose()
  $bitmap.Dispose()
  $font.Dispose()
  $brush.Dispose()
  $gradient.Dispose()
  $shape.Dispose()
}

$root = Split-Path -Parent $PSScriptRoot
$iconsDir = Join-Path $root "public/icons"
$appDir = Join-Path $root "src/app"
New-Item -ItemType Directory -Force -Path $iconsDir | Out-Null

New-DayboardIcon -Size 192 -OutputPath (Join-Path $iconsDir "icon-192.png")
New-DayboardIcon -Size 512 -OutputPath (Join-Path $iconsDir "icon-512.png")
New-DayboardIcon -Size 512 -OutputPath (Join-Path $iconsDir "icon-maskable-512.png") -Maskable
New-DayboardIcon -Size 180 -OutputPath (Join-Path $iconsDir "apple-touch-icon.png")
New-DayboardIcon -Size 180 -OutputPath (Join-Path $appDir "apple-icon.png")
New-DayboardIcon -Size 32 -OutputPath (Join-Path $appDir "icon.png")

Write-Output "Generated PWA icons in public/icons and src/app."
