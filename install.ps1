<#
.SYNOPSIS
  Install or update Stash Desktop from the latest GitHub Release.

.DESCRIPTION
  Downloads the latest release of hariharen9/stash-desktop from GitHub Releases
  and installs or updates it on Windows. Works as a one-liner:

    irm https://raw.githubusercontent.com/hariharen9/stash-desktop/main/install.ps1 | iex

  Or with options:
    .\install.ps1 -Version v0.4.0
    .\install.ps1 -Portable
    .\install.ps1 -Interactive
    .\install.ps1 -DryRun
#>
[CmdletBinding()]
param(
  [string]$Version = "",
  [switch]$Portable,
  [switch]$Interactive,
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$Repo = "hariharen9/stash-desktop"
$AppName = "Stash Desktop"

function Write-Info([string]$msg) { Write-Host "==> $msg" -ForegroundColor Cyan }
function Write-Ok([string]$msg)   { Write-Host "✓ $msg" -ForegroundColor Green }
function Write-Warn([string]$msg) { Write-Host "! $msg" -ForegroundColor Yellow }

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
} catch {
  # Already on TLS 1.2+ in newer PowerShell/.NET
}

$headers = @{ "User-Agent" = "stash-desktop-installer" }
$apiUrl = if ($Version) {
  $tag = if ($Version.StartsWith("v")) { $Version } else { "v$Version" }
  "https://api.github.com/repos/$Repo/releases/tags/$tag"
} else {
  "https://api.github.com/repos/$Repo/releases/latest"
}

Write-Info "Fetching release metadata from $Repo..."
$release = Invoke-RestMethod -Uri $apiUrl -Headers $headers -UseBasicParsing
$tagName = $release.tag_name
if (-not $tagName) {
  throw "Could not determine release version from GitHub API."
}
Write-Info "Found release $tagName"

$asset = if ($Portable) {
  $release.assets | Where-Object { $_.name -match 'x64-portable\.exe$' } | Select-Object -First 1
} else {
  $release.assets | Where-Object { $_.name -match 'x64-setup\.exe$' } | Select-Object -First 1
}

if (-not $asset -and -not $Portable) {
  Write-Warn "NSIS setup installer not found, falling back to MSI..."
  $asset = $release.assets | Where-Object { $_.name -match 'x64_.*\.msi$' } | Select-Object -First 1
}

if (-not $asset) {
  throw "No matching Windows asset found in release $tagName."
}

$downloadUrl = $asset.browser_download_url
$fileName = $asset.name
$sizeMb = [Math]::Round($asset.size / 1MB, 1)
Write-Info "Selected asset: $fileName ($sizeMb MB)"

if ($DryRun) {
  Write-Ok "Dry run complete. Would download: $downloadUrl"
  return
}

# Stop running instance so update can overwrite cleanly
$running = Get-Process -ErrorAction SilentlyContinue | Where-Object {
  $_.ProcessName -match '^stash[-_ ]?desktop$'
}
if ($running) {
  Write-Info "Stopping running $AppName process(es)..."
  $running | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 800
}

$tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("stash-install-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tempDir -Force | Out-Null

try {
  $outFile = Join-Path $tempDir $fileName
  Write-Info "Downloading $fileName..."
  Invoke-WebRequest -Uri $downloadUrl -OutFile $outFile -Headers $headers -UseBasicParsing
  Write-Ok "Downloaded to $outFile"

  if ($Portable) {
    $destDir = Join-Path $env:LOCALAPPDATA $AppName
    New-Item -ItemType Directory -Path $destDir -Force | Out-Null
    $destExe = Join-Path $destDir "$AppName.exe"
    Copy-Item -Path $outFile -Destination $destExe -Force
    Write-Ok "Installed portable $AppName $tagName to:"
    Write-Host "  $destExe"
  } elseif ($fileName -like "*.msi") {
    Write-Info "Running MSI installer..."
    $msiArgs = if ($Interactive) { @("/i", "`"$outFile`"") } else { @("/i", "`"$outFile`"", "/qn", "/norestart") }
    $proc = Start-Process -FilePath "msiexec.exe" -ArgumentList $msiArgs -Wait -PassThru
    if ($proc.ExitCode -ne 0) {
      throw "MSI installer exited with code $($proc.ExitCode)."
    }
    Write-Ok "Installed $AppName $tagName."
  } else {
    Write-Info "Running setup installer..."
    $setupArgs = if ($Interactive) { @() } else { @("/S") }
    $proc = if ($setupArgs.Count -gt 0) {
      Start-Process -FilePath $outFile -ArgumentList $setupArgs -Wait -PassThru
    } else {
      Start-Process -FilePath $outFile -Wait -PassThru
    }
    if ($proc.ExitCode -ne 0) {
      throw "Setup installer exited with code $($proc.ExitCode)."
    }
    Write-Ok "Installed $AppName $tagName."
  }

  # Offer launch hint
  $installedCandidates = @(
    (Join-Path $env:LOCALAPPDATA "$AppName\$AppName.exe"),
    (Join-Path $env:LOCALAPPDATA "Programs\$AppName\$AppName.exe"),
    (Join-Path $env:ProgramFiles "$AppName\$AppName.exe")
  )
  $foundExe = $installedCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($foundExe) {
    Write-Host "Launch with: & `"$foundExe`"" -ForegroundColor DarkGray
  }
} finally {
  if (Test-Path $tempDir) {
    Remove-Item -Path $tempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
