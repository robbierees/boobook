# Sets up this copy of Boobook on this PC, then starts it and opens it in your browser.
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

$a = Read-Host 'Start Boobook by itself whenever you sign in to this PC, so it is always ready? (y/n)'
if ($a -eq 'y') { node start.mjs --autostart }

Write-Host ''
Write-Host 'Done. Opening Boobook now, on fake prices. The README shows how to connect your broker.' -ForegroundColor Green
Write-Host 'Next time: open http://127.0.0.1:4780 in your browser, or double-click "Start Boobook" in this folder.'
Write-Host 'Tip: in Chrome or Edge, press the Install button at the right of the address bar to get Boobook as its own app with its own icon.'
node start.mjs
