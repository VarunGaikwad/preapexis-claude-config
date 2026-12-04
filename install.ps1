<#
.SYNOPSIS
  Installs the Claude Code optimized global configuration (agents, commands, hooks,
  instructions) into a destination Claude Code configuration directory.

.DESCRIPTION
  Copies an explicit allowlist of reviewed, portable files. Merges settings.json
  instead of replacing it: the destination user's authentication, provider, model
  configuration, permissions, plugins and every unrelated key are preserved.
  Hooks are registered dynamically with absolute paths resolved on this machine.
  Every run is idempotent and makes a timestamped backup before touching anything.

  This script does not change the PowerShell execution policy, does not disable any
  Claude Code hook, and does not touch managed/corporate policy settings.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install.ps1     # NOT supported - do not do this.

.EXAMPLE
  .\install.ps1 -DryRun
  .\install.ps1
  .\install.ps1 -DestDir D:\test-claude -Yes
  .\install.ps1 -Rollback "$env:USERPROFILE\.claude\backups\optimized-setup-20261201-120000"
#>
[CmdletBinding()]
param(
  # Destination Claude Code config dir. Default: $env:CLAUDE_CONFIG_DIR, else ~/.claude
  [string]$DestDir,
  # Show every action, change nothing.
  [switch]$DryRun,
  # Approve protected-configuration changes without prompting.
  [switch]$Yes,
  # Restore a backup directory produced by a previous run, then exit.
  [string]$Rollback,
  # Skip the post-installation verification step.
  [switch]$SkipVerify
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$PkgRoot    = Split-Path -Parent $MyInvocation.MyCommand.Path
$ConfigRoot = Join-Path $PkgRoot 'config'
$Stamp      = Get-Date -Format 'yyyyMMdd-HHmmss'

function Say    ($m) { Write-Host $m }
function Step   ($m) { Write-Host "  $m" }
function Warn   ($m) { Write-Host "WARN  $m" -ForegroundColor Yellow }
function Fail   ($m) { Write-Host "ERROR $m" -ForegroundColor Red; exit 1 }
function Ok     ($m) { Write-Host "OK    $m" -ForegroundColor Green }

function Resolve-ClaudeDir {
  if ($DestDir)                { return [IO.Path]::GetFullPath($DestDir) }
  if ($env:CLAUDE_CONFIG_DIR)  { return [IO.Path]::GetFullPath($env:CLAUDE_CONFIG_DIR) }
  return (Join-Path $env:USERPROFILE '.claude')
}

function Get-Hash ($path) { (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLower() }

# Windows PowerShell 5.1's -Encoding UTF8 emits a BOM, which breaks JSON.parse in Node
# (and so would break hooks/_register.cjs). Always write UTF-8 without a BOM.
function Write-Utf8NoBom ($path, $text) {
  [IO.File]::WriteAllText($path, $text, (New-Object System.Text.UTF8Encoding $false))
}

# ---------------------------------------------------------------- rollback ----
if ($Rollback) {
  if (-not (Test-Path -LiteralPath $Rollback)) { Fail "Backup directory not found: $Rollback" }
  $meta = Join-Path $Rollback 'backup-manifest.json'
  if (-not (Test-Path -LiteralPath $meta)) { Fail "Not a backup made by install.ps1 (backup-manifest.json missing): $Rollback" }
  $bm = Get-Content -Raw -LiteralPath $meta | ConvertFrom-Json
  $target = $bm.destDir
  Say "Rolling back to $Rollback"
  Say "Destination: $target"

  foreach ($rel in $bm.saved) {
    $from = Join-Path $Rollback $rel
    $to   = Join-Path $target  $rel
    if ($DryRun) { Step "restore $rel"; continue }
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $to) | Out-Null
    Copy-Item -LiteralPath $from -Destination $to -Force
    Step "restored $rel"
  }
  foreach ($rel in $bm.createdByInstall) {
    $to = Join-Path $target $rel
    if (Test-Path -LiteralPath $to) {
      if ($DryRun) { Step "remove  $rel"; continue }
      Remove-Item -LiteralPath $to -Force
      Step "removed  $rel"
    }
  }
  if (-not $DryRun) {
    foreach ($d in @('skills\frontend-design','skills','commands','agents','hooks')) {
      $p = Join-Path $target $d
      if ((Test-Path -LiteralPath $p) -and -not (Get-ChildItem -LiteralPath $p -Force)) { Remove-Item -LiteralPath $p -Force }
    }
  }
  Ok "Rollback complete. Restart Claude Code."
  exit 0
}

# ------------------------------------------------------- compatibility checks ----
Say ""
Say "preapexis-claude-config - installer"
Say "========================================"
if ($DryRun) { Warn "DRY RUN - nothing will be written." }

$ClaudeDir = Resolve-ClaudeDir
Say ""
Say "Destination config dir : $ClaudeDir"
if ($DestDir)                     { Step "source: -DestDir argument" }
elseif ($env:CLAUDE_CONFIG_DIR)   { Step "source: CLAUDE_CONFIG_DIR environment variable" }
else                              { Step "source: default %USERPROFILE%\.claude" }

Say ""
Say "Dependency check"

# Node.js - required: the hooks are Node CommonJS scripts.
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Fail "Node.js not found on PATH. Required (the hooks are Node scripts). Install Node 18 or newer." }
$nodeVer = (& node -v).TrimStart('v')
$nodeMajor = [int]($nodeVer.Split('.')[0])
if ($nodeMajor -lt 18) { Fail "Node $nodeVer found; 18 or newer required." }
Ok "Node.js $nodeVer"

