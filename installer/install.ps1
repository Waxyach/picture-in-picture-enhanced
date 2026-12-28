<#
.SYNOPSIS
  Installs or uninstalls Picture-in-Picture Enhanced (Firefox Native PiP Mod)
  directly into Firefox on Windows.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\installer\install.ps1
  powershell -ExecutionPolicy Bypass -File .\installer\install.ps1 -Uninstall
  powershell -ExecutionPolicy Bypass -File .\installer\install.ps1 -FirefoxDir "C:\Program Files\Zen Browser"
#>
[CmdletBinding()]
param(
  [string]$FirefoxDir,
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'

# Auto-elevate to Administrator if writing to Program Files
$isAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator
)
if (-not $isAdmin) {
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
  if ($FirefoxDir) { $argList += @('-FirefoxDir', "`"$FirefoxDir`"") }
  if ($Uninstall) { $argList += '-Uninstall' }
  Start-Process -FilePath 'powershell.exe' -ArgumentList $argList -Verb RunAs -Wait
  exit $LASTEXITCODE
}

function Find-FirefoxInstallDir {
  $candidates = @(
    "$env:ProgramFiles\Mozilla Firefox",
    "${env:ProgramFiles(x86)}\Mozilla Firefox",
    "$env:ProgramFiles\Firefox Developer Edition",
    "$env:ProgramFiles\Firefox Nightly",
    "$env:ProgramFiles\Zen Browser",
    "$env:ProgramFiles\Ablaze Floorp",
    "$env:ProgramFiles\LibreWolf"
  )
  foreach ($dir in $candidates) {
    if ($dir -and (Test-Path (Join-Path $dir 'omni.ja'))) {
      return $dir
    }
  }
  return $null
}

function Clear-FirefoxStartupCache {
  $profileRoots = @(
    (Join-Path $env:LOCALAPPDATA 'Mozilla\Firefox\Profiles'),
    (Join-Path $env:LOCALAPPDATA 'zen\Profiles'),
    (Join-Path $env:LOCALAPPDATA 'Floorp\Profiles'),
    (Join-Path $env:LOCALAPPDATA 'LibreWolf\Profiles'),
    (Join-Path $env:LOCALAPPDATA 'Waterfox\Profiles')
  )
  foreach ($localRoot in $profileRoots) {
    if (-not (Test-Path $localRoot)) { continue }
    Get-ChildItem -Path $localRoot -Directory -ErrorAction SilentlyContinue | ForEach-Object {
      $cache = Join-Path $_.FullName 'startupCache'
      if (Test-Path $cache) {
        Remove-Item -Path $cache -Recurse -Force -ErrorAction SilentlyContinue
      }
    }
  }
}

$targetDir = if ($FirefoxDir) { $FirefoxDir } else { Find-FirefoxInstallDir }
if (-not $targetDir -or -not (Test-Path $targetDir)) {
  throw 'Firefox installation directory not found. Pass -FirefoxDir "C:\Path\To\Firefox".'
}

$scriptRoot = Split-Path -Parent $PSCommandPath
$distDir = Join-Path (Split-Path -Parent $scriptRoot) 'dist'
if (-not (Test-Path (Join-Path $distDir 'pip-enhanced.cfg'))) {
  # Support running from an extracted release archive where files sit next to install.ps1
  $distDir = $scriptRoot
}

$prefDest = Join-Path $targetDir 'defaults\pref\pip-enhanced-prefs.js'
$cfgDest = Join-Path $targetDir 'pip-enhanced.cfg'
$modDest = Join-Path $targetDir 'pip-enhanced'

if ($Uninstall) {
  foreach ($p in @($prefDest, $cfgDest, $modDest)) {
    if (Test-Path $p) {
      Remove-Item -Path $p -Recurse -Force
    }
  }
  Clear-FirefoxStartupCache
  Write-Host "[PiP Enhanced] Uninstalled from: $targetDir" -ForegroundColor Yellow
  Write-Host 'Restart Firefox to complete removal.'
  exit 0
}

if (-not (Test-Path (Join-Path $distDir 'pip-enhanced\player-bundle.js'))) {
  throw "Build files not found in $distDir. Run 'npm run build' first."
}

$prefDir = Split-Path -Parent $prefDest
if (-not (Test-Path $prefDir)) {
  New-Item -ItemType Directory -Path $prefDir -Force | Out-Null
}

# Warn if another AutoConfig loader (e.g., fx-autoconfig) already defines general.config.filename
$existingConfigs = Get-ChildItem -Path $prefDir -Filter '*.js' -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -ne 'pip-enhanced-prefs.js' } |
  Where-Object { Select-String -Path $_.FullName -Pattern 'general\.config\.filename' -Quiet }
if ($existingConfigs) {
  Write-Host "[PiP Enhanced] Warning: Another AutoConfig file was detected ($($existingConfigs.Name -join ', '))." -ForegroundColor Yellow
  Write-Host '  Firefox only loads one AutoConfig .cfg file at a time.' -ForegroundColor Yellow
  Write-Host '  If you use fx-autoconfig, see README.md to install via fx-autoconfig/pip-enhanced.uc.js instead.' -ForegroundColor Yellow
}

if (Test-Path $modDest) {
  Remove-Item -Path $modDest -Recurse -Force
}

Copy-Item -Path (Join-Path $distDir 'defaults\pref\pip-enhanced-prefs.js') -Destination $prefDest -Force
Copy-Item -Path (Join-Path $distDir 'pip-enhanced.cfg') -Destination $cfgDest -Force
Copy-Item -Path (Join-Path $distDir 'pip-enhanced') -Destination $modDest -Recurse -Force

Clear-FirefoxStartupCache

Write-Host "[PiP Enhanced] Installed into: $targetDir" -ForegroundColor Green
Write-Host 'Restart Firefox and open any video with the native PiP button (or Ctrl+Shift+]).' -ForegroundColor Cyan
