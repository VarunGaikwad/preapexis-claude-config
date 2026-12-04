# Quickstart (Windows, beginner-friendly)

5 steps. No admin rights needed. Nothing here changes your PowerShell execution policy or
any corporate security setting.

## 1. Get the files

Clone or unzip `preapexis-claude-config` anywhere, e.g. your Desktop. Open that folder.

## 2. Preview (optional but recommended)

Right-click inside the folder → "Open in Terminal" (or open PowerShell and `cd` into it), then:

```powershell
.\install.ps1 -DryRun
```

This prints exactly what it would do and changes nothing. If PowerShell refuses to run it
with a message like "running scripts is disabled", do **not** lower your execution policy.
Instead run this once, which only removes the "downloaded from the internet" flag Windows
puts on the files:

```powershell
Unblock-File .\*.ps1
```

Then try `-DryRun` again.

## 3. Install

```powershell
.\install.ps1
```

It will:
- check you have Node.js 18+ and Claude Code 2.1+
- show a plan of what will change
- ask you to type `yes` if it needs to touch your existing `settings.json` or `CLAUDE.md`
- back up anything it touches first
- copy the agents, commands, hooks and instructions in
- run a verification pass automatically

Answer `yes` at the prompt to continue, anything else cancels with nothing changed.

## 4. Add the two companion plugins

Open Claude Code and run these four lines (one at a time):

```
/plugin marketplace add DietrichGebert/ponytail
/plugin install ponytail@ponytail
/plugin marketplace add JuliusBrussee/caveman
/plugin install caveman@caveman
```

Then restart Claude Code.

## 5. Verify

```powershell
.\verify.ps1
```

You want to see `VERIFIED - 0 failure(s).` at the bottom. It also runs a 68-test hook
regression suite as part of that — if it's slow, add `-NoSelfTest` to skip just that part.

---

## If something goes wrong

**Undo the last install**, using the path it printed at the end of `install.ps1`:

```powershell
.\install.ps1 -Rollback "C:\Users\<you>\.claude\backups\optimized-setup-<timestamp>"
```

**Remove everything this package installed** (keeps any file you've since edited yourself):

```powershell
.\uninstall.ps1
```

Both back up before changing anything, so you can always get back to where you were.

## Where did it install to?

By default: `%USERPROFILE%\.claude`. To use a different folder, either set
`$env:CLAUDE_CONFIG_DIR` before running the scripts, or pass `-DestDir "<path>"` to any of
`install.ps1`, `verify.ps1`, `uninstall.ps1`. Paths with spaces work fine — just quote them.

## What it does NOT touch

Your API keys/tokens, your provider or proxy URL, your chosen models, your permissions,
your other installed plugins, and any hook you already had that isn't one of this
package's own. See `README.md` for the full list and `config/OPTIMIZATION.md` for what the
setup actually does once installed.