# Claude Code CLI - required to use the config, and to install the two plugins.
$claude = Get-Command claude -ErrorAction SilentlyContinue
if (-not $claude) {
  Warn "Claude Code CLI not found on PATH. Config will still be installed, but verify it yourself after installing Claude Code."
} else {
  $cc = (& claude --version) 2>&1 | Select-Object -First 1
  if ($cc -match '(\d+)\.(\d+)\.(\d+)') {
    $ccMajor = [int]$Matches[1]; $ccMinor = [int]$Matches[2]
    if ($ccMajor -lt 2 -or ($ccMajor -eq 2 -and $ccMinor -lt 1)) {
      Fail "Claude Code $Matches[0] found. This config needs 2.1.0 or newer (SubagentStart/PreCompact hook events, agent frontmatter 'disallowedTools')."
    }
    Ok "Claude Code $($Matches[0])"
  } else { Warn "Could not parse Claude Code version from: $cc" }
}

# Git - optional. Only the quality gate's touched-file reporting benefits from it.
$git = Get-Command git -ErrorAction SilentlyContinue
if ($git) { Ok "git $(((& git --version) -split ' ')[2])" } else { Warn "git not found. Optional - nothing in this package requires it." }

# ----------------------------------------------------- package integrity check ----
Say ""
Say "Package integrity"
$manifestPath = Join-Path $PkgRoot 'manifest.json'
if (-not (Test-Path -LiteralPath $manifestPath)) { Fail "manifest.json missing from the package." }
$manifest = Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json

