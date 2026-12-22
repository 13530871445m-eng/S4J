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
$launchRuntimePrefix = ""

function Test-TcpPort {
    param(
        [string]$HostName,
        [int]$Port,
        [int]$TimeoutMs = 200
    )

    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $async = $client.BeginConnect($HostName, $Port, $null, $null)
        $connected = $async.AsyncWaitHandle.WaitOne($TimeoutMs)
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

function Wait-ForPorts {
    param(
        [string]$HostName,
        [int[]]$Ports,
        [int]$TimeoutSeconds
    )

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $ready = @{}
    foreach ($p in $Ports) { $ready[$p] = $false }

    while ((Get-Date) -lt $deadline) {
        $allReady = $true
        foreach ($p in $Ports) {
            if (-not $ready[$p]) {
                if (Test-TcpPort -HostName $HostName -Port $p -TimeoutMs 180) {
                    $ready[$p] = $true
                } else {
                    $allReady = $false
                }
            }
        }
        if ($allReady) {
            return $true
        }
        Start-Sleep -Milliseconds 120
    }

    return $false
}

function Start-PythonCheckAsync {
    param(
        [string]$PythonExe,
        [string]$CheckScript
    )

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $PythonExe
    $psi.Arguments = "`"$CheckScript`""
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $proc = New-Object System.Diagnostics.Process
    $proc.StartInfo = $psi
    $null = $proc.Start()
    return $proc
}

if (-not (Test-Path -LiteralPath $startupScript)) {
    throw "Missing startup entry: $startupScript"
}

if (-not (Test-Path -LiteralPath $nodeModulesDir)) {
    throw "Missing node_modules. Run 'npm install' before using the one-click launcher."
}

if ((Test-Path -LiteralPath $bundledNodeExe) -and (Test-Path -LiteralPath $bundledNpmCmd)) {
    $nodeExe = $bundledNodeExe
    $launchRuntimePrefix = "`$env:Path = '$bundledRuntimeDir;' + `$env:Path; "
} else {
    try {
        $null = Get-Command node -ErrorAction Stop
    } catch {
        throw "Node.js 22 and npm are required. Please install them or open the project in the prepared environment."
    }
}

# 并行执行 Python 依赖检查，不阻塞 Node/Vite 启动，同时保留缺失依赖的降级提示。
$pythonCheckProc = $null
if (-not (Test-Path -LiteralPath $bundledPythonExe)) {
    Write-Host "Warning: bundled Python runtime is missing. The workspace will continue and may fallback to local basic mode." -ForegroundColor Yellow
} elseif (-not (Test-Path -LiteralPath $pythonCheckScript)) {
    Write-Host "Warning: Python dependency check script is missing. The workspace will continue and may fallback to local basic mode." -ForegroundColor Yellow
} else {
    $env:S4J_PYTHON_PATH = $bundledPythonExe
    Write-Host "Checking bundled Python runtime in parallel..." -ForegroundColor DarkGray
    $pythonCheckProc = Start-PythonCheckAsync -PythonExe $bundledPythonExe -CheckScript $pythonCheckScript
}

try {
    # 仅在端口被占用时才调用清理脚本，空闲时直接跳过子进程启动开销。
    $port3030Busy = Test-TcpPort -HostName "127.0.0.1" -Port 3030 -TimeoutMs 150
    $port5173Busy = Test-TcpPort -HostName "127.0.0.1" -Port 5173 -TimeoutMs 150
    if (($port3030Busy -or $port5173Busy) -and (Test-Path -LiteralPath $cleanPortsScript)) {
        Write-Host "Cleaning workspace ports 3030 and 5173..." -ForegroundColor DarkGray
        & $nodeExe $cleanPortsScript 3030 5173 | Out-Host
        $port3030Busy = Test-TcpPort -HostName "127.0.0.1" -Port 3030 -TimeoutMs 150
        $port5173Busy = Test-TcpPort -HostName "127.0.0.1" -Port 5173 -TimeoutMs 150
    }

    if ($port3030Busy -or $port5173Busy) {
        throw "Ports 3030 or 5173 are still occupied. Please run Stop-S4J-Workspace.bat and try again."
    }

    # 直接用 node 启动 dev-all.js（跳过 npm.cmd 包装层），并设置 S4J_SKIP_CLEAN_PORTS=1 避免重复清理端口。
    $launchCommand = "Set-Location -LiteralPath '$rootDir'; `$Host.UI.RawUI.WindowTitle = 'S4J Workspace Console'; `$env:S4J_SKIP_CLEAN_PORTS = '1'; $launchRuntimePrefix& '$nodeExe' '$startupScript'"
    $process = Start-Process -FilePath "powershell.exe" `
        -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $launchCommand `
        -PassThru

    Write-Host "Launcher console started (PID $($process.Id)). Waiting for services..." -ForegroundColor Cyan

    $servicesReady = Wait-ForPorts -HostName "127.0.0.1" -Ports @(3030, 5173) -TimeoutSeconds 90

    if ($pythonCheckProc) {
        if ($pythonCheckProc.WaitForExit(3000)) {
            $stdout = $pythonCheckProc.StandardOutput.ReadToEnd()
            $stderr = $pythonCheckProc.StandardError.ReadToEnd()
            $combined = ($stdout + [Environment]::NewLine + $stderr).Trim()
            if ($combined) {
                $combined | Out-Host
            }
            if ($pythonCheckProc.ExitCode -ne 0) {
                Write-Host "Warning: bundled Python runtime check failed. The workspace will continue and may fallback to local basic mode." -ForegroundColor Yellow
            } elseif ($combined -match '\[WARN\]') {
                Write-Host "Warning: bundled Python runtime is incomplete. Advanced algorithms may fallback to local basic mode." -ForegroundColor Yellow
            } else {
                Write-Host "Bundled Python runtime is ready." -ForegroundColor DarkGray
            }
        } else {
            Write-Host "Bundled Python runtime check is still finishing in background." -ForegroundColor DarkGray
        }
    }

    if (-not $servicesReady) {
        throw "S4J did not finish starting within 90 seconds. Check the 'S4J Workspace Console' window for errors."
    }
} finally {
    if ($pythonCheckProc) {
        $pythonCheckProc.Dispose()
    }
}

$demoUrl = "http://127.0.0.1:5173"
Start-Process $demoUrl | Out-Null

Write-Host ""
Write-Host "S4J workspace is ready." -ForegroundColor Green
Write-Host "Frontend: $demoUrl"
Write-Host "Backend:  http://127.0.0.1:3030"
Write-Host "To stop the workspace, double-click Stop-S4J-Workspace.bat." -ForegroundColor Yellow
