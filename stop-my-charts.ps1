# Stops the Boobook server (only the program listening on port 4780 that was started from this folder).
$conn = Get-NetTCPConnection -LocalPort 4780 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $conn) { Write-Host 'Boobook is not running.'; exit 0 }
$proc = Get-CimInstance Win32_Process -Filter "ProcessId = $($conn.OwningProcess)"
if ($proc.CommandLine -like '*server/index.ts*' -or $proc.CommandLine -like '*my-charts*') {
  Stop-Process -Id $conn.OwningProcess -Force
  Write-Host 'Boobook stopped.'
} else {
  Write-Host 'Port 4780 is being used by a different program. Nothing was stopped.'
}
