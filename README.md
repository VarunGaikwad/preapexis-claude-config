# preapexis-claude-config

A portable Windows package that reproduces an optimized Claude Code **global** configuration
(`~/.claude`) on another machine: adaptive orchestration instructions, 10 custom agents,
3 slash commands, 8 Node hooks with a 68-test regression suite, and the reference document
that explains all of it.

It installs **configuration only**. It never carries credentials, provider endpoints,
model identifiers, session history, or plugin caches — see [What is excluded](#what-is-excluded).

New to this? Read `QUICKSTART.md` instead — five steps, no PowerShell experience assumed.

---

## Requirements

| Dependency | Required | Why |
|---|---|---|
| Windows + PowerShell 5.1 or newer | yes | the installer |
| Node.js 18+ | yes | all 8 hooks are Node CommonJS scripts |
| Claude Code 2.1.0+ | yes | needs `SubagentStart` / `PreCompact` hook events and agent `disallowedTools` |
| git | no | optional; nothing here requires it |

The installer checks all four and refuses to continue if Node or Claude Code is too old.

---

## Install

```powershell
cd preapexis-claude-config

# 1. See exactly what would happen. Changes nothing.
.\install.ps1 -DryRun

# 2. Install. Prompts before touching protected configuration.
.\install.ps1
```

**Do not run this with `-ExecutionPolicy Bypass`.** If PowerShell refuses to run the script,
ask whoever administers the machine for the right policy, or run
`Unblock-File .\*.ps1` first if the only problem is the downloaded-file mark.
This package never changes an execution policy, disables a Claude Code hook, or edits
managed/corporate policy settings.

Then, inside Claude Code, install the two plugins from their upstream marketplaces:

```
/plugin marketplace add DietrichGebert/ponytail
/plugin install ponytail@ponytail

/plugin marketplace add JuliusBrussee/caveman
/plugin install caveman@caveman
```

(Identifiers taken from each project's own `README.md` / `INSTALL.md`.)
Restart Claude Code afterwards.

### Options

| Flag | Effect |
|---|---|
| `-DryRun` | print every action, write nothing |
| `-DestDir <path>` | install into a specific config dir instead of the detected one |
| `-Yes` | approve protected-configuration changes without the prompt |
| `-SkipVerify` | do not run verification at the end |
| `-Rollback <backupDir>` | restore a backup from an earlier run and exit |

### Where it installs

The destination config directory is detected in this order:

1. `-DestDir` argument
2. `$env:CLAUDE_CONFIG_DIR`
3. `%USERPROFILE%\.claude`

Every path inside the package is relative. The hooks resolve their own location at
runtime (`path.join(__dirname, "..")`), and hook commands are written into
`settings.json` with absolute paths computed **on the destination machine**.

---

## What it does to `settings.json`

It **merges**; it never replaces. Specifically, and nothing else:

1. Adds `env.PONYTAIL_DEFAULT_MODE = "full"` — only if you do not already have it.
2. Adds `env.CLAUDE_CODE_SUBAGENT_MODEL` — only if unset, and only by copying the value of
   *your own* `ANTHROPIC_DEFAULT_SONNET_MODEL`. Your provider is read, never changed.
   If you have no Sonnet alias configured, the key is left unset and Claude Code's default applies.
3. Registers the 8 hooks by running `hooks/_register.cjs`, which merges in place.

Untouched: authentication, `ANTHROPIC_BASE_URL` and any proxy endpoint, API keys and
`apiKeyHelper`, all `ANTHROPIC_DEFAULT_*_MODEL` aliases, `model`, `modelSettings`,
`permissions`, `enabledPlugins`, `extraKnownMarketplaces`, `statusLine`, and every hook
that does not point into this config dir's `hooks` folder. An existing
`CLAUDE_CODE_SUBAGENT_MODEL` override is never replaced — item 2 above only fires when
that key is absent entirely.

If your `settings.json` is not valid JSON, the installer stops and merges nothing.

**Depth guard:** before any write, the installer measures how deeply your `settings.json`
actually nests and refuses to serialize it if that depth is at or past the safety margin
(30 levels — PowerShell's `ConvertTo-Json` would otherwise silently stringify, and discard,
anything past that). It aborts with a clear error and writes nothing; merge the needed keys
by hand in that case. A normal `settings.json` is nowhere near this limit.

---

## Verify

```powershell
.\verify.ps1
.\verify.ps1 -DestDir D:\some\other\claude
.\verify.ps1 -NoSelfTest        # structural checks only, no Node run
```

Checks: every file present and byte-identical to `manifest.json`; all 8 hooks registered
with paths under the destination config dir; your pre-existing auth/provider/permission
keys still present; and the 68-test hook regression suite passes.

Run the regression suite on its own at any time:

```powershell
node "$env:USERPROFILE\.claude\hooks\_selftest.cjs"
```

---

## Rollback and uninstall

Every `install.ps1` run writes a timestamped backup to
`<config dir>\backups\optimized-setup-<yyyyMMdd-HHmmss>\`, including a `backup-manifest.json`
that records which files were saved and which were newly created.

```powershell
# undo the last install
.\install.ps1 -Rollback "$env:USERPROFILE\.claude\backups\optimized-setup-20261201-120000"

# remove the installed files and de-register the hooks (backs up first)
.\uninstall.ps1 -DryRun
.\uninstall.ps1
```

`uninstall.ps1` keeps any installed file you have since edited, unless you pass `-Force`.

---

## Contents

```
install.ps1                 installer: dry-run, checks, backup, merge, register, verify, rollback
uninstall.ps1               removes installed files, de-registers hooks, backs up first
verify.ps1                  post-install verification + regression suite
manifest.json               SHA-256 of every tracked file; integrity + uninstall allowlist
settings.template.json      the only settings this package contributes (portable, no secrets)
VERSION                     package version (semver), read by tools/gen-manifest.cjs
CHANGELOG.md                per-version change history
README.md                   this file
QUICKSTART.md               five-step beginner install flow
tools/gen-manifest.cjs      regenerates manifest.json after any tracked-file change
config/
  CLAUDE.md                 global instructions: adaptive orchestration, routing, council, policy
  OPTIMIZATION.md           reference: architecture, phases, security controls, known limits
  agents/                   architect critic debugger developer explorer jester
                            pragmatist researcher reviewer tester
  commands/                 council.md orchestrate.md summary.md
  hooks/                    protect-files format-code agent-logger quality-gate
                            preserve-context restore-context notify agent-summary
                            + lib.cjs, _register.cjs, _selftest.cjs, README.md
  skills/
    frontend-design/        Apache-2.0, LICENSE.txt included
    README.md               which skills were excluded and why
```

### What is excluded

Not shipped, deliberately:

- **Credentials and auth** — `.credentials.json`, API keys, tokens, `mcp-needs-auth-cache.json`.
- **Provider / proxy configuration** — every base-URL, gateway and provider-selection
  environment variable from the source machine, plus all `ANTHROPIC_DEFAULT_*_MODEL`
  aliases and `modelSettings`. These are organisation-specific; the destination user
  keeps their own, unchanged.
- **Managed/corporate policy settings** — never read, never written.
- **History and state** — `history.jsonl`, `projects/`, `sessions/`, `logs/`, `state/`,
  `shell-snapshots/`, `paste-cache/`, `file-history/`, `plans/`, `tasks/`, `teams/`,
  `.caveman-*` session logs, `statusline-*` caches.
- **Plugin caches and plugin source** — `plugins/`, `custom-plugins/`. Install Ponytail and
  Caveman from their own marketplaces instead (commands above).
- **Historical backups** — `backups/`, and every `*.bak` / `*.backup-*` file.
- **`statusline.js`** — machine-tuned status line, outside the requested package scope.
- **Five third-party skills** without a license file in the installed copy. See
  `config/skills/README.md`.

---

## Versioning and updating the manifest

The package version lives in `VERSION` (semver) and is recorded in `manifest.json` and
`CHANGELOG.md`. After changing any tracked file:

```powershell
node tools/gen-manifest.cjs
```

This re-walks the whole repo (skipping `.git`, `backups/`, and any local test-destination
folders), re-hashes every file, and writes `manifest.json`. `install.ps1` refuses to run
if any tracked file's hash doesn't match the manifest — so a stale manifest after an edit
shows up immediately as "Package is damaged or modified" rather than installing silently.

Bump `VERSION`, add an entry to `CHANGELOG.md`, regenerate the manifest, commit, then tag:

```powershell
git add -A
git commit -m "vX.Y.Z: <summary>"
git tag -a vX.Y.Z -m "vX.Y.Z"
```

## Git-based install and update

Clone (or pull) this repository, then run the installer exactly as above — nothing about
install/verify/uninstall changes because the package is in Git. The installer's own
conflict detection, timestamped backups and rollback are unaffected; Git only replaces how
you *get* the package files, not what `install.ps1` does with them.

```powershell
git clone <your-approved-private-repo-url> preapexis-claude-config
cd preapexis-claude-config
git checkout v1.0.0        # pin to a specific reviewed release, or omit for latest main
.\install.ps1 -DryRun
.\install.ps1
```

**Updating later**, once a newer tag exists:

```powershell
git fetch --tags
git checkout v1.1.0
.\install.ps1              # re-run: idempotent, re-prompts only for genuinely new changes
```

**Rollback stays exactly as documented above** — `install.ps1 -Rollback <backupDir>` restores
the destination from its own timestamped backup. That is independent of Git and works
whether the package came from a ZIP or a clone.

Connecting this local repository to an approved private remote (do this only when you have
one approved — nothing here pushes automatically):

```powershell
git remote add origin <your-approved-private-repo-url>
git push -u origin main
git push origin v1.0.0
```

---

## Known limitations

- **Windows only.** The installer is PowerShell. The hooks themselves are plain Node and
  would run on macOS/Linux, but nothing here installs them there.
- **Model aliases are adapted, not supplied.** If the destination user has no
  `ANTHROPIC_DEFAULT_SONNET_MODEL`, subagents fall back to Claude Code's default model
  rather than the Sonnet-for-workers strategy `OPTIMIZATION.md` describes.
- **Plugins are a manual step.** Ponytail and Caveman must be installed by the destination
  user through Claude Code; the installer cannot do it for them and does not try.
- The limitations recorded in `config/OPTIMIZATION.md` carry over unchanged — in particular,
  the concurrency cap, one-writer-per-file and task classification are instruction-level,
  not mechanically enforced, and effective runtime model identity is not verifiable.
