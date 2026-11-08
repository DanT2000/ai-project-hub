param([string]$In, [string]$Out)
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile($In)
$bmp = New-Object System.Drawing.Bitmap $src
$src.Dispose()
$bg = $bmp.GetPixel(1010, 18)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$brush = New-Object System.Drawing.SolidBrush $bg
$g.FillRectangle($brush, 1020, 4, 83, 30)   # the "update" button of the VS Code title bar
$g.Dispose(); $brush.Dispose()
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
"$Out bg=$bg"
