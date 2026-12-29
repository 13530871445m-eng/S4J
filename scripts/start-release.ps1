Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = Split-Path -Parent $scriptDir
$nodeExe = Join-Path $rootDir "_runtime\node\node.exe"
if (-not (Test-Path $nodeExe)) { $nodeExe = "node" }

$dataDir = $env:S4J_DATA_DIR
if (-not $dataDir) {
  $sibling = Join-Path (Split-Path -Parent $rootDir) "S4J_Data"
  $localApp = Join-Path $env:LOCALAPPDATA "S4J"
  $dataDir = if (Test-Path (Split-Path -Parent $rootDir)) { $sibling } else { $localApp }
}

New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
$env:S4J_MODE = "release"
$env:S4J_SERVE_STATIC = "1"
$env:S4J_DATA_DIR = $dataDir
$env:HF_HUB_OFFLINE = "1"
if (-not $env:S4J_EMBED_PRECISION) { $env:S4J_EMBED_PRECISION = "fp16" }
$env:S4J_BACKEND_PORT = $(if ($env:S4J_BACKEND_PORT) { $env:S4J_BACKEND_PORT } else { "3030" })
Remove-Item Env:S4J_MASTER_KEY -ErrorAction SilentlyContinue

$pidFile = Join-Path $dataDir "s4j-release.pid"
$process = Start-Process -FilePath $nodeExe -ArgumentList "server/index.js" -WorkingDirectory $rootDir -PassThru -WindowStyle Hidden
Set-Content -Path $pidFile -Value $process.Id -Encoding ascii
$healthUrl = "http://127.0.0.1:$($env:S4J_BACKEND_PORT)/api/health"
$ready = $false
for ($i = 0; $i -lt 20; $i++) {
  try {
    $response = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 1
    if ($response.StatusCode -eq 200) { $ready = $true; break }
  } catch {
    Start-Sleep -Milliseconds 500
  }
}
if (-not $ready) { throw "S4J release health check failed: $healthUrl" }
if ($env:S4J_SKIP_BROWSER -ne '1') { Start-Process "http://127.0.0.1:$($env:S4J_BACKEND_PORT)/" }
Write-Output "S4J release started pid=$($process.Id) port=$($env:S4J_BACKEND_PORT) data=$dataDir"
