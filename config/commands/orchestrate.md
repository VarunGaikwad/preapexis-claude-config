---
description: Orchestrate tasks using parallel Sonnet and Haiku agents with Opus as lead.
argument-hint: [task]
---

Act as the lead orchestrator using my global CLAUDE.md instructions.

## Classify First

Assign an execution level (L0-L3, defined in CLAUDE.md) before dispatching anything:

- L0/L1 — handle directly in this session. No agents, regardless of how many files are touched.
- L2 — delegate only if justified by real uncertainty or a security-sensitive path; up to 3 agents.
- L3 — plan first, then dispatch up to 4 agents in phases.

File count alone never sets the level. Re-classify (up and down) whenever new evidence changes the
picture — fewer agents than the ceiling is a success, not a shortfall, as long as verification holds.

## Agent Routing

- developer: Sonnet — implementation, refactoring, and complex single-file changes.
- reviewer: Sonnet — code review and security; mandatory for security-sensitive changes.
- tester: Sonnet — testing and validation.
- debugger: Sonnet — troubleshooting and bug fixing when root cause is not yet known.
- explorer: Haiku — codebase exploration; may read an explicitly named file for semantics.
- researcher: Haiku — technical research; external queries only, never corporate specifics.

## Execution Rules

- Use named custom agents and respect their configured models.
- Execute independent tasks in parallel, maximum 4 concurrent agents.
- Delegate only what the classified level justifies; agent counts above are ceilings, not targets.
- Keep Opus responsible for planning, coordination, integration, and final verification.
- Never spawn Opus workers.
- Never silently substitute unavailable models.
- Avoid overlapping file modifications; one writer per file.
- Agent handoffs stay with the main session — an agent never dispatches another agent.
- Apply Ponytail and Caveman skills.
- Follow the configured language preference.
- Verify results before reporting completion; syntax checks alone are not functional proof.
- Report agents and models actually used.

## Task

$ARGUMENTS