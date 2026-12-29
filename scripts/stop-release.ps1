Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = Split-Path -Parent $scriptDir
$dataDir = $env:S4J_DATA_DIR
if (-not $dataDir) {
  $sibling = Join-Path (Split-Path -Parent $rootDir) "S4J_Data"
  $dataDir = if (Test-Path $sibling) { $sibling } else { Join-Path $env:LOCALAPPDATA "S4J" }
}
$pidFile = Join-Path $dataDir "s4j-release.pid"
if (Test-Path $pidFile) {
  $releasePid = (Get-Content $pidFile | Select-Object -First 1).Trim()
  if ($releasePid) {
    Get-CimInstance Win32_Process -Filter "ParentProcessId=$releasePid" -ErrorAction SilentlyContinue | ForEach-Object {
      Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
    }
    Stop-Process -Id $releasePid -Force -ErrorAction SilentlyContinue
  }
  Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
}
Write-Output "S4J release stopped"
