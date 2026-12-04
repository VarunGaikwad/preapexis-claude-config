"use strict";
// SubagentStart / SubagentStop hook: record agent activity metadata only.
// Payload fields used (verified against the installed Claude Code schema):
//   SubagentStart: session_id, cwd, agent_id, agent_type
//   SubagentStop:  session_id, cwd, agent_id, agent_type, stop_hook_active
// The payload carries no runtime model, so runtime_model is always "unknown".

const fs = require("fs");
const path = require("path");
const {
  readStdin,
  appendJsonl,
  ensureDir,
  projectLabel,
  safeSessionId,
  LOGS_DIR,
  AGENTS_STATE_DIR,
  CLAUDE_HOME,
} = require("./lib.cjs");

const LOG = path.join(LOGS_DIR, "agents.jsonl");

/** Model declared in the agent definition. Configured, not necessarily used. */
function configuredModel(agentType) {
  if (!agentType) return "unknown";
  const f = path.join(CLAUDE_HOME, "agents", `${agentType}.md`);
  try {
    const head = fs.readFileSync(f, "utf8").slice(0, 2000);
    const m = head.match(/^model:\s*([^\r\n#]+)/m);
    return m ? m[1].trim() : "unknown";
  } catch {
    return "unknown";
  }
}

function markerPath(sessionId, agentId) {
  const safe = String(agentId || "unknown").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  return path.join(AGENTS_STATE_DIR, `${safeSessionId(sessionId)}__${safe}.json`);
}

(async () => {
  const input = await readStdin();
  const event = input.hook_event_name || "";
  if (event !== "SubagentStart" && event !== "SubagentStop") process.exit(0);

  const now = Date.now();
  const rec = {
    ts: new Date(now).toISOString(),
    event,
    session_id: input.session_id || "unknown",
    agent_id: input.agent_id || "unknown",
    agent_type: input.agent_type || "unknown",
    configured_model: configuredModel(input.agent_type),
    runtime_model: "unknown", // not exposed by the hook payload
    project: projectLabel(input.cwd),
  };

  const marker = markerPath(input.session_id, input.agent_id);

  if (event === "SubagentStart") {
    ensureDir(AGENTS_STATE_DIR);
    try {
      // One file per agent id: concurrent agents never contend.
      fs.writeFileSync(marker, JSON.stringify({ start: now }), "utf8");
    } catch {}
  } else {
    let start = null;
    try {
      start = JSON.parse(fs.readFileSync(marker, "utf8")).start;
      fs.unlinkSync(marker);
    } catch {}
    rec.duration_ms = typeof start === "number" ? now - start : null;
    rec.status = start === null ? "unknown" : "completed";
  }

  appendJsonl(LOG, rec);

  // Housekeeping: drop markers older than 24h from crashed or killed agents.
  try {
    for (const f of fs.readdirSync(AGENTS_STATE_DIR)) {
      const p = path.join(AGENTS_STATE_DIR, f);
      if (now - fs.statSync(p).mtimeMs > 86400000) fs.unlinkSync(p);
    }
  } catch {}

  process.exit(0);
})();
