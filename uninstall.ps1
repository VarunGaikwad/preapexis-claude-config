<#
.SYNOPSIS
  Removes the files this package installed and de-registers its hooks.

.DESCRIPTION
  Deletes only the allowlisted files listed in manifest.json, and only when they are
  still byte-identical to the package (locally edited files are kept and reported,
  unless -Force is given). Hook entries are removed from settings.json only when they
  point at this config dir's hooks folder; every other hook, key and plugin is kept.

  A timestamped backup is taken first, so an uninstall is itself reversible with
  install.ps1 -Rollback.

.EXAMPLE
  .\uninstall.ps1 -DryRun
  .\uninstall.ps1
  .\uninstall.ps1 -DestDir D:\test-claude -Yes -Force
#>
[CmdletBinding()]
param(
  [string]$DestDir,
  [switch]$DryRun,
  [switch]$Yes,
  # Also delete installed files that were edited after installation.
  [switch]$Force
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$PkgRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$Stamp   = Get-Date -Format 'yyyyMMdd-HHmmss'

function Step ($m) { Write-Host "  $m" }
function Warn ($m) { Write-Host "WARN  $m" -ForegroundColor Yellow }
function Fail ($m) { Write-Host "ERROR $m" -ForegroundColor Red; exit 1 }
function Ok   ($m) { Write-Host "OK    $m" -ForegroundColor Green }

# PowerShell 5.1's -Encoding UTF8 writes a BOM, which breaks JSON.parse in Node.
function Write-Utf8NoBom ($path, $text) {
  [IO.File]::WriteAllText($path, $text, (New-Object System.Text.UTF8Encoding $false))
}

# Mirrors install.ps1's guard: ConvertTo-Json -Depth N silently stringifies anything deeper
# than N, discarding the real value. Measure actual depth and abort before writing if unsafe.
$JsonSerializeDepth = 30
function Get-JsonDepth ($obj, $current = 0) {
  if ($current -gt 64) { return $current }
  if ($null -eq $obj) { return $current }
  if ($obj -is [string]) { return $current }
  if ($obj -is [System.Collections.IEnumerable]) {
    $max = $current
    foreach ($item in $obj) { $d = Get-JsonDepth $item ($current + 1); if ($d -gt $max) { $max = $d } }
    return $max
  }
  if ($obj -is [System.Management.Automation.PSCustomObject]) {
    $max = $current
    foreach ($p in $obj.PSObject.Properties) { $d = Get-JsonDepth $p.Value ($current + 1); if ($d -gt $max) { $max = $d } }
    return $max
  }
  return $current
}
function Assert-SafeToSerialize ($obj, $label) {
  $depth = Get-JsonDepth $obj
  if ($depth -ge $JsonSerializeDepth) {
    Fail "$label nests $depth level(s) deep (limit $JsonSerializeDepth). Writing it back would silently truncate data below that depth. Nothing was changed - remove the hook entries from $label by hand instead."
  }
}

$ClaudeDir =
  if ($DestDir)                   { [IO.Path]::GetFullPath($DestDir) }
  elseif ($env:CLAUDE_CONFIG_DIR) { [IO.Path]::GetFullPath($env:CLAUDE_CONFIG_DIR) }
  else                            { Join-Path $env:USERPROFILE '.claude' }

Write-Host ""
Write-Host "Uninstalling optimized setup from $ClaudeDir"
if ($DryRun) { Warn "DRY RUN - nothing will be removed." }

$manifest = Get-Content -Raw -LiteralPath (Join-Path $PkgRoot 'manifest.json') | ConvertFrom-Json

$remove = @(); $edited = @()
foreach ($f in $manifest.files) {
  if ($f.path -notlike 'config/*') { continue }
  $rel = ($f.path -replace '^config/', '').Replace('/', '\')
  $dst = Join-Path $ClaudeDir $rel
  if (-not (Test-Path -LiteralPath $dst)) { continue }
  $same = (Get-FileHash -Algorithm SHA256 -LiteralPath $dst).Hash.ToLower() -eq $f.sha256
  if ($same -or $Force) { $remove += @{ Rel = $rel; Dst = $dst } } else { $edited += $rel }
}

Write-Host ""
Step "files to remove : $($remove.Count)"
Step "locally edited  : $($edited.Count)$(if ($edited.Count -and -not $Force) { ' (kept - re-run with -Force to remove)' })"
foreach ($e in $edited) { Step "  kept: $e" }

if (-not $DryRun -and -not $Yes) {
  Write-Host ""
  Warn "This removes installed config files and de-registers 8 hooks from settings.json."
  $ans = Read-Host "Proceed? Type 'yes' to continue"
  if ($ans -ne 'yes') { Fail "Aborted. Nothing was changed." }
}

# --------------------------------------------------------------- backup ----
$backupDir = Join-Path $ClaudeDir "backups\optimized-setup-uninstall-$Stamp"
$settingsPath = Join-Path $ClaudeDir 'settings.json'
$saved = @()
foreach ($r in $remove) { $saved += $r.Rel }
if (Test-Path -LiteralPath $settingsPath) { $saved += 'settings.json' }

if ($DryRun) {
  Step "would back up $($saved.Count) file(s) to $backupDir"
} else {
  New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
  foreach ($rel in $saved) {
    $from = Join-Path $ClaudeDir $rel
    if (-not (Test-Path -LiteralPath $from)) { continue }
    $to = Join-Path $backupDir $rel
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $to) | Out-Null
    Copy-Item -LiteralPath $from -Destination $to -Force
  }
  Write-Utf8NoBom (Join-Path $backupDir 'backup-manifest.json') (
    @{ created = $Stamp; destDir = $ClaudeDir; saved = @($saved); createdByInstall = @() } | ConvertTo-Json -Depth 5)
  Ok "backup: $backupDir"
}

# ------------------------------------------------- de-register the hooks ----
$ourHooks = @('protect-files.cjs','format-code.cjs','agent-logger.cjs','quality-gate.cjs','preserve-context.cjs','restore-context.cjs','notify.cjs')
if (Test-Path -LiteralPath $settingsPath) {
  $s = Get-Content -Raw -LiteralPath $settingsPath | ConvertFrom-Json
  $hooksRoot = (Join-Path $ClaudeDir 'hooks').Replace('\', '/')
  $dropped = 0
  if ($null -ne $s.PSObject.Properties['hooks']) {
    $newHooks = [ordered]@{}
    foreach ($event in @($s.hooks.PSObject.Properties | ForEach-Object { $_.Name })) {
      $groups = @()
      foreach ($g in $s.hooks.$event) {
        $kept = @()
        foreach ($h in $g.hooks) {
          $c = [string]$h.command
          $isOurs = $false
          foreach ($f in $ourHooks) {
            if ($c -like "*$f*" -and $c.Replace('\', '/') -like "*$hooksRoot*") { $isOurs = $true }
          }
          if ($isOurs) { $dropped++ } else { $kept += $h }
        }
        if ($kept.Count) { $g.hooks = $kept; $groups += $g }
      }
      if ($groups.Count) { $newHooks[$event] = $groups }
    }
    if ($DryRun) {
      Step "would de-register $dropped hook entr(ies) from settings.json"
    } else {
      $s.hooks = [pscustomobject]$newHooks
      Assert-SafeToSerialize $s 'settings.json'
      Write-Utf8NoBom $settingsPath (($s | ConvertTo-Json -Depth $JsonSerializeDepth) + "`n")
      Ok "de-registered $dropped hook entr(ies); all other settings untouched"
    }
  }
}
Warn "env.PONYTAIL_DEFAULT_MODE is left in settings.json on purpose - remove it by hand if you want it gone."

# ---------------------------------------------------------- remove files ----
foreach ($r in $remove) {
  if ($DryRun) { Step "would remove $($r.Rel)"; continue }
  Remove-Item -LiteralPath $r.Dst -Force
  Step "removed $($r.Rel)"
}

# Drop directories this package owns, only if now empty.
if (-not $DryRun) {
  foreach ($d in @('skills\frontend-design','skills','commands','agents','hooks')) {
    $p = Join-Path $ClaudeDir $d
    if ((Test-Path -LiteralPath $p) -and -not (Get-ChildItem -LiteralPath $p -Force)) { Remove-Item -LiteralPath $p -Force }
  }
}

Write-Host ""
Ok "Uninstall complete. Restart Claude Code."
Step "Undo this uninstall:  .\install.ps1 -Rollback `"$backupDir`""
Write-Host ""
