# Changelog

All notable changes to this package are documented here. Versions follow
[Semantic Versioning](https://semver.org/): MAJOR.MINOR.PATCH.

## [1.0.0] - 2026-12-01

Initial release, as the `preapexis-claude-config` repository (renamed from the prior
unversioned `Claude-Code-Optimized-Setup` working copy; no functional change from the rename
itself — installer, hooks, agents and commands are byte-identical except for the name
strings in `manifest.json`, `install.ps1`'s banner, and the docs below).

### Added
- `install.ps1` / `uninstall.ps1` / `verify.ps1` — dry-run, dependency/compatibility checks,
  package-integrity check against `manifest.json`, conflict detection, timestamped backups,
  settings.json merge (never replace), dynamic hook registration, idempotent re-install,
  rollback, post-install verification.
- `config/` — global `CLAUDE.md`, `OPTIMIZATION.md`, 10 agents, 3 commands, 8 hooks + the
  68-test regression suite (`hooks/_selftest.cjs`), and the one redistributable skill
  (`frontend-design`, Apache-2.0).
- `settings.template.json` — the only settings this package ever contributes
  (`env.PONYTAIL_DEFAULT_MODE`, 8 hook registrations), no secrets, dynamic paths.
- `QUICKSTART.md` — five-step beginner install flow.
- Depth-safety guard on every `settings.json` write: measures the destination file's actual
  JSON nesting depth and aborts with no write if serialization could silently truncate it.
- Verified: interactive accept/reject leaves a rejected destination byte-identical; an
  existing `CLAUDE_CODE_SUBAGENT_MODEL` override is never replaced; locally-edited installed
  files survive `uninstall.ps1` (kept unless `-Force`); destination paths containing spaces,
  and `CLAUDE_CONFIG_DIR`, both work; backups live only under the destination, never in the
  package or its ZIP.

### Known limitations
Carried from `config/OPTIMIZATION.md`: runtime model identity is unverifiable; concurrency
cap, one-writer-per-file and task classification are instruction-level, not enforced.
Windows/PowerShell only. 5 third-party skills (`tailwind-design-system`,
`vercel-react-best-practices`, `web-design-guidelines`, `find-skills`, `grill-me`) are
excluded for licensing — see `config/skills/README.md` for official install sources.
