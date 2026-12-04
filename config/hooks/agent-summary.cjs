"use strict";
// Local viewer for logs/agents.jsonl.
//   node %USERPROFILE%\.claude\hooks\agent-summary.cjs [-n 30] [--session ID]

const fs = require("fs");
const path = require("path");
const { LOGS_DIR } = require("./lib.cjs");

const argv = process.argv.slice(2);
const arg = (f, d) => {
  const i = argv.indexOf(f);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};
const limit = parseInt(arg("-n", "30"), 10) || 30;
const sessionFilter = arg("--session", null);

const files = [path.join(LOGS_DIR, "agents.jsonl.2"), path.join(LOGS_DIR, "agents.jsonl.1"), path.join(LOGS_DIR, "agents.jsonl")];
let rows = [];
for (const f of files) {
  try {
    for (const line of fs.readFileSync(f, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        rows.push(JSON.parse(line));
      } catch {}
    }
  } catch {}
}
if (sessionFilter) rows = rows.filter((r) => r.session_id === sessionFilter);

if (!rows.length) {
  console.log("No agent activity logged yet.");
  process.exit(0);
}

const starts = new Map();
const runs = [];
for (const r of rows) {
  if (r.event === "SubagentStart") starts.set(r.agent_id, r);
  else if (r.event === "SubagentStop") {
    const s = starts.get(r.agent_id);
    starts.delete(r.agent_id);
    runs.push({
      start: s ? s.ts : "unknown",
      stop: r.ts,
      type: r.agent_type,
      model: r.configured_model,
      runtime: r.runtime_model,
      ms: r.duration_ms,
      status: r.status,
      project: r.project,
      session: r.session_id,
    });
  }
}

const pad = (s, n) => String(s).slice(0, n).padEnd(n);
console.log(`Agent runs (last ${limit}) — log: ${path.join(LOGS_DIR, "agents.jsonl")}\n`);
console.log(
  pad("STARTED", 20) + pad("AGENT", 14) + pad("CONFIGURED", 18) + pad("RUNTIME", 9) + pad("DUR", 9) + pad("STATUS", 11) + "PROJECT"
);
for (const r of runs.slice(-limit)) {
  console.log(
    pad(r.start.replace("T", " ").slice(0, 19), 20) +
      pad(r.type, 14) +
      pad(r.model, 18) +
      pad(r.runtime, 9) +
      pad(r.ms === null || r.ms === undefined ? "?" : (r.ms / 1000).toFixed(1) + "s", 9) +
      pad(r.status, 11) +
      r.project
  );
}

// Still-open starts = running, crashed, or killed before SubagentStop.
if (starts.size) {
  console.log(`\nIncomplete (no SubagentStop recorded): ${starts.size}`);
  for (const s of starts.values()) {
    console.log(`  ${s.ts}  ${s.agent_type}  ${s.project}  agent_id=${s.agent_id}`);
  }
}

// Peak concurrency, by walking start/stop events in time order.
const evts = rows
  .map((r) => ({ t: Date.parse(r.ts) || 0, d: r.event === "SubagentStart" ? 1 : -1 }))
  .sort((a, b) => a.t - b.t);
let cur = 0;
let peak = 0;
for (const e of evts) {
  cur += e.d;
  if (cur > peak) peak = cur;
}
console.log(`\nTotal runs: ${runs.length}   Peak concurrent agents: ${peak}`);
console.log(`Runtime model is never reported by the hook payload; "unknown" is expected.`);
