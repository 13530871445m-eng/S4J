Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = Split-Path -Parent $scriptDir
$cleanPortsScript = Join-Path $rootDir "scripts\clean-ports.js"
$bundledRuntimeDir = Join-Path $rootDir "_runtime\node"
$bundledNodeExe = Join-Path $bundledRuntimeDir "node.exe"
$nodeExe = "node"

if (-not (Test-Path -LiteralPath $cleanPortsScript)) {
    throw "Missing clean ports script: $cleanPortsScript"
}

if (Test-Path -LiteralPath $bundledNodeExe) {
    $nodeExe = $bundledNodeExe
} else {
    try {
        $null = Get-Command node -ErrorAction Stop
    } catch {
        throw "Node.js is required to stop the workspace cleanly."
    }
}

Write-Host "Stopping S4J workspace services on ports 3030 and 5173..." -ForegroundColor Cyan
& $nodeExe $cleanPortsScript 3030 5173 | Out-Host
Write-Host "S4J workspace stop command finished." -ForegroundColor Green
