#Requires -Version 5.1
<#
.SYNOPSIS
    Starts the Media Collector development environment (Spring Boot + Angular).

.DESCRIPTION
    Launches the Spring Boot backend and the Angular frontend, each in its own
    terminal window, then returns immediately so this window stays usable.

    Project layout below was taken from the actual project files, not assumed:

        Backend : <root>\collector\collector                 Spring Boot, port 8080
        Frontend: <root>\collector_front\collector_frontend  Angular,     port 8081

    The project root is resolved from this script's own location, so the script
    can be run from any current directory.

.PARAMETER InstallFrontend
    Force `npm install` in the frontend even if node_modules already exists.

.EXAMPLE
    .\run-dev.ps1
    Stop everything again with:  .\stop-dev.ps1

.NOTES
    The backend requires a running PostgreSQL on localhost:5432 (database
    "media_collector"). The frontend needs Node/npm on PATH.
#>
[CmdletBinding()]
param(
    [switch] $InstallFrontend
)

$ErrorActionPreference = 'Stop'

# ---------------------------------------------------------------------------
# Resolve the project root from THIS script's location (never the caller's cwd)
# so the launcher works from any directory.
# ---------------------------------------------------------------------------
$ProjectRoot = $PSScriptRoot

$BackendPath  = Join-Path $ProjectRoot 'collector\collector'
$FrontendPath = Join-Path $ProjectRoot 'collector_front\collector_frontend'

$BackendPort  = 8080
$FrontendPort = 8081

function Write-Step { param([string]$Message) Write-Host ''; Write-Host $Message -ForegroundColor Cyan }

Write-Host ''
Write-Host '========================================'
Write-Host ' Media Collector Development Environment'
Write-Host '========================================'
Write-Host ''
Write-Host "[INFO] Project root: $ProjectRoot"
Write-Host "[INFO] Backend:      $BackendPath  (port $BackendPort)"
Write-Host "[INFO] Frontend:     $FrontendPath  (port $FrontendPort)"
Write-Host ''

# ---------------------------------------------------------------------------
# Validate prerequisites. Maven is used through the project's Maven Wrapper,
# so a global Maven install is NOT required.
#
# Native tools such as `java -version` write their output to STDERR. With the
# script-wide $ErrorActionPreference = "Stop" that is treated as a terminating
# NativeCommandError, so the checks run with it relaxed to "Continue" and the
# previous value is restored afterwards.
# ---------------------------------------------------------------------------
$missing = @()
$previousErrorPreference = $ErrorActionPreference
$ErrorActionPreference = 'Continue'

if (Get-Command java -ErrorAction SilentlyContinue) {
    $javaLine = (java -version 2>&1 | Select-Object -First 1)
    if ($javaLine -match '"([\d._]+)"') { $javaVer = $matches[1] } else { $javaVer = 'unknown' }
    Write-Host ("[CHECK] Java ......... OK (v{0})" -f $javaVer)
} else {
    $missing += 'java'
    Write-Host '[CHECK] Java ......... MISSING' -ForegroundColor Red
}

if (Get-Command node -ErrorAction SilentlyContinue) {
    Write-Host ("[CHECK] Node ......... OK (v{0})" -f (node --version))
} else {
    $missing += 'node'
    Write-Host '[CHECK] Node ......... MISSING' -ForegroundColor Red
}

if (Get-Command npm -ErrorAction SilentlyContinue) {
    Write-Host ("[CHECK] npm .......... OK (v{0})" -f (npm --version))
} else {
    $missing += 'npm'
    Write-Host '[CHECK] npm .......... MISSING' -ForegroundColor Red
}

$ErrorActionPreference = $previousErrorPreference

$mvnwCmd = Join-Path $BackendPath 'mvnw.cmd'
if (Test-Path -LiteralPath $mvnwCmd) {
    Write-Host '[CHECK] Maven ........ OK (using project Maven Wrapper mvnw.cmd)'
} else {
    $missing += 'mvnw.cmd'
    Write-Host '[CHECK] Maven ........ MISSING (Maven Wrapper not found)' -ForegroundColor Red
}

