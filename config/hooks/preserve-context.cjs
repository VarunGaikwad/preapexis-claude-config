"use strict";
// PreCompact hook: snapshot cheap, verified session facts before compaction.
// It copies no transcript, no source code and no file contents.
// Retrieve a snapshot with:
//   node %USERPROFILE%\.claude\hooks\preserve-context.cjs --show

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const {
  readStdin,
  readJson,
  writeJson,
  readTouched,
  safeSessionId,
  projectLabel,
  pruneDir,
  ensureDir,
  SESSIONS_DIR,
  LOGS_DIR,
} = require("./lib.cjs");

const MAX_SNAPSHOTS = 30;

function gitBranch(cwd) {
  try {
    return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd,
      timeout: 3000,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
      windowsHide: true,
    }).trim();
  } catch {
    return "unknown";
  }
}

function agentActivity(sessionId) {
  const out = [];
  try {
    for (const line of fs.readFileSync(path.join(LOGS_DIR, "agents.jsonl"), "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const r = JSON.parse(line);
        if (r.session_id === sessionId) out.push(r);
      } catch {}
    }
  } catch {}
  return out
    .filter((r) => r.event === "SubagentStop")
    .slice(-20)
    .map((r) => ({ agent_type: r.agent_type, configured_model: r.configured_model, duration_ms: r.duration_ms, status: r.status }));
}

if (process.argv.includes("--show")) {
  const files = (() => {
    try {
      return fs
        .readdirSync(SESSIONS_DIR)
        .filter((f) => f.endsWith(".precompact.json"))
        .map((f) => ({ f, t: fs.statSync(path.join(SESSIONS_DIR, f)).mtimeMs }))
        .sort((a, b) => b.t - a.t);
    } catch {
      return [];
    }
  })();
  if (!files.length) {
    console.log("No preserved context snapshots.");
  } else {
    console.log(`Snapshots in ${SESSIONS_DIR}:\n`);
    for (const { f } of files.slice(0, 10)) {
      console.log(`--- ${f} ---`);
      console.log(JSON.stringify(readJson(path.join(SESSIONS_DIR, f), {}), null, 2));
    }
  }
  process.exit(0);
}

(async () => {
  const input = await readStdin();
  const sid = input.session_id || "unknown";
  const cwd = input.cwd || process.cwd();

  const touched = readTouched(sid, 50);
  const gate = readJson(path.join(SESSIONS_DIR, `${safeSessionId(sid)}.gate.json`), null);

  const snapshot = {
    session_id: sid,
    ts: new Date().toISOString(),
    trigger: input.trigger || "unknown",
    project: projectLabel(cwd),
    cwd,
    git_branch: gitBranch(cwd),
    modified_files: touched.map((f) => path.relative(cwd, f).replace(/\\/g, "/")),
    agent_activity: agentActivity(sid),
    validation: gate ? { result: gate.result, attempts: gate.attempts, failures: gate.failures || [] } : null,
  };

  ensureDir(SESSIONS_DIR);
  writeJson(path.join(SESSIONS_DIR, `${safeSessionId(sid)}-${Date.now()}.precompact.json`), snapshot);
  pruneDir(SESSIONS_DIR, MAX_SNAPSHOTS, (f) => f.endsWith(".precompact.json"));

  process.exit(0);
})();
