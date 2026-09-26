<#
.SYNOPSIS
    Updates one item in the VideoVault progress checklist and appends a line to
    the append-only progress log.

.DESCRIPTION
    Terminal 1 (implementation) calls this to report progress; Terminal 2
    (progress-monitor.ps1) only reads the two files this writes.

    The checklist is written atomically (temp file + move) because the monitor
    polls it continuously and a partially written JSON file would make the
    dashboard blink out.

.EXAMPLE
    pwsh -File scripts/progress.ps1 -Id group -Status running -Note "Designing matcher"
    pwsh -File scripts/progress.ps1 -Id btest -Status done -Note "52/52 PASS"
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)] [string] $Id,
    [Parameter(Mandatory = $true)]
    [ValidateSet('pending', 'running', 'done', 'verified', 'failed', 'skipped')]
    [string] $Status,
    [string] $Note,
    [string] $StateFile = '.videovault-progress.json',
    [string] $LogFile   = 'ai-refactor-progress.log'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$statePath = Join-Path $root $StateFile
$logPath   = Join-Path $root $LogFile

$state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
$item = @($state.items) | Where-Object { $_.id -eq $Id } | Select-Object -First 1

if ($null -eq $item) {
    throw "Unknown progress id '$Id'. Valid ids: $(@($state.items).id -join ', ')"
}

$item.status = $Status
if ($PSBoundParameters.ContainsKey('Note')) { $item.note = $Note }

$tmp = "$statePath.tmp"
# Depth 10 so the nested items/label/note survive the round trip.
$state | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $tmp -Encoding UTF8
Move-Item -LiteralPath $tmp -Destination $statePath -Force

# Append-only: Add-Content never truncates, so the log keeps the full history of
# every session that has reported progress.
$stamp = (Get-Date).ToString('HH:mm:ss')
# Append-only: Add-Content never truncates, so the log keeps the full history of
# every session that has reported progress.
Add-Content -LiteralPath $logPath -Encoding UTF8 -Value "[$stamp] [$($item.tag)] $($Status.ToUpper()) - $Note"

Write-Host "progress: $($item.tag) -> $Status"
