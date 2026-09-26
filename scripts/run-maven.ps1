<#
.SYNOPSIS
    Runs the Maven build detached and writes the full output to a log file.

.DESCRIPTION
    Terminal 1 stays usable while Maven runs. The wrapper is started as a hidden
    process and this script returns immediately; poll the log file for the result
    rather than waiting on the console.

.PARAMETER Test
    Optional -Dtest filter, e.g. 'TitleGroupingTest'. Omit to run the whole suite.

.PARAMETER Log
    Log file to write, relative to the repository root.

.PARAMETER Marker
    File created once the build finishes. Its presence means the log is complete,
    which is more reliable than guessing from the log's length.

.EXAMPLE
    pwsh -File scripts/run-maven.ps1 -Test TitleGroupingTest -Log _t.txt -Marker _t.done
#>
[CmdletBinding()]
param(
    [string] $Test,
    [string] $Log = '_maven.log',
    [string] $Marker = '_maven.done',
    [switch] $Offline
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$projectDir = Join-Path $root 'collector\collector'
$logPath = Join-Path $root $Log
$markerPath = Join-Path $root $Marker

Remove-Item -LiteralPath $logPath, $markerPath -ErrorAction SilentlyContinue

$args = @('.\mvnw.cmd')
if ($Offline) { $args += '-o' }
$args += @('test')
if ($Test) { $args += @("-Dtest=$Test", '-DfailIfNoSpecifiedTests=false') }

$command = ($args -join ' ') + " > `"$logPath`" 2>&1" + " & echo done > `"$markerPath`""

$process = Start-Process -FilePath 'cmd.exe' `
    -ArgumentList '/c', $command `
    -WorkingDirectory $projectDir `
    -WindowStyle Hidden -PassThru

Write-Host "maven started: pid=$($process.Id) log=$Log marker=$Marker"
