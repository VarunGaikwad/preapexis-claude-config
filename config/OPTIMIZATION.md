# Claude Code Global Optimization — Summary

Reference document. Not auto-loaded (only `CLAUDE.md` is), so it costs no session context.
Last updated: 2026-11-30. Claude Code 2.1.332, Node 22.23.0, Windows 11.

## Architecture

```
~/.claude/
  CLAUDE.md          global instructions (always loaded, 5,178 B)
  settings.json      hooks, env, plugins, model aliases   [NEVER auto-modified]
  agents/            10 custom agents (bodies load on dispatch only)
  commands/          council, orchestrate, summary (load on invocation only)
  skills/            6 user skills (bodies load on demand)
  hooks/             8 Node CJS hooks + _selftest.cjs + _register.cjs
  custom-plugins/    ponytail 5.3.3, caveman 4.2.0        [READ-ONLY]
  state/sessions/    touched-file lists, gate results, PreCompact snapshots
  backups/           timestamped rollback points
```

Context budget: ~8,435 B user-owned always-loaded (CLAUDE.md + skill/agent descriptions),
plus 9,500 B plugin injection per session and 491 B per prompt (plugin-owned, not reducible
without modifying plugin source). Agent bodies (9,172 B) and commands (6,701 B) are on-demand.

## Phases

| Phase | Scope | Outcome |
|---|---|---|
| 0–2 | Security hardening, adaptive orchestration | Closed |
| 3 | Memory + bounded context restoration | Closed, runtime-verified |
| 4/4B | Agent specialization, delegation enforcement | Closed |
| 5 | Adaptive verification, quality-gate evidence | Closed |
| 6 | Skill routing disambiguation + JSX gate defect | Closed |
| 7 | Plugin integration, duplicate skill load removed | Closed |
| 8 | Context compression (CLAUDE.md −31%) | Closed |
| 9 | MCP assessment | Intentionally skipped — none configured, no gap |
| 10 | Final validation | Closed |

## Model and agent strategy

Haiku: `explorer`, `researcher` (bounded exploration/research).
Sonnet: `developer`, `debugger`, `tester`, `reviewer`, council advisors.
Opus: main orchestrator only, never a worker.

`developer`, `debugger`, `tester` carry `disallowedTools: Agent` — nested delegation blocked.
L0/L1 run directly in the main session; L2 delegates up to 3 agents only when justified;
L3 plans first, then up to 4 in phases. Max 4 concurrent including council.

**Configured** precedence: per-invocation > frontmatter > `CLAUDE_CODE_SUBAGENT_MODEL` > parent,
with `CLAUDE_CODE_SUBAGENT_MODEL_FORCE` unset. **Effective runtime model identity is unverified**
and not observable from hook payloads — never claim which model served a request.

## Skills and plugins

`frontend-design` (aesthetics), `tailwind-design-system` (tokens/components, needs Tailwind),
`vercel-react-best-practices` (React/Next performance), `web-design-guidelines` (read-only a11y/UX
audit), `find-skills` (discovery), `grill-me` (`disable-model-invocation: true`, manual only).
Each description carries mutual non-activation redirects to prevent overlapping loads.

Ponytail governs implementation, Caveman communication, main session orchestration. Both are
injected by plugin hooks at SessionStart/SubagentStart — never re-invoke via the Skill tool.

## Security controls

- `protect-files.cjs` (PreToolUse) — denies writes to secrets, keys, cloud creds, `.git` internals,
  and `~/.claude/settings.json`. Shell protection is heuristic; symlinks and MCP writes are not covered.
- `reviewer` (never `cavecrew-reviewer`) is mandatory for any auth, credentials, secrets, or
  data-schema change, at any level.
- `researcher` must never send proprietary code, internal paths, or corporate detail externally.
- PreCompact snapshots carry no transcript, source, or free-text project/branch values; restoration
  is same-session + same-project only, ≤1,024 B, and never fires on startup/resume/clear/fork.
- No MCP servers configured. No webhook configured — ponytail's ledger stays on this machine.

## Verified improvements

Runtime-observed: PreCompact snapshot creation and SessionStart `additionalContext` acceptance
(debug-log evidence); `disallowedTools: Agent` removing the Agent tool from workers; Ponytail
`Skill` load inside a subagent; `node --check` JSX false positive and its fix.

Static/byte-measured: CLAUDE.md 7,509 → 5,178 B (−31.0%); user-owned always-loaded
10,766 → 8,435 B (−21.7%); regression 62 → 68 tests.

## Known limitations

- Concurrency cap, one-writer-per-file, and task classification are instruction-level, not enforced.
- Effective runtime model identity unverifiable (`runtime_model` is always `"unknown"`).
- TypeScript has no syntax check; such files report SKIPPED rather than passing silently.
- Quality gate verifies syntax only and never runs project test suites.
- Retry budget is per-fingerprint, not per-session.
- Byte reductions are not measured token or latency savings; no runtime benchmark was run.
- Phase-3E's 63-test suite was never backed up, so the 63→62 change is explained but not diffable.

## Maintenance policy

Learn only from verified outcomes, never from assumptions. Verify any remembered file path, symbol,
or flag still exists before acting on it. Review recurring failures before proposing a change.
Require explicit approval for any `settings.json`, security-policy, model-routing, permission, or
plugin change. Never autonomously rewrite global instructions, agents, hooks, or permissions.
No scheduled audits — review only when a defect or a real need appears.

## Backup and rollback

Backups live in `~/.claude/backups/<area>-<timestamp>/`. Restore pattern:

```powershell
Copy-Item "$env:USERPROFILE\.claude\backups\<dir>\<file>" "$env:USERPROFILE\.claude\<dest>" -Force
```

Verify after any hook change: `node ~/.claude/hooks/_selftest.cjs`
Re-register hooks idempotently (does not run by itself): `node ~/.claude/hooks/_register.cjs`
