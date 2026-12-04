---
description: Brief session summary and prompt count
model: haiku
effort: low
---

Review the current session and provide a concise summary.

## Output format

### Summary
- 3–5 bullets maximum.
- Focus on outcomes: what changed, what was decided,
  and what remains unfinished.
- No play-by-play or unnecessary details.

### Prompt count
Count the user prompts submitted during this session,
excluding the current `/summary` command itself.

Do not count tool calls, tool results, system messages,
or assistant responses.

If earlier context has been compacted and an exact
count is unavailable, label the count as approximate.
Never present an estimate as an exact count.