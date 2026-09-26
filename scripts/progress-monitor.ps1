<#
.SYNOPSIS
    Terminal 2 - live implementation progress dashboard for Media Collector.

.DESCRIPTION
    Renders the current phase checklist plus a rolling tail of the append-only
    progress log. Intended to run in its OWN terminal window, opened by
    scripts/start-progress-monitor.ps1, while the primary terminal does the
    inspecting, editing, building and testing.

    This script only READS. All updates go through scripts/progress.ps1 so that
    the log stays append-only and the checklist stays a single source of truth.

.EXAMPLE
    pwsh -File scripts/progress-monitor.ps1
    pwsh -File scripts/progress-monitor.ps1 -Once      # render one frame and exit
#>
[CmdletBinding()]
param(
    [string] $StateFile = '.videovault-progress.json',
    [string] $LogFile   = 'ai-refactor-progress.log',
    [int]    $RefreshMs = 1500,
    [int]    $TailLines = 12,
    [switch] $Once
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$statePath = Join-Path $root $StateFile
$logPath   = Join-Path $root $LogFile

# ASCII glyphs on purpose: the dashboard is also captured to a file by CI and by
# the reader piping it around, and the Unicode box-drawing characters did not
# survive that redirect. Five plain characters always render.
$mark = @{
    pending  = ' '   # [ ]
    running  = '~'   # [~] in flight
    done     = 'x'   # [x] implemented by me
    verified = 'v'   # [v] implemented earlier, verified now
    failed   = '!'   # [!]
    skipped  = '-'   # [-]
}

function Get-State {
    # A half-written JSON file (the updater writes atomically, but a crash or an
    # external editor could still leave a broken one) must not kill the monitor.
    # Falling back to an empty list keeps the dashboard alive and self-explanatory.
    if (-not (Test-Path -LiteralPath $statePath)) { return $null }
    try { return Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json }
    catch { return $null }
}

function Format-Bar {
    param([int] $Percent, [int] $Width = 34)
    $filled = [math]::Round(($Percent / 100.0) * $Width)
    if ($filled -lt 0) { $filled = 0 }
    if ($filled -gt $Width) { $filled = $Width }
    return ('[' + ('#' * $filled) + ('.' * ($Width - $filled)) + ']')
}

function Write-Frame {
    $state = Get-State
    if ($null -eq $state) {
        Write-Host ''
        Write-Host '  Progress monitor - waiting for state file...' -ForegroundColor Yellow
        Write-Host "  $($statePath)" -ForegroundColor DarkGray
        return
    }

    $items = @($state.items)
    # Done / verified / skipped count as resolved; a failed item is NOT complete
    # work, so it stays unresolved - the bar must not show 100% over a failure.
    $resolved = @($items | Where-Object { $mark[$_.status] -ne $mark['pending'] -and $_.status -ne 'running' -and $_.status -ne 'failed' }).Count
    $percent  = if ($items.Count) { [math]::Round(($resolved / $items.Count) * 100) } else { 0 }

    $width = 96
    Write-Host ''
    Write-Host ('  ' + ('=' * $width)) -ForegroundColor DarkCyan
    Write-Host ('  ' + $state.title) -ForegroundColor Cyan
    Write-Host ('  ' + ('=' * $width)) -ForegroundColor DarkCyan
    Write-Host ''
    Write-Host ('  ' + (Format-Bar $percent) + "  $percent%  ($resolved/$($items.Count) resolved)") -ForegroundColor Green
    Write-Host ''

    $index = 0
    foreach ($item in $items) {
        $index++
        $glyph = if ($mark.ContainsKey($item.status)) { $mark[$item.status] } else { $mark['pending'] }
        $colour = switch ($item.status) {
            'done'     { 'Green' }
            'verified' { 'Green' }
            'running'  { 'Yellow' }
            'failed'   { 'Red' }
            'skipped'  { 'DarkGray' }
            default    { 'Gray' }
        }
        $label = '[{0}] {1,2}. {2}' -f $glyph, $index, $item.label
        Write-Host ('  ' + $label) -ForegroundColor $colour
        if ($item.note) {
            Write-Host ('         -> ' + $item.note) -ForegroundColor DarkGray
        }
    }

    Write-Host ''
    Write-Host ('  ' + ('-' * $width)) -ForegroundColor DarkCyan
    Write-Host '  Activity log (append-only)' -ForegroundColor Cyan
    Write-Host ('  ' + ('-' * $width)) -ForegroundColor DarkCyan
    if (Test-Path -LiteralPath $logPath) {
        $tail = Get-Content -LiteralPath $logPath -Tail $TailLines -ErrorAction SilentlyContinue
        foreach ($line in $tail) { Write-Host ('  ' + $line) -ForegroundColor DarkGray }
    } else {
        Write-Host '  (no log yet)' -ForegroundColor DarkGray
    }
    Write-Host ''
    Write-Host '  Ctrl+C to close this monitor.' -ForegroundColor DarkGray
    Write-Host ('  Updated ' + (Get-Date -Format 'HH:mm:ss')) -ForegroundColor DarkGray
}

if ($Once) { Write-Frame; return }

# Clear between frames so the dashboard reads as a live view, not a scrollback.
$Host.UI.RawUI.WindowSize = New-Object Management.Automation.Host.Size(112, ($itemsMax = 46))
while ($true) {
    Write-Host "`e[2J`e[H" -NoNewline
    Write-Frame
    Start-Sleep -Milliseconds ([math]::Max(300, $RefreshMs))
}
