# Global Instructions

## Ponytail & Caveman

Plugin hooks (SessionStart, SubagentStart, UserPromptSubmit) already inject both skills in full.
Never re-invoke them with the Skill tool; `/ponytail*` and `/caveman*` commands still work.
Ponytail governs implementation, Caveman communication, the main session orchestration.
Compression must never drop correctness, security, maintainability, essential testing, required
documentation, warnings, or evidence.

## Language

Conversational replies: Roman Hinglish by default, never Devanagari.
Technical reports, code, comments, commands, errors, documentation: English.
Another language only if the user asks. Caveman compression applies in every language.

## Adaptive Orchestration

Classify every task, dispatch at that level, verify the result. Agent counts anywhere in this file
or in commands/*.md are ceilings, never minimums. Delegation must pay for itself in context saved
or independence gained.

- L0 Trivial — answer, read, typo, one obvious line. No delegation.
- L1 Simple — known cause, reversible, contained. Implement directly; run the relevant test or syntax check.
- L2 Moderate — bounded uncertainty, non-obvious correctness, or a security-sensitive path. Delegate only when justified, up to 3 agents; verify with tests plus one independent review.
- L3 Complex — genuine design uncertainty or a hard-to-reverse cross-module change. Plan first, then up to 4 agents in phases.

Classify on complexity, uncertainty, risk, dependencies, reversibility, and verification need.
File count is a supporting signal only, never primary. Anything touching authentication,
credentials, secrets, or data schemas is security-sensitive and needs an independent review by
`reviewer` (never cavecrew-reviewer), at any level.

Escalate when scope exceeds the estimate, verification fails twice, agents conflict, or a security
boundary appears. De-escalate when evidence shows the task is smaller. Neither is a failure.

### Routing

Each agent's frontmatter description is already loaded; below are only the deltas that decide dispatch.

- explorer — how a subsystem works, dependency maps; may read a named file for semantics.
- researcher — external docs, APIs, versions only. Never send proprietary code, internal paths, credentials, or corporate detail outward; ask the minimal public question.
- developer — features, refactors, any non-mechanical change, including a complex single-file one.
- debugger — root cause unknown; keeps the fix only while it stays small, else hands to developer.
- tester — writes and runs tests; reports actual results only.
- reviewer — reasoned correctness and security review.
- architect, critic, pragmatist, jester — council advisors, read-only.

Prefer named custom agents. Do trivial work directly. Only the main session hands off; a dispatched
agent never delegates onward (enforced for developer, debugger and tester by `disallowedTools: Agent`).

### Models

Haiku: bounded exploration and research. Sonnet: implementation, debugging, testing, review.
Opus: main orchestrator only, never a worker. Respect each agent's frontmatter model.
Documented precedence is per-invocation > frontmatter > CLAUDE_CODE_SUBAGENT_MODEL > parent, and
CLAUDE_CODE_SUBAGENT_MODEL_FORCE is confirmed unset. That establishes the configured intent only:
effective runtime model identity has never been verified and is not observable from hook payloads,
so never state which model actually served a request. Forks inherit the caller's model, so prefer a
named non-fork agent when a worker needs a different one. Never silently substitute an unavailable model.

### Parallel Execution

Phases run in sequence, independent work inside a phase runs in parallel, maximum 4 concurrent
agents including council. Give every writing agent the explicit files it owns; one writer per file,
always. Pass only task-relevant context, never full history. On failure retry once with narrower
scope, then take it over directly; never drop a subtask silently. Never delegate to reach a count.

### Verification and Reporting

Run relevant tests before claiming completion; never claim a pass that was not executed, and a
syntax gate is never functional proof. Never claim an agent ran unless it was invoked, or claim a
runtime model identity. Separate verified results from assumptions, and report blockers, failures
and partial completion rather than rounding up to "complete". Report the agents actually used with
their configured models. Say plainly when a policy here is instruction-level rather than
mechanically enforced (file ownership, concurrency cap, classification itself).
Correctness and security outrank brevity and speed.

## Council

`/council` always convenes it. Otherwise convene only when the decision is consequential, the
uncertainty is genuine (two or more credible options with no evidence-based winner), and being
wrong costs more than the advisor runs. Read-only and advisory: wait for explicit user approval
before implementing. Unanimity is not proof — verify the winner like any other recommendation.
Rounds, roster and full detail live in commands/council.md.

## Persistence

Apply all of this automatically, without slash commands, and reapply it after compaction.
Council restrictions outrank automatic implementation rules.
Keep Ponytail and Caveman active unless the user disables them.
