# Sets up this copy of Boobook on this PC and puts a shortcut on the Desktop.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
Write-Host 'Boobook set-up' -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host 'Node.js is not installed. Install the LTS version from https://nodejs.org , then run this again.' -ForegroundColor Yellow
  Start-Process 'https://nodejs.org'
  exit 1
}
$major = [int]((node -v) -replace '^v(\d+).*', '$1')
if ($major -lt 20) { Write-Host "Node.js $major is too old. Install the current LTS version from https://nodejs.org , then run this again." -ForegroundColor Yellow; exit 1 }

Write-Host 'Downloading what the app needs (a few minutes the first time)...'
npm install --no-fund --no-audit
if ($LASTEXITCODE -ne 0) { Write-Host 'The download failed. Check your internet connection and run this again.' -ForegroundColor Red; exit 1 }
Write-Host 'Building the app...'
npm run build
if ($LASTEXITCODE -ne 0) { Write-Host 'The build failed.' -ForegroundColor Red; exit 1 }

if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
  $a = Read-Host 'Add Claude Code so the AI panel works? (y/n)'
  if ($a -eq 'y') { npm install -g '@anthropic-ai/claude-code'; if ($LASTEXITCODE -ne 0) { Write-Host 'Claude Code did not install. The charts still work; see the README to add it later.' -ForegroundColor Yellow } }
}

$desktop = [Environment]::GetFolderPath('Desktop')
$sh = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $desktop 'Boobook.lnk'))
$sh.TargetPath = 'powershell.exe'
$sh.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSScriptRoot\start-my-charts.ps1`""
$sh.WorkingDirectory = $PSScriptRoot
$ico = Join-Path $PSScriptRoot 'web\public\favicon.ico'
if (Test-Path $ico) { $sh.IconLocation = $ico }
$sh.Save()

Write-Host ''
Write-Host 'Done. Double-click "Boobook" on your Desktop. It starts on fake prices; the README shows how to connect your broker.' -ForegroundColor Green
