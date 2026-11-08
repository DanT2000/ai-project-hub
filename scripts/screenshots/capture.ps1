param(
  [Parameter(Mandatory)] [string]$Folder,
  [Parameter(Mandatory)] [string]$Title,   # regex for the demo window title
  [Parameter(Mandatory)] [string]$Out,
  [int]$Width = 1280,
  [int]$Height = 800
)
$ErrorActionPreference = 'Stop'
$D = $PSScriptRoot
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class W {
  public delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(P f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int hh, bool r);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT r, int size);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  public static Dictionary<IntPtr,string> Visible() {
    var r = new Dictionary<IntPtr,string>();
    EnumWindows((h,l) => { if (IsWindowVisible(h)) { var sb = new StringBuilder(400); GetWindowText(h, sb, 400); if (sb.Length > 0) r[h] = sb.ToString(); } return true; }, IntPtr.Zero);
    return r;
  }
}
'@
[W]::SetProcessDPIAware() | Out-Null
function Find-Demo { [W]::Visible().GetEnumerator() | Where-Object { $_.Value -match $Title } | Select-Object -First 1 }

# a demo window left from the last scene goes first
while ($old = Find-Demo) { [W]::PostMessage($old.Key, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null; Start-Sleep -Milliseconds 1500 }

$marker = Join-Path $D 'ready.txt'
Remove-Item $marker -ErrorAction SilentlyContinue
Get-ChildItem Env: | Where-Object { $_.Name -match '^(VSCODE_|ELECTRON_)' } | ForEach-Object { Remove-Item "Env:$($_.Name)" }
$code = Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\bin\code.cmd'
& $code --profile Demo --new-window $Folder 2>$null | Out-Null

$win = $null
for ($i = 0; $i -lt 160 -and -not $win; $i++) { Start-Sleep -Milliseconds 250; $win = Find-Demo }
if (-not $win) { throw 'the demo window did not appear' }
$h = $win.Key
$scale = [W]::GetDpiForWindow($h) / 96.0
[W]::MoveWindow($h, 40, 40, [int]($Width * $scale), [int]($Height * $scale), $true) | Out-Null

for ($i = 0; $i -lt 240 -and -not (Test-Path $marker); $i++) { Start-Sleep -Milliseconds 250 }
if (-not (Test-Path $marker)) { throw 'the scene was not ready in time' }
Start-Sleep -Milliseconds 800

$r = New-Object W+RECT
[W]::GetWindowRect($h, [ref]$r) | Out-Null
$f = New-Object W+RECT
[W]::DwmGetWindowAttribute($h, 9, [ref]$f, 16) | Out-Null
$bmp = New-Object System.Drawing.Bitmap ($r.Right - $r.Left), ($r.Bottom - $r.Top)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g.GetHdc()
[W]::PrintWindow($h, $hdc, 2) | Out-Null
$g.ReleaseHdc($hdc); $g.Dispose()
$crop = New-Object System.Drawing.Rectangle ($f.Left - $r.Left), ($f.Top - $r.Top), ($f.Right - $f.Left), ($f.Bottom - $f.Top)
$img = $bmp.Clone($crop, $bmp.PixelFormat)
$img.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose(); $img.Dispose()
"saved $Out $($crop.Width)x$($crop.Height) scale $scale title '$($win.Value)'"
[W]::PostMessage($h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