$bad = @()
foreach ($f in $manifest.files) {
  $p = Join-Path $PkgRoot $f.path
  if (-not (Test-Path -LiteralPath $p)) { $bad += "$($f.path) (missing)"; continue }
  if ((Get-Hash $p) -ne $f.sha256)      { $bad += "$($f.path) (hash mismatch)" }
}
if ($bad.Count) { Fail "Package is damaged or modified:`n  $($bad -join "`n  ")" }
Ok "$($manifest.files.Count) files verified against manifest.json"

# -------------------------------------------------------- conflict detection ----
# Map every allowlisted package file to its destination-relative path.
$plan = @()
foreach ($f in $manifest.files) {
  if ($f.path -notlike 'config/*') { continue }
  $rel = $f.path -replace '^config/', ''      # e.g. agents/developer.md
  $plan += [pscustomobject]@{
    Src = Join-Path $PkgRoot $f.path
    Rel = $rel.Replace('/', '\')
    Dst = Join-Path $ClaudeDir ($rel.Replace('/', '\'))
    Sha = $f.sha256
  }
}

$toCreate = @(); $toOverwrite = @(); $identical = @()
foreach ($p in $plan) {
  if (-not (Test-Path -LiteralPath $p.Dst)) { $toCreate += $p }
  elseif ((Get-Hash $p.Dst) -eq $p.Sha)     { $identical += $p }
  else                                      { $toOverwrite += $p }
}

Say ""
Say "Plan"
Step "new        : $($toCreate.Count)"
Step "overwrite  : $($toOverwrite.Count)"
Step "unchanged  : $($identical.Count)  (idempotent - skipped)"
foreach ($p in $toOverwrite) { Step "  differs: $($p.Rel)" }

$settingsPath = Join-Path $ClaudeDir 'settings.json'
$settingsExists = Test-Path -LiteralPath $settingsPath

# Protected changes: overwriting an existing CLAUDE.md, or editing an existing settings.json.
$protected = @()
foreach ($p in $toOverwrite) { if ($p.Rel -eq 'CLAUDE.md') { $protected += 'CLAUDE.md (your existing global instructions will be replaced)' } }
if ($settingsExists) { $protected += 'settings.json (merge: new keys added, existing values never overwritten)' }

if ($protected.Count -and -not $DryRun -and -not $Yes) {
  Say ""
  Warn "The following protected configuration will be changed:"
  foreach ($x in $protected) { Step "- $x" }
  Say ""
  $ans = Read-Host "Proceed? Type 'yes' to continue"
  if ($ans -ne 'yes') { Fail "Aborted by user. Nothing was changed." }
}

if ($toCreate.Count -eq 0 -and $toOverwrite.Count -eq 0) {
  Ok "All config files already up to date."
}

# -------------------------------------------------------------------- backup ----
$backupDir = Join-Path $ClaudeDir "backups\optimized-setup-$Stamp"
$saved = @(); $created = @()

foreach ($p in ($toOverwrite + $identical)) { $saved += $p.Rel }
foreach ($p in $toCreate) { $created += $p.Rel }
if ($settingsExists) { $saved += 'settings.json' }

Say ""
Say "Backup"
if ($DryRun) {
  Step "would write $backupDir ($($saved.Count) file(s))"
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
    @{ created = $Stamp; destDir = $ClaudeDir; saved = @($saved); createdByInstall = @($created) } | ConvertTo-Json -Depth 5)
  Ok "$backupDir"
}

# ---------------------------------------------------------------- copy files ----
Say ""
Say "Install files"
foreach ($p in ($toCreate + $toOverwrite)) {
  if ($DryRun) { Step "copy $($p.Rel)"; continue }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $p.Dst) | Out-Null
  Copy-Item -LiteralPath $p.Src -Destination $p.Dst -Force
  Step "copied $($p.Rel)"
}
if (-not $DryRun) { Ok "$($toCreate.Count + $toOverwrite.Count) file(s) written, $($identical.Count) unchanged" }

# ------------------------------------------------------- settings.json merge ----
# Only three things are merged, and never over an existing value:
#   1. env.PONYTAIL_DEFAULT_MODE
#   2. env.CLAUDE_CODE_SUBAGENT_MODEL, adapted to whatever Sonnet alias this user
#      already has configured - the provider is read, never changed.
#   3. hook registrations, done by config/hooks/_register.cjs (absolute paths
#      resolved from its own location, so they are correct on this machine).
Say ""
Say "settings.json merge"

$settings = $null
if ($settingsExists) {
  try { $settings = Get-Content -Raw -LiteralPath $settingsPath | ConvertFrom-Json }
  catch { Fail "Existing settings.json is not valid JSON. Fix or move it, then re-run. Nothing was merged." }
} else {
  $settings = [pscustomobject]@{}
}

# Member enumeration (.Properties.Name) throws under StrictMode when the object has no
# properties at all, which is exactly the fresh-install case. Index the collection instead.
function Has-Prop ($obj, $name) {
  if ($null -eq $obj) { return $false }
  return ($null -ne $obj.PSObject.Properties[$name])
}

# ConvertTo-Json -Depth N does not error past N levels: it silently stringifies anything
# deeper as a type name, discarding the real value. Before any write, measure the actual
# nesting depth of the parsed object and abort rather than risk that silent data loss.
$JsonSerializeDepth = 30
function Get-JsonDepth ($obj, $current = 0) {
  if ($current -gt 64) { return $current }   # guard: cap recursion, treat as "too deep" either way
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
    Fail "$label nests $depth level(s) deep (limit $JsonSerializeDepth). Writing it back would silently truncate data below that depth. Nothing was changed - merge the required keys into $label by hand instead."
  }
}

$envObj = if (Has-Prop $settings 'env') { $settings.env } else { [pscustomobject]@{} }

$envAdds = @{}
if (-not (Has-Prop $envObj 'PONYTAIL_DEFAULT_MODE')) { $envAdds['PONYTAIL_DEFAULT_MODE'] = 'full' }

if (-not (Has-Prop $envObj 'CLAUDE_CODE_SUBAGENT_MODEL')) {
  if (Has-Prop $envObj 'ANTHROPIC_DEFAULT_SONNET_MODEL') {
    $envAdds['CLAUDE_CODE_SUBAGENT_MODEL'] = $envObj.ANTHROPIC_DEFAULT_SONNET_MODEL
    Step "model alias adapted: CLAUDE_CODE_SUBAGENT_MODEL = $($envObj.ANTHROPIC_DEFAULT_SONNET_MODEL) (from your ANTHROPIC_DEFAULT_SONNET_MODEL)"
  } else {
    Step "CLAUDE_CODE_SUBAGENT_MODEL left unset - no ANTHROPIC_DEFAULT_SONNET_MODEL configured here, so Claude Code's own default applies."
  }
}

if ($envAdds.Count -eq 0) {
  Step "env: nothing to add (your values kept)"
} elseif ($DryRun) {
  foreach ($k in $envAdds.Keys) { Step "would add env.$k = $($envAdds[$k])" }
} else {
  foreach ($k in $envAdds.Keys) {
    $envObj | Add-Member -NotePropertyName $k -NotePropertyValue $envAdds[$k] -Force
    Step "added env.$k = $($envAdds[$k])"
  }
  if (-not (Has-Prop $settings 'env')) { $settings | Add-Member -NotePropertyName 'env' -NotePropertyValue $envObj -Force }
  Assert-SafeToSerialize $settings 'settings.json'
  New-Item -ItemType Directory -Force -Path $ClaudeDir | Out-Null
  Write-Utf8NoBom $settingsPath (($settings | ConvertTo-Json -Depth $JsonSerializeDepth) + "`n")
}

