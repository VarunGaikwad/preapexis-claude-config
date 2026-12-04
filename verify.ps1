<#
.SYNOPSIS
  Verifies an installed Claude Code optimized configuration.

.DESCRIPTION
  Checks, in order:
    1. every allowlisted file is present and byte-identical to manifest.json
    2. all eight hooks are registered in settings.json with paths under this config dir
    3. the destination user's own settings (auth, provider, models, permissions,
       plugins, statusLine) are still present and were not replaced
    4. the hook regression suite (hooks/_selftest.cjs) passes

.EXAMPLE
  .\verify.ps1
  .\verify.ps1 -DestDir D:\test-claude
#>
[CmdletBinding()]
param(
  [string]$DestDir,
  # Skip the Node regression suite (fast structural check only).
  [switch]$NoSelfTest
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$PkgRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
function Step ($m) { Write-Host "  $m" }
function Pass ($m) { Write-Host "PASS  $m" -ForegroundColor Green }
function Miss ($m) { Write-Host "FAIL  $m" -ForegroundColor Red; $script:fails++ }
function Note ($m) { Write-Host "INFO  $m" -ForegroundColor Yellow }

$script:fails = 0

# Member enumeration throws under StrictMode on a property-less object; index instead.
function Has-Prop ($obj, $name) {
  if ($null -eq $obj) { return $false }
  return ($null -ne $obj.PSObject.Properties[$name])
}

$ClaudeDir =
  if ($DestDir)                 { [IO.Path]::GetFullPath($DestDir) }
  elseif ($env:CLAUDE_CONFIG_DIR) { [IO.Path]::GetFullPath($env:CLAUDE_CONFIG_DIR) }
  else                          { Join-Path $env:USERPROFILE '.claude' }

Write-Host ""
Write-Host "Verifying $ClaudeDir"
Write-Host "=============================================="

# ---------------------------------------------------------------- 1. files ----
$manifest = Get-Content -Raw -LiteralPath (Join-Path $PkgRoot 'manifest.json') | ConvertFrom-Json
$missing = @(); $drift = @(); $n = 0
foreach ($f in $manifest.files) {
  if ($f.path -notlike 'config/*') { continue }
  $n++
  $rel = ($f.path -replace '^config/', '').Replace('/', '\')
  $dst = Join-Path $ClaudeDir $rel
  if (-not (Test-Path -LiteralPath $dst)) { $missing += $rel; continue }
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $dst).Hash.ToLower() -ne $f.sha256) { $drift += $rel }
}
if ($missing.Count) { Miss "$($missing.Count) file(s) missing: $($missing -join ', ')" }
if ($drift.Count)   { Note "$($drift.Count) file(s) differ from the package (locally edited?): $($drift -join ', ')" }
if (-not $missing.Count -and -not $drift.Count) { Pass "$n config files present and identical to the package" }

# ---------------------------------------------------------------- 2. hooks ----
$settingsPath = Join-Path $ClaudeDir 'settings.json'
if (-not (Test-Path -LiteralPath $settingsPath)) {
  Miss "settings.json not found"
} else {
  $s = Get-Content -Raw -LiteralPath $settingsPath | ConvertFrom-Json
  $want = @(
    @{ Event='PreToolUse';    File='protect-files.cjs'    },
    @{ Event='PostToolUse';   File='format-code.cjs'      },
    @{ Event='SubagentStart'; File='agent-logger.cjs'     },
    @{ Event='SubagentStop';  File='agent-logger.cjs'     },
    @{ Event='Stop';          File='quality-gate.cjs'     },
    @{ Event='PreCompact';    File='preserve-context.cjs' },
    @{ Event='SessionStart';  File='restore-context.cjs'  },
    @{ Event='Notification';  File='notify.cjs'           }
  )
  $hooksRoot = (Join-Path $ClaudeDir 'hooks').Replace('\', '/')
  $hookFails = @()
  foreach ($w in $want) {
    $found = $false
    if ((Has-Prop $s 'hooks') -and (Has-Prop $s.hooks $w.Event)) {
      foreach ($g in $s.hooks.($w.Event)) {
        foreach ($h in $g.hooks) {
          $c = [string]$h.command
          if ($c -like "*$($w.File)*" -and $c.Replace('\', '/') -like "*$hooksRoot*") { $found = $true }
        }
      }
    }
    if (-not $found) { $hookFails += "$($w.Event)/$($w.File)" }
  }
  if ($hookFails.Count) { Miss "hooks not registered for this config dir: $($hookFails -join ', ')" }
  else { Pass "all 8 hooks registered with paths under $hooksRoot" }

  # ------------------------------------------------ 3. user settings intact ----
  $preserved = @()
  $envNames = @()
  if (Has-Prop $s 'env') { $envNames = @($s.env.PSObject.Properties | ForEach-Object { $_.Name }) }
  foreach ($k in @('ANTHROPIC_BASE_URL','ANTHROPIC_AUTH_TOKEN','ANTHROPIC_API_KEY','ANTHROPIC_DEFAULT_OPUS_MODEL','ANTHROPIC_DEFAULT_SONNET_MODEL','ANTHROPIC_DEFAULT_HAIKU_MODEL')) {
    if ($envNames -contains $k) { $preserved += "env.$k" }
  }
  foreach ($k in @('permissions','enabledPlugins','extraKnownMarketplaces','model','modelSettings','statusLine','apiKeyHelper','awsAuthRefresh')) {
    if (Has-Prop $s $k) { $preserved += $k }
  }
  if ($preserved.Count) { Pass "pre-existing settings preserved: $($preserved -join ', ')" }
  else { Note "no auth/provider/permission keys found in settings.json - nothing to preserve here (fresh config?)" }

  if ($envNames -contains 'PONYTAIL_DEFAULT_MODE') { Pass "env.PONYTAIL_DEFAULT_MODE = $($s.env.PONYTAIL_DEFAULT_MODE)" }
  else { Miss "env.PONYTAIL_DEFAULT_MODE not set" }
}

# ----------------------------------------------------- 4. regression suite ----
$selftest = Join-Path $ClaudeDir 'hooks\_selftest.cjs'
if ($NoSelfTest) {
  Note "regression suite skipped (-NoSelfTest)"
} elseif (-not (Test-Path -LiteralPath $selftest)) {
  Miss "hooks\_selftest.cjs not installed"
} elseif (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Miss "node not on PATH - cannot run the regression suite"
} else {
  $out = & node $selftest 2>&1
  $tail = ($out | Select-String -Pattern '^\d+ passed, \d+ failed' | Select-Object -Last 1)
  if ($LASTEXITCODE -eq 0 -and $tail) { Pass "hook regression suite: $tail" }
  else {
    Miss "hook regression suite failed"
    $out | Select-String -Pattern '^FAIL' | ForEach-Object { Step $_ }
    if ($tail) { Step $tail }
  }
}

Write-Host ""
if ($script:fails -eq 0) {
  Write-Host "VERIFIED - $script:fails failure(s)." -ForegroundColor Green
  exit 0
} else {
  Write-Host "$script:fails check(s) FAILED." -ForegroundColor Red
  exit 1
}