if ($missing.Count -gt 0) {
    Write-Host ''
    Write-Host "[ERROR] Missing required tools: $($missing -join ', ')" -ForegroundColor Red
    Write-Host '        Install them (and ensure they are on PATH), then re-run.' -ForegroundColor Red
    exit 1
}

# ---------------------------------------------------------------------------
# Validate directories
# ---------------------------------------------------------------------------
if (-not (Test-Path -LiteralPath $BackendPath)) {
    Write-Host "[ERROR] Backend directory does not exist: $BackendPath" -ForegroundColor Red
    exit 1
}
if (-not (Test-Path -LiteralPath $FrontendPath)) {
    Write-Host "[ERROR] Frontend directory does not exist: $FrontendPath" -ForegroundColor Red
    exit 1
}

# ---------------------------------------------------------------------------
# Frontend dependencies. node_modules is required before `npm start` can run.
# ---------------------------------------------------------------------------
$nodeModules = Join-Path $FrontendPath 'node_modules'
if ($InstallFrontend -or -not (Test-Path -LiteralPath $nodeModules)) {
    Write-Step '[INFO] Installing frontend dependencies (npm install)...'
    Push-Location $FrontendPath
    # npm writes warnings/notices to STDERR; relax the error preference so those
    # are not treated as terminating errors under the script-wide "Stop".
    $previousErrorPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        npm install
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[ERROR] npm install failed with exit code $LASTEXITCODE." -ForegroundColor Red
            exit 1
        }
    } finally {
        $ErrorActionPreference = $previousErrorPreference
        Pop-Location
    }
} else {
    Write-Host '[CHECK] Frontend deps  OK (node_modules present)'
}

# ---------------------------------------------------------------------------
# Warn (but do not block) if a dev port is already occupied.
# ---------------------------------------------------------------------------
foreach ($p in @($BackendPort, $FrontendPort)) {
    $inUse = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue
    if ($inUse) {
        Write-Host ("[WARN] Port {0} is already in use. Free it or run .\stop-dev.ps1 first." -f $p) -ForegroundColor Yellow
    }
}

# ---------------------------------------------------------------------------
# Start backend and frontend, each in its own terminal window.
#
# -WorkingDirectory is set on Start-Process, which handles paths containing
# spaces (this project lives under "Media Collector") correctly, so the inner
# command only needs the relative launcher command.
#
# -ArgumentList is passed as a single pre-quoted string so that PowerShell 5.1
# and 7.x both hand the whole -Command value to the child unchanged.
# ---------------------------------------------------------------------------
$backendArgs  = '-NoExit -NoProfile -Command "$Host.UI.RawUI.WindowTitle = ''Media Collector - Backend''; $env:SPRING_PROFILES_ACTIVE = ''dev''; .\mvnw.cmd spring-boot:run"'
$frontendArgs = '-NoExit -NoProfile -Command "$Host.UI.RawUI.WindowTitle = ''Media Collector - Frontend''; npm start"'

Write-Step '[START] Starting Spring Boot backend (new window)...'
Start-Process -FilePath 'powershell.exe' -WorkingDirectory $BackendPath -ArgumentList $backendArgs

Write-Step '[START] Starting Angular frontend (new window)...'
Start-Process -FilePath 'powershell.exe' -WorkingDirectory $FrontendPath -ArgumentList $frontendArgs

Write-Host ''
Write-Host '========================================'
Write-Host ' Development environment started.'
Write-Host '========================================'
Write-Host " Backend : http://localhost:$BackendPort/api"
Write-Host " Frontend: http://localhost:$FrontendPort"
Write-Host ''
Write-Host ' Two terminal windows were opened: "Media Collector - Backend" and'
Write-Host ' "Media Collector - Frontend". The backend can take ~30s on first start.'
Write-Host ' Stop everything with:  .\stop-dev.ps1'
Write-Host ''

