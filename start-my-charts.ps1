# Starts Boobook (if it is not already running) and opens it in your browser.
# Runs only on this PC: the app listens on 127.0.0.1 and nothing is sent to the cloud.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$url = 'http://127.0.0.1:4780/'

function Test-Up {
  try { Invoke-WebRequest -UseBasicParsing -Uri ($url + 'api/boot') -TimeoutSec 2 | Out-Null; return $true } catch { return $false }
}

if (-not (Test-Up)) {
  if (-not (Test-Path 'node_modules')) { npm install | Out-Null }
  if (-not (Test-Path 'dist\index.html')) { npm run build | Out-Null }
  Start-Process -WindowStyle Hidden -FilePath 'node' -ArgumentList 'node_modules/tsx/dist/cli.mjs', 'server/index.ts' -WorkingDirectory $PSScriptRoot
  for ($i = 0; $i -lt 40 -and -not (Test-Up); $i++) { Start-Sleep -Milliseconds 500 }
}

if (Test-Up) { Start-Process $url }
else {
  Add-Type -AssemblyName PresentationFramework
  [System.Windows.MessageBox]::Show("Boobook did not start. Open the file data\app.log in its folder to see why.", 'Boobook') | Out-Null
}