# ------------------------------------------------- dynamic hook registration ----
Say ""
Say "Hook registration"
$register = Join-Path $ClaudeDir 'hooks\_register.cjs'
if ($DryRun) {
  Step "would run: node `"$register`"  (idempotent merge; unrelated hooks preserved)"
} else {
  if (-not (Test-Path -LiteralPath $register)) { Fail "hooks\_register.cjs not installed - cannot register hooks." }
  if (-not (Test-Path -LiteralPath $settingsPath)) { Write-Utf8NoBom $settingsPath "{}`n" }
  $out = & node $register 2>&1
  if ($LASTEXITCODE -ne 0) { Fail "Hook registration failed:`n$out" }
  Step "$out"
  Ok "Hooks registered with absolute paths under $ClaudeDir"
}

# -------------------------------------------------------------- verification ----
if (-not $SkipVerify -and -not $DryRun) {
  Say ""
  & (Join-Path $PkgRoot 'verify.ps1') -DestDir $ClaudeDir
}

Say ""
Say "Next steps"
Step "1. Install the two plugins from their upstream marketplaces, inside Claude Code:"
Step "     /plugin marketplace add DietrichGebert/ponytail"
Step "     /plugin install ponytail@ponytail"
Step "     /plugin marketplace add JuliusBrussee/caveman"
Step "     /plugin install caveman@caveman"
Step "2. Restart Claude Code so the new hooks and instructions load."
Step "3. Read config/OPTIMIZATION.md for what this setup does and its known limits."
if (-not $DryRun) { Say ""; Step "Rollback:  .\install.ps1 -Rollback `"$backupDir`"" }
Say ""
