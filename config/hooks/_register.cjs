"use strict";
// Idempotent registration of the global hooks into ~/.claude/settings.json.
// Merges in place: every unrelated key, plugin and hook is preserved.
//   node %USERPROFILE%\.claude\hooks\_register.cjs

const fs = require("fs");
const path = require("path");

const HOME = path.join(__dirname, "..");
const SETTINGS = path.join(HOME, "settings.json");
const HOOKS = path.join(HOME, "hooks").replace(/\\/g, "/");
const cmd = (f) => `node "${HOOKS}/${f}"`;

const WANT = [
  ["PreToolUse", "Write|Edit|MultiEdit|NotebookEdit|Bash", "protect-files.cjs", 5],
  ["PostToolUse", "Write|Edit|MultiEdit|NotebookEdit", "format-code.cjs", 20],
  ["SubagentStart", "", "agent-logger.cjs", 5],
  ["SubagentStop", "", "agent-logger.cjs", 5],
  ["Stop", "", "quality-gate.cjs", 30],
  ["PreCompact", "", "preserve-context.cjs", 10],
  ["SessionStart", "compact", "restore-context.cjs", 10],
  ["Notification", "", "notify.cjs", 5],
];

// notify.js duplicated these; quality-gate.cjs and notify.cjs replace it.
const SUPERSEDED = /notify\.js/;

const s = JSON.parse(fs.readFileSync(SETTINGS, "utf8"));
s.hooks = s.hooks || {};

let added = 0;
let removed = 0;
for (const [event, matcher, file, timeout] of WANT) {
  const groups = (s.hooks[event] = s.hooks[event] || []);

  // Drop the superseded standalone notifier from the events we now own.
  for (const g of groups) {
    const before = g.hooks.length;
    g.hooks = g.hooks.filter((h) => !(h.type === "command" && SUPERSEDED.test(h.command)));
    removed += before - g.hooks.length;
  }

  const already = groups.some((g) => (g.hooks || []).some((h) => h.type === "command" && String(h.command).includes(file)));
  if (already) continue;

  let group = groups.find((g) => (g.matcher || "") === matcher);
  if (!group) {
    group = matcher ? { matcher, hooks: [] } : { matcher: "", hooks: [] };
    groups.push(group);
  }
  group.hooks.push({ type: "command", command: cmd(file), timeout });
  added++;
}

// Clear out groups left empty by the supersede step.
for (const event of Object.keys(s.hooks)) {
  s.hooks[event] = s.hooks[event].filter((g) => (g.hooks || []).length > 0);
  if (!s.hooks[event].length) delete s.hooks[event];
}

fs.writeFileSync(SETTINGS, JSON.stringify(s, null, 2) + "\n", "utf8");
console.log(`Registered ${added} hook(s), removed ${removed} superseded notify.js registration(s).`);
