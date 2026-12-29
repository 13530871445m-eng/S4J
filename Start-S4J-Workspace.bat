@echo off
setlocal
set "ROOT_DIR=%~dp0"
if exist "%ROOT_DIR%dist\index.html" if exist "%ROOT_DIR%_runtime\node\node.exe" (
  powershell.exe -ExecutionPolicy Bypass -File "%ROOT_DIR%scripts\start-release.ps1"
) else (
  powershell.exe -ExecutionPolicy Bypass -File "%ROOT_DIR%scripts\launch-workspace.ps1"
)
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" (
  echo.
  echo S4J workspace startup failed. Exit code: %EXIT_CODE%
  echo Press any key to close this window.
  pause >nul
)
endlocal
