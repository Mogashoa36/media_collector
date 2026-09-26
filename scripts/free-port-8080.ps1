# ---------------------------------------------------------------------------
# Frees TCP port 8080 for the Media Collector Spring Boot backend.
#
# Port 8080 is held by the Windows service "PEMHTTPD-x64" - the Apache httpd
# that ships with EDB Postgres Enterprise Manager (C:\Program Files\edb\pem\...).
# It is NOT the PostgreSQL database server: the database is the separate
# "postgresql-x64-18" service listening on 5432, and Media Collector never
# talks to PEM. Stopping this service therefore does not affect the database.
#
# The service is left installed but set to Manual, so it can be started again
# with:  Start-Service PEMHTTPD-x64
#
# MUST be run from an elevated (Administrator) PowerShell prompt.
# ---------------------------------------------------------------------------

$ErrorActionPreference = 'Stop'
$resultPath = Join-Path $PSScriptRoot 'free-port-8080.result.txt'
$result = @()

try {
    $svc = Get-Service -Name 'PEMHTTPD-x64' -ErrorAction SilentlyContinue
    if ($null -eq $svc) {
        $result += 'PEMHTTPD-x64 is not installed. Nothing to do.'
    } else {
        $result += "Before: $($svc.Name) = $($svc.Status)"

        if ($svc.Status -ne 'Stopped') {
            Stop-Service -Name 'PEMHTTPD-x64' -Force
            $svc.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(30))
        }
        # Manual, not Disabled: the component stays intact and can be restarted.
        Set-Service -Name 'PEMHTTPD-x64' -StartupType Manual

        $svc = Get-Service -Name 'PEMHTTPD-x64'
        $result += "After:  $($svc.Name) = $($svc.Status) (startup: Manual)"
    }

    $listener = netstat -ano | Select-String '0\.0\.0\.0:8080\s+.*LISTENING'
    if ($listener) {
        $result += "Port 8080 is STILL LISTENING:`n$($listener -join "`n")"
        $result += 'RESULT: FAILED'
    } else {
        $result += 'Port 8080 is now free for Spring Boot.'
        $result += 'RESULT: SUCCESS'
    }

    $db = netstat -ano | Select-String '0\.0\.0\.0:5432\s+.*LISTENING'
    $result += if ($db) { 'PostgreSQL 5432 still listening (untouched).' } else { 'WARNING: PostgreSQL 5432 is not listening!' }
} catch {
    $result += "ERROR: $($_.Exception.Message)"
    $result += 'RESULT: FAILED'
}

$result | Set-Content -Path $resultPath -Encoding utf8
