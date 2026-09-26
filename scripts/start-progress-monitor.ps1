<#
.SYNOPSIS
    Opens the progress monitor in a SEPARATE terminal window (Terminal 2).

.DESCRIPTION
    Keeps the primary terminal (Terminal 1) free for inspecting, editing,
    building and testing, while a second window shows a live progress dashboard.

    If a new window cannot be spawned (no GUI session, restricted host) the
    monitor is started as a background job instead, so progress reporting still
    works and the command never fails the calling script.

.EXAMPLE
    pwsh -File scripts/start-progress-monitor.ps1
#>
[CmdletBinding()]
param(
    [string] $LogFile = 'ai-refactor-progress.log',
    [int]    $RefreshMs = 1500
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$monitor = Join-Path $PSScriptRoot 'progress-monitor.ps1'

if (-not (Test-Path -LiteralPath $monitor)) {
    throw "Progress monitor not found at $monitor"
}

$shell = (Get-Command pwsh -ErrorAction SilentlyContinue)?.Source
if (-not $shell) { $shell = (Get-Command powershell -ErrorAction SilentlyContinue)?.Source }

$inner = "& '$monitor' -RefreshMs $RefreshMs"

try {
    if ($shell) {
        # -NoExit keeps the window alive if the monitor exits, so the user can
        # read the final frame instead of having it vanish.
        $proc = Start-Process -FilePath $shell `
            -ArgumentList @('-NoExit', '-NoProfile', '-Command', $inner) `
            -WorkingDirectory $root -PassThru -ErrorAction Stop
        Write-Host "Progress monitor started in a separate terminal (PID $($proc.Id))."
        Write-Host "  state: $LogFile"
        exit 0
    }
} catch {
    Write-Warning "Could not open a separate window ($($_.Exception.Message)); falling back to a background job."
}

# Headless fallback: same script, just not on its own screen.
$job = Start-Job -ScriptBlock $inner
Write-Host "Progress monitor started as background job $($job.Id) (no separate window available)."
