#Requires -Version 5.1
<#
.SYNOPSIS
    Stops the Media Collector development environment started by run-dev.ps1.

.DESCRIPTION
    Only processes listening on the two development ports (backend 8080 and
    frontend 8081) are terminated. Unrelated Java/Node/npm/Angular processes
    belonging to other applications are left untouched, because the port owner
    is resolved from the actual TCP listener rather than by process name.

.EXAMPLE
    .\stop-dev.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

# Ports match run-dev.ps1: Spring Boot backend (8080) and Angular (8081).
$DevPorts = @(8080, 8081)

Write-Host ''
Write-Host '========================================'
Write-Host ' Stopping Media Collector dev environment'
Write-Host '========================================'
Write-Host ''

$stoppedAny = $false

foreach ($port in $DevPorts) {
    $connections = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    $owningPids = $connections |
        Select-Object -ExpandProperty OwningProcess -Unique |
        Where-Object { $_ -and $_ -ne 0 }

    if (-not $owningPids) {
        Write-Host ("[INFO] Nothing is listening on port {0}." -f $port)
        continue
    }

    foreach ($procId in $owningPids) {
        $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
        $procName = if ($proc) { $proc.ProcessName } else { 'unknown' }

        # /T also ends child processes (e.g. the mvnw/java tree or the ng tree).
        $result = & taskkill.exe /PID $procId /T /F 2>&1
        if ($LASTEXITCODE -eq 0) {
            Write-Host ("[STOP] Port {0}: stopped PID {1} ({2})." -f $port, $procId, $procName) -ForegroundColor Green
            $stoppedAny = $true
        } else {
            Write-Host ("[WARN] Port {0}: could not stop PID {1} ({2}). Try running this script as Administrator." -f $port, $procId, $procName) -ForegroundColor Yellow
        }
    }
}

Write-Host ''
if ($stoppedAny) {
    Write-Host 'Done. Development environment stopped.'
} else {
    Write-Host 'Nothing was running on ports 8080 or 8081.'
}
Write-Host ''
