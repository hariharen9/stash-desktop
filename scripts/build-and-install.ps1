<#
.SYNOPSIS
    Builds Stash Desktop from source and installs it over the existing Windows installation.
.EXAMPLE
    .\scripts\build-and-install.ps1
    .\scripts\build-and-install.ps1 -NoLaunch
    .\scripts\build-and-install.ps1 -Interactive
    .\scripts\build-and-install.ps1 -InstallDeps
#>
param(
    [switch]$InstallDeps,
    [switch]$Interactive,
    [switch]$NoLaunch
)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $RepoRoot

Write-Host "==> Stash Desktop: build & install from source" -ForegroundColor Cyan

# 1. Install JS dependencies if missing or requested
if ($InstallDeps -or -not (Test-Path "node_modules")) {
    Write-Host "==> Installing npm dependencies..." -ForegroundColor Yellow
    npm install
    if ($LASTEXITCODE -ne 0) { throw "npm install failed." }
}

# 2. Stop running Stash Desktop so files can be overwritten cleanly
$running = Get-Process -Name "stash-desktop" -ErrorAction SilentlyContinue
if ($running) {
    Write-Host "==> Stopping running Stash Desktop instance..." -ForegroundColor Yellow
    $running | Stop-Process -Force
    Start-Sleep -Seconds 1
}

# 3. Build Tauri release bundles
Write-Host "==> Building release bundle (this may take a few minutes on first run)..." -ForegroundColor Yellow
npm run desktop:build
if ($LASTEXITCODE -ne 0) { throw "npm run desktop:build failed." }

# 4. Find the newest NSIS installer (preferred) or MSI fallback
$NsisDir = Join-Path $RepoRoot "src-tauri\target\release\bundle\nsis"
$MsiDir  = Join-Path $RepoRoot "src-tauri\target\release\bundle\msi"

$installer = Get-ChildItem -Path $NsisDir -Filter "*-setup.exe" -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1

if ($installer) {
    Write-Host "==> Installing $($installer.Name)..." -ForegroundColor Green
    if ($Interactive) {
        Start-Process -FilePath $installer.FullName -Wait
    } else {
        # NSIS silent install overwrites the currently installed version in place
        Start-Process -FilePath $installer.FullName -ArgumentList "/S" -Wait
    }
} else {
    $msi = Get-ChildItem -Path $MsiDir -Filter "*.msi" -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
    if (-not $msi) {
        throw "No installer found in '$NsisDir' or '$MsiDir'."
    }
    Write-Host "==> Installing $($msi.Name)..." -ForegroundColor Green
    $msiArgs = if ($Interactive) { "/i `"$($msi.FullName)`"" } else { "/i `"$($msi.FullName)`" /qn /norestart" }
    Start-Process -FilePath "msiexec.exe" -ArgumentList $msiArgs -Wait
}

Write-Host "==> Done! Stash Desktop has been updated." -ForegroundColor Green

# 5. Relaunch the newly installed app unless -NoLaunch was passed
if (-not $NoLaunch) {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA "Stash Desktop\stash-desktop.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\Stash Desktop\stash-desktop.exe"),
        (Join-Path $env:ProgramFiles "Stash Desktop\stash-desktop.exe")
    )
    $exe = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($exe) {
        Write-Host "==> Launching $exe..." -ForegroundColor Cyan
        Start-Process -FilePath $exe
    } else {
        Write-Host "==> Could not find installed exe to relaunch; open Stash Desktop from the Start Menu." -ForegroundColor DarkYellow
    }
}
