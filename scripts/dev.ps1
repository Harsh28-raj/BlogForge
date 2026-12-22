<#
.SYNOPSIS
  Sets up and starts the BlogForge API and web app for local development.

.DESCRIPTION
  First run: creates backend\.venv, installs dependencies, and copies each
  .env.example to .env. Later runs reinstall only when a dependency file changed.
  With no keys in backend\.env the API runs in demo mode.
  Press Ctrl+C to stop both apps.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\dev.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 -SetupOnly
#>
[CmdletBinding()]
param(
    [switch]$SetupOnly,
    [switch]$BackendOnly,
    [switch]$FrontendOnly
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'
$venvPython = Join-Path $backend '.venv\Scripts\python.exe'
$runBackend = -not $FrontendOnly
$runFrontend = -not $BackendOnly

if ($BackendOnly -and $FrontendOnly) { throw 'Choose -BackendOnly or -FrontendOnly, not both.' }

function Write-Step([string]$Text) { Write-Host "==> $Text" -ForegroundColor Cyan }

function Assert-LastExit([string]$What) {
    if ($LASTEXITCODE -ne 0) { throw "$What failed with exit code $LASTEXITCODE." }
}

# True when $Source changed since the last Save-Stamp.
function Test-Stale([string]$Source, [string]$Stamp) {
    if (-not (Test-Path $Stamp)) { return $true }
    return (Get-FileHash $Source).Hash -ne (Get-Content $Stamp -Raw).Trim()
}

function Save-Stamp([string]$Source, [string]$Stamp) {
    Set-Content -Path $Stamp -Value (Get-FileHash $Source).Hash -Encoding ascii
}

function New-Venv {
    if (Get-Command uv -ErrorAction SilentlyContinue) {
        & uv venv --seed --python 3.12 (Join-Path $backend '.venv')
        Assert-LastExit 'Creating the virtual environment'
        return
    }
    if (Get-Command py -ErrorAction SilentlyContinue) {
        & py -3.12 -m venv (Join-Path $backend '.venv')
        if ($LASTEXITCODE -eq 0) { return }
    }
    throw 'Python 3.12 was not found. Install it from https://www.python.org/downloads/ and run this script again.'
}

function Copy-EnvFile([string]$Dir) {
    $example = Join-Path $Dir '.env.example'
    $target = Join-Path $Dir '.env'
    if ((Test-Path $example) -and -not (Test-Path $target)) {
        Copy-Item $example $target
        Write-Step "Created $target"
    }
}

function Test-PortBusy([int]$Port) {
    return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

# Setup ---------------------------------------------------------------------

if ($runBackend) {
    if (-not (Test-Path $venvPython)) {
        Write-Step 'Creating backend\.venv with Python 3.12'
        New-Venv
    }
    $devReqs = Join-Path $backend 'requirements-dev.txt'
    $reqs = Join-Path $backend 'requirements.txt'
    $devStamp = Join-Path $backend '.venv\.dev-requirements.hash'
    $stamp = Join-Path $backend '.venv\.requirements.hash'
    if ((Test-Stale $devReqs $devStamp) -or (Test-Stale $reqs $stamp)) {
        Write-Step 'Installing backend dependencies'
        Push-Location $backend
        try {
            & $venvPython -m pip install --disable-pip-version-check -r requirements.txt -r requirements-dev.txt
            Assert-LastExit 'pip install'
        } finally { Pop-Location }
        Save-Stamp $devReqs $devStamp
        Save-Stamp $reqs $stamp
    }
    Copy-EnvFile $backend
}

if ($runFrontend) {
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
        throw 'Node.js was not found. Install the LTS version from https://nodejs.org and run this script again.'
    }
    # Keep in step with "engines" in frontend/package.json.
    $node = [version]((& node --version).TrimStart('v'))
    $nodeOk = ($node.Major -eq 22 -and $node -ge [version]'22.22.2') -or
              ($node.Major -eq 24 -and $node -ge [version]'24.15.0') -or ($node.Major -ge 26)
    if (-not $nodeOk) {
        throw "Node.js $node is not supported. Install the current LTS version from https://nodejs.org."
    }
    $lock = Join-Path $frontend 'package-lock.json'
    $lockStamp = Join-Path $frontend 'node_modules\.package-lock.hash'
    if (Test-Stale $lock $lockStamp) {
        Write-Step 'Installing frontend dependencies'
        Push-Location $frontend
        try {
            & npm.cmd ci
            Assert-LastExit 'npm ci'
        } finally { Pop-Location }
        Save-Stamp $lock $lockStamp
    }
    Copy-EnvFile $frontend
}

if ($SetupOnly) {
    Write-Step 'Setup finished. Run scripts\dev.ps1 again without -SetupOnly to start.'
    return
}

# Run -----------------------------------------------------------------------

if ($runBackend -and (Test-PortBusy 8000)) { throw 'Port 8000 is already in use. Stop that program first.' }
if ($runFrontend -and (Test-PortBusy 5173)) { throw 'Port 5173 is already in use. Stop that program first.' }

$processes = @()
try {
    if ($runBackend) {
        Write-Step 'API:     http://localhost:8000/api/v1/health   (reference: http://localhost:8000/docs)'
        $processes += Start-Process -FilePath $venvPython -WorkingDirectory $backend -NoNewWindow -PassThru `
            -ArgumentList '-m', 'uvicorn', 'app.main:app', '--reload', '--reload-dir', 'app', '--port', '8000', '--no-proxy-headers'
    }
    if ($runFrontend) {
        Write-Step 'Web app: http://localhost:5173'
        $processes += Start-Process -FilePath 'npm.cmd' -WorkingDirectory $frontend -NoNewWindow -PassThru `
            -ArgumentList 'run', 'dev', '--', '--port', '5173', '--strictPort'
    }
    Write-Step 'Press Ctrl+C to stop.'
    while (-not ($processes | Where-Object { $_.HasExited })) { Start-Sleep -Milliseconds 500 }
    Write-Warning 'One of the apps stopped. Shutting down the other.'
} finally {
    # npm and uvicorn --reload both start child processes, so end each whole tree.
    foreach ($p in $processes) {
        if (-not $p.HasExited) { & taskkill.exe /PID $p.Id /T /F 2>$null | Out-Null }
    }
}
