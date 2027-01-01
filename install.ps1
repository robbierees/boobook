# Sets up this copy of Boobook on this PC, then starts it and opens it in your browser.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
Write-Host 'Boobook set-up' -ForegroundColor Cyan

# Node.js runs Boobook. If this PC has no recent copy, fetch the official one into this folder (no admin rights,
# nothing installed system-wide; deleting the Boobook folder removes it). Set BOOBOOK_OWN_NODE=1 to always do that.
function Test-Node { $c = Get-Command node -ErrorAction SilentlyContinue; if (-not $c) { return $false }; try { return ([int]((& node -v) -replace '^v(\d+).*', '$1') -ge 20) } catch { return $false } }
$runtime = Join-Path $PSScriptRoot 'runtime'
if (Test-Path (Join-Path $runtime 'node.exe')) { $env:Path = "$runtime;$env:Path" }
elseif ($env:BOOBOOK_OWN_NODE -eq '1' -or -not (Test-Node)) {
  Write-Host 'Fetching Node.js (the engine Boobook runs on) from nodejs.org, about 30 MB...'
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $ProgressPreference = 'SilentlyContinue'
    $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
    $base = 'https://nodejs.org/dist/latest-v22.x'
    $sums = (Invoke-WebRequest -UseBasicParsing "$base/SHASUMS256.txt").Content
    $line = ($sums -split "`n") | Where-Object { $_ -match "node-v[\d.]+-win-$arch\.zip\s*$" } | Select-Object -First 1
    if (-not $line) { throw 'the Node.js download list did not have a Windows build' }
    $want, $name = ($line.Trim() -split '\s+')
    $zip = Join-Path $env:TEMP $name
    Invoke-WebRequest -UseBasicParsing "$base/$name" -OutFile $zip
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $want.ToUpper()) { Remove-Item $zip -Force; throw 'the download did not match its published checksum' }
    $tmp = Join-Path $PSScriptRoot 'runtime-unpack'
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
    Expand-Archive -Path $zip -DestinationPath $tmp
    Move-Item (Join-Path $tmp ($name -replace '\.zip$', '')) $runtime
    Remove-Item $tmp -Recurse -Force; Remove-Item $zip -Force
    $env:Path = "$runtime;$env:Path"
  } catch {
    Write-Host "Could not fetch Node.js by itself ($($_.Exception.Message))." -ForegroundColor Yellow
    Write-Host 'Install the LTS version from https://nodejs.org , then run this again.' -ForegroundColor Yellow
    Start-Process 'https://nodejs.org'; exit 1
  }
}

Write-Host 'Downloading what the app needs (a few minutes the first time)...'
npm install --no-fund --no-audit
if ($LASTEXITCODE -ne 0) { Write-Host 'The download failed. Check your internet connection and run this again.' -ForegroundColor Red; exit 1 }
Write-Host 'Building the app...'
npm run build --silent -- --logLevel error
if ($LASTEXITCODE -ne 0) { Write-Host 'The build failed.' -ForegroundColor Red; exit 1 }

if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
  $a = Read-Host 'Add Claude Code so the AI panel works? (y/n)'
  if ($a -eq 'y') { npm install -g '@anthropic-ai/claude-code'; if ($LASTEXITCODE -ne 0) { Write-Host 'Claude Code did not install. The charts still work; see the README to add it later.' -ForegroundColor Yellow } }
}

# Windows marks every downloaded file and would ask "are you sure?" each time Boobook is started. You have just said yes to this folder, so clear the mark on the one file that starts it.
try { Unblock-File -LiteralPath (Join-Path $PSScriptRoot 'Start Boobook.cmd') } catch { }

$a = Read-Host 'Start Boobook by itself whenever you sign in to this PC, so it is always ready? (y/n)'
if ($a -eq 'y') { node start.mjs --autostart }

Write-Host ''
Write-Host 'Done. Opening Boobook now, on real crypto prices. The README shows how to connect your broker.' -ForegroundColor Green
Write-Host 'Next time: open http://127.0.0.1:4780 in your browser, or double-click "Start Boobook" in this folder.'
Write-Host 'Tip: in Chrome or Edge, press the Install button at the right of the address bar to get Boobook as its own app with its own icon.'
node start.mjs
