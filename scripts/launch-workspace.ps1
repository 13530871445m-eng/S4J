Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = Split-Path -Parent $scriptDir
$startupScript = Join-Path $rootDir "scripts\dev-all.js"
$cleanPortsScript = Join-Path $rootDir "scripts\clean-ports.js"
$nodeModulesDir = Join-Path $rootDir "node_modules"
$bundledRuntimeDir = Join-Path $rootDir "_runtime\node"
$bundledNodeExe = Join-Path $bundledRuntimeDir "node.exe"
$bundledNpmCmd = Join-Path $bundledRuntimeDir "npm.cmd"
$bundledPythonDir = Join-Path $rootDir ".venv_runtime"
$bundledPythonExe = Join-Path $bundledPythonDir "Scripts\python.exe"
$pythonCheckScript = Join-Path $rootDir "server\_check_deps.py"
$nodeExe = "node"
$npmCmd = "npm.cmd"
$launchRuntimePrefix = ""

function Test-TcpPort {
    param(
        [string]$HostName,
        [int]$Port
    )

    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $async = $client.BeginConnect($HostName, $Port, $null, $null)
        $connected = $async.AsyncWaitHandle.WaitOne(500)
        if (-not $connected) {
            $client.Close()
            return $false
        }
        $client.EndConnect($async)
        $client.Close()
        return $true
    } catch {
        return $false
    }
}

function Wait-ForPort {
    param(
        [string]$HostName,
        [int]$Port,
        [int]$TimeoutSeconds
    )

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-TcpPort -HostName $HostName -Port $Port) {
            return $true
        }
        Start-Sleep -Milliseconds 500
    }

    return $false
}

if (-not (Test-Path -LiteralPath $startupScript)) {
    throw "Missing startup entry: $startupScript"
}

if (-not (Test-Path -LiteralPath $nodeModulesDir)) {
    throw "Missing node_modules. Run 'npm install' before using the one-click launcher."
}

if ((Test-Path -LiteralPath $bundledNodeExe) -and (Test-Path -LiteralPath $bundledNpmCmd)) {
    $nodeExe = $bundledNodeExe
    $npmCmd = $bundledNpmCmd
    $launchRuntimePrefix = "`$env:Path = '$bundledRuntimeDir;' + `$env:Path; "
} else {
    try {
        $null = Get-Command node -ErrorAction Stop
        $null = Get-Command npm.cmd -ErrorAction Stop
    } catch {
        throw "Node.js 22 and npm are required. Please install them or open the project in the prepared environment."
    }
}

if (-not (Test-Path -LiteralPath $bundledPythonExe)) {
    Write-Host "Warning: bundled Python runtime is missing. The workspace will continue and may fallback to local basic mode." -ForegroundColor Yellow
} elseif (-not (Test-Path -LiteralPath $pythonCheckScript)) {
    Write-Host "Warning: Python dependency check script is missing. The workspace will continue and may fallback to local basic mode." -ForegroundColor Yellow
} else {
    $env:S4J_PYTHON_PATH = $bundledPythonExe
    Write-Host "Checking bundled Python runtime..." -ForegroundColor DarkGray
    $pythonCheckOutput = & $bundledPythonExe $pythonCheckScript 2>&1
    $pythonCheckExitCode = $LASTEXITCODE
    if ($pythonCheckOutput) {
        $pythonCheckOutput | Out-Host
    }
    if ($pythonCheckExitCode -ne 0) {
        Write-Host "Warning: bundled Python runtime check failed. The workspace will continue and may fallback to local basic mode." -ForegroundColor Yellow
    } elseif (($pythonCheckOutput -join [Environment]::NewLine) -match '\[WARN\]') {
        Write-Host "Warning: bundled Python runtime is incomplete. Advanced algorithms may fallback to local basic mode." -ForegroundColor Yellow
    } else {
        Write-Host "Bundled Python runtime is ready." -ForegroundColor DarkGray
    }
}

if (Test-Path -LiteralPath $cleanPortsScript) {
    Write-Host "Cleaning workspace ports 3030 and 5173..." -ForegroundColor DarkGray
    & $nodeExe $cleanPortsScript 3030 5173 | Out-Host
}

if ((Test-TcpPort -HostName "127.0.0.1" -Port 3030) -or (Test-TcpPort -HostName "127.0.0.1" -Port 5173)) {
    throw "Ports 3030 or 5173 are still occupied. Please run Stop-S4J-Workspace.bat and try again."
}

$launchCommand = "Set-Location -LiteralPath '$rootDir'; `$Host.UI.RawUI.WindowTitle = 'S4J Workspace Console'; $launchRuntimePrefix& '$npmCmd' run dev"
$process = Start-Process -FilePath "powershell.exe" `
    -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $launchCommand `
    -PassThru

Write-Host "Launcher console started (PID $($process.Id)). Waiting for services..." -ForegroundColor Cyan

$backendReady = Wait-ForPort -HostName "127.0.0.1" -Port 3030 -TimeoutSeconds 90
$frontendReady = Wait-ForPort -HostName "127.0.0.1" -Port 5173 -TimeoutSeconds 90

if (-not $backendReady -or -not $frontendReady) {
    throw "S4J did not finish starting within 90 seconds. Check the 'S4J Workspace Console' window for errors."
}

$demoUrl = "http://127.0.0.1:5173"
Start-Process $demoUrl | Out-Null

Write-Host ""
Write-Host "S4J workspace is ready." -ForegroundColor Green
Write-Host "Frontend: $demoUrl"
Write-Host "Backend:  http://127.0.0.1:3030"
Write-Host "To stop the workspace, double-click Stop-S4J-Workspace.bat." -ForegroundColor Yellow
