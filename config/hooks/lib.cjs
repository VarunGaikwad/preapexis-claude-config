"use strict";
// Shared helpers for the global Claude Code hooks. Node built-ins only.

const fs = require("fs");
const path = require("path");

const CLAUDE_HOME = path.join(__dirname, "..");
const LOGS_DIR = path.join(CLAUDE_HOME, "logs");
const STATE_DIR = path.join(CLAUDE_HOME, "state");
const SESSIONS_DIR = path.join(STATE_DIR, "sessions");
const AGENTS_STATE_DIR = path.join(STATE_DIR, "agents");

function readStdin() {
  return new Promise((resolve) => {
    let buf = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => (buf += d));
    process.stdin.on("end", () => {
      try {
        resolve(JSON.parse(buf));
      } catch {
        resolve({});
      }
    });
    // Never hang if stdin stays open.
    setTimeout(() => resolve({}), 5000).unref();
  });
}

/** Strict variant for security-critical hooks: resolves null when stdin was
 *  malformed, incomplete, or timed out, instead of silently substituting {}.
 *  Callers must fail closed on null — they cannot assume "no input" means
 *  "nothing to protect against". */
function readStdinStrict(timeoutMs = 5000) {
  return new Promise((resolve) => {
    let buf = "";
    let settled = false;
    const done = (v) => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => (buf += d));
    process.stdin.on("end", () => {
      try {
        done(JSON.parse(buf));
      } catch {
        done(null);
      }
    });
    process.stdin.on("error", () => done(null));
    setTimeout(() => done(null), timeoutMs).unref();
  });
}

function ensureDir(d) {
  try {
    fs.mkdirSync(d, { recursive: true });
  } catch {}
}

/** Lowercased, forward-slashed absolute path. Safe for comparison only. */
function normalize(p, cwd) {
  if (typeof p !== "string" || p === "") return "";
  let abs;
  try {
    abs = path.isAbsolute(p) ? p : path.resolve(cwd || process.cwd(), p);
  } catch {
    return "";
  }
  return abs.replace(/\\/g, "/").toLowerCase();
}

/** Walk up from a file looking for a project root marker. */
const ROOT_MARKERS = [
  ".git",
  "package.json",
  "pyproject.toml",
  "go.mod",
  "Cargo.toml",
  "*.sln",
];
function findProjectRoot(startFile) {
  let dir = path.dirname(path.resolve(startFile));
  const root = path.parse(dir).root;
  for (let i = 0; i < 40; i++) {
    for (const m of ROOT_MARKERS) {
      try {
        if (m.startsWith("*")) {
          const ext = m.slice(1);
          if (fs.readdirSync(dir).some((f) => f.endsWith(ext))) return dir;
        } else if (fs.existsSync(path.join(dir, m))) {
          return dir;
        }
      } catch {}
    }
    if (dir === root) break;
    dir = path.dirname(dir);
  }
  return null;
}

/** Stable, non-sensitive project label: the directory name only. */
function projectLabel(cwd) {
  try {
    return path.basename(cwd || process.cwd()) || "unknown";
  } catch {
    return "unknown";
  }
}

function safeSessionId(id) {
  return String(id || "unknown").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
}

/** Append one JSON line, rotating at maxBytes and keeping `keep` old files. */
function appendJsonl(file, obj, maxBytes = 5 * 1024 * 1024, keep = 2) {
  try {
    ensureDir(path.dirname(file));
    try {
      if (fs.statSync(file).size > maxBytes) {
        for (let i = keep; i >= 1; i--) {
          const older = `${file}.${i}`;
          const newer = i === 1 ? file : `${file}.${i - 1}`;
          if (fs.existsSync(newer)) fs.renameSync(newer, older);
        }
      }
    } catch {}
    fs.appendFileSync(file, JSON.stringify(obj) + "\n", "utf8");
  } catch {
    // Logging must never break the session.
  }
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(file, obj) {
  try {
    ensureDir(path.dirname(file));
    fs.writeFileSync(file, JSON.stringify(obj, null, 2), "utf8");
    return true;
  } catch {
    return false;
  }
}

/** Keep only the newest `max` entries matching `filter` in a directory. */
function pruneDir(dir, max, filter = () => true) {
  try {
    const files = fs
      .readdirSync(dir)
      .filter(filter)
      .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    for (const { f } of files.slice(max)) {
      try {
        fs.unlinkSync(path.join(dir, f));
      } catch {}
    }
  } catch {}
}

/** Where a session records the files Claude actually modified (legacy JSON array). */
function touchedFile(sessionId) {
  return path.join(SESSIONS_DIR, `${safeSessionId(sessionId)}.touched.json`);
}

/** Append-only touched-file log: concurrency-safe, replaces read-modify-write. */
function touchedJsonlFile(sessionId) {
  return path.join(SESSIONS_DIR, `${safeSessionId(sessionId)}.touched.jsonl`);
}

function appendTouched(sessionId, file) {
  // Plain append, no rotation: appendJsonl's rename-based rotation can race
  // with a concurrent writer and land an entry in a rotated file that
  // readTouched() never reads back. A single session's touched-file log is
  // naturally bounded (one line per file Claude edits, not per-write), so
  // rotation isn't needed here the way it is for the cross-session agents.jsonl.
  try {
    ensureDir(SESSIONS_DIR);
    fs.appendFileSync(touchedJsonlFile(sessionId), JSON.stringify({ file, ts: Date.now() }) + "\n", "utf8");
  } catch {
    // Tracking must never break the session.
  }
}

/** Merge legacy .touched.json (pre-existing sessions) with the new .touched.jsonl,
 *  dedupe, skip malformed lines, cap at `limit` newest entries. */
function readTouched(sessionId, limit = 200) {
  const seen = new Set();
  const out = [];
  for (const f of readJson(touchedFile(sessionId), { files: [] }).files || []) {
    if (typeof f === "string" && !seen.has(f)) {
      seen.add(f);
      out.push(f);
    }
  }
  try {
    for (const line of fs.readFileSync(touchedJsonlFile(sessionId), "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const rec = JSON.parse(line);
        if (rec && typeof rec.file === "string" && !seen.has(rec.file)) {
          seen.add(rec.file);
          out.push(rec.file);
        }
      } catch {
        // malformed JSONL record: skip, never crash the reader.
      }
    }
  } catch {}
  return out.slice(-limit);
}

/** Emit a hook JSON response. Callers must `return respond(...)`.
 *  Never calls process.exit: that truncates stdout on a Windows pipe. */
function respond(obj) {
  if (obj) process.stdout.write(JSON.stringify(obj));
  process.exitCode = 0;
}

/** A hook crash must never break the session: report briefly, exit 0. */
function guard() {
  const h = (e) => {
    process.stderr.write(`[hook] ${String((e && e.message) || e)}\n`);
    process.exitCode = 0;
  };
  process.on("uncaughtException", h);
  process.on("unhandledRejection", h);
}

module.exports = {
  CLAUDE_HOME,
  LOGS_DIR,
  STATE_DIR,
  SESSIONS_DIR,
  AGENTS_STATE_DIR,
  readStdin,
  readStdinStrict,
  ensureDir,
  normalize,
  findProjectRoot,
  projectLabel,
  safeSessionId,
  appendJsonl,
  readJson,
  writeJson,
  pruneDir,
  touchedFile,
  touchedJsonlFile,
  appendTouched,
  readTouched,
  respond,
  guard,
};
