# Adds (or removes with -Uninstall) AgyQuickSketch hotkey tray helper to Windows Startup
param([switch]$Uninstall)

$startupDir = [Environment]::GetFolderPath("Startup")
$shortcutPath = Join-Path $startupDir "AgyQuickSketch Hotkey.lnk"
$legacyShortcutPath = Join-Path $startupDir "AGYFastSketch Hotkey.lnk"

if ($Uninstall) {
  $removed = $false
  foreach ($p in @($shortcutPath, $legacyShortcutPath)) {
    if (Test-Path $p) {
      Remove-Item $p -Force
      $removed = $true
    }
  }
  if ($removed) {
    Write-Host "Removed AgyQuickSketch from Windows Startup."
  } else {
    Write-Host "AgyQuickSketch Startup shortcut not found."
  }
  exit 0
}

if (Test-Path $legacyShortcutPath) {
  Remove-Item $legacyShortcutPath -Force -ErrorAction SilentlyContinue
}

$vbsPath = Join-Path $PSScriptRoot "start-hotkey.vbs"
$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($shortcutPath)
$sc.TargetPath = "wscript.exe"
$sc.Arguments = "`"$vbsPath`""
$sc.WorkingDirectory = $PSScriptRoot
$sc.Description = "AgyQuickSketch floating button & Ctrl+Shift+V image sketch helper"
$sc.Save()
Write-Host "Installed AgyQuickSketch Startup shortcut: $shortcutPath"
