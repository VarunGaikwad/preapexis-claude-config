"use strict";
// Stop hook: syntax-check the files Claude actually modified this session.
//
// Scope is deliberately narrow (Ponytail): only per-file syntax checks that
// cannot execute project code. It never runs npm scripts, test suites or any
// other project-defined command, because those are untrusted and expensive.
// Read-only sessions (Council, plain conversation) touch no files and are
// skipped automatically, because the touched list is written by format-code.cjs
// on PostToolUse of a write tool.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");
const { readStdin, readJson, writeJson, readTouched, safeSessionId, SESSIONS_DIR, respond, guard } = require("./lib.cjs");

const { toast } = require("./notify.cjs");

guard();

// Completion toast lives here, not in a separate Stop hook, so the user is
// never told "finished" while the gate is still about to block.
function finished() {
  toast("Claude Code", "Claude finished responding");
}

const MAX_ATTEMPTS = 2;
const TIMEOUT = 10000;

// Memoized: a touched list can hold dozens of .py files, and each miss would
// otherwise spawn its own `where`/`which` with a 3 s timeout.
const pathCache = new Map();
function onPath(name) {
  if (pathCache.has(name)) return pathCache.get(name);
  let found;
  try {
    execFileSync(process.platform === "win32" ? "where" : "which", [name], {
      stdio: "ignore",
      timeout: 3000,
    });
    found = true;
  } catch {
    found = false;
  }
  pathCache.set(name, found);
  return found;
}

const JS_EXT = [".js", ".cjs", ".mjs"];

/** [cmd, args] that parses the file without running it, or null if unsupported. */
function syntaxCheck(file) {
  const ext = path.extname(file).toLowerCase();
  if (JS_EXT.includes(ext)) return [process.execPath, ["--check", file]];
  if (ext === ".json") return ["__json__", [file]];
  if (ext === ".py") {
    if (onPath("python")) return ["python", ["-I", "-m", "py_compile", file]];
    if (onPath("python3")) return ["python3", ["-I", "-m", "py_compile", file]];
    return null;
  }
  if (ext === ".go") return onPath("gofmt") ? ["gofmt", ["-e", "-l", file]] : null;
  return null;
}

(async () => {
  const input = await readStdin();

  // Documented recursion guard: we already blocked once in this stop cycle.
  if (input.stop_hook_active === true) return finished();

  const sid = safeSessionId(input.session_id);
  const touched = readTouched(input.session_id, 200).filter((f) => {
    try {
      return fs.statSync(f).isFile();
    } catch {
      return false;
    }
  });

  if (!touched.length) return finished(); // nothing Claude wrote: skip

  const statePath = path.join(SESSIONS_DIR, `${sid}.gate.json`);
  const fingerprint = crypto
    .createHash("sha1")
    .update(
      touched
        .map((f) => {
          try {
            const s = fs.statSync(f);
            return `${f}:${s.size}:${s.mtimeMs}`;
          } catch {
            return f;
          }
        })
        .join("|")
    )
    .digest("hex");

  const prev = readJson(statePath, {});
  if (prev.fingerprint === fingerprint && prev.result === "pass") return finished();
  const attempts = prev.fingerprint === fingerprint ? prev.attempts || 0 : 0;

  const failures = [];
  const unsupported = [];
  const considered = touched.slice(-40);
  const dropped = touched.length - considered.length;
  for (const file of considered) {
    const check = syntaxCheck(file);
    if (!check) {
      unsupported.push(file);
      continue;
    }
    try {
      if (check[0] === "__json__") {
        JSON.parse(fs.readFileSync(file, "utf8"));
      } else {
        const out = execFileSync(check[0], check[1], {
          timeout: TIMEOUT,
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
          encoding: "utf8",
        });
        // gofmt -l prints the name of a file that fails to parse or is unformatted.
        if (check[0] === "gofmt" && out.trim()) throw new Error("gofmt reported issues");
      }
    } catch (e) {
      const raw = String((e.stderr || e.message || "").toString());
      // node --check has no JSX parser, so a React .js/.jsx file is reported as
      // `Unexpected token '<'`. Blocking on that would reject valid source, so
      // treat it as "no checker for this dialect" and surface it as unverified.
      if (JS_EXT.includes(path.extname(file).toLowerCase()) && /Unexpected token '<'/.test(raw)) {
        unsupported.push(file);
        continue;
      }
      const msg = String(raw.trim().split("\n")[0] || "").slice(0, 200);
      failures.push(`${path.basename(file)}: ${msg || "syntax check failed"}`);
    }
  }

  if (!failures.length) {
    const checked = considered.length - unsupported.length;
    writeJson(statePath, { fingerprint, attempts: 0, result: "pass", checked, unsupported: unsupported.length, dropped, ts: new Date().toISOString() });
    finished();
    // Silence means "verified" to the reader, so an empty or partial run has to
    // say so: no check ran, or some files were never looked at.
    if (checked === 0) {
      return respond({
        systemMessage:
          `quality-gate: SKIPPED — no syntax check exists for any of the ` +
          `${considered.length} modified file(s). Nothing was verified.`,
      });
    }
    if (unsupported.length || dropped) {
      const parts = [];
      if (unsupported.length) parts.push(`${unsupported.length} unsupported`);
      if (dropped) parts.push(`${dropped} beyond the 40-file cap`);
      return respond({
        systemMessage: `quality-gate: PARTIAL — ${checked} file(s) checked, ${parts.join(", ")} not verified.`,
      });
    }
    return;
  }

  writeJson(statePath, { fingerprint, attempts: attempts + 1, result: "fail", failures, ts: new Date().toISOString() });

  if (attempts + 1 > MAX_ATTEMPTS) {
    // Retry budget spent: report, do not block again.
    finished();
    return respond({
      systemMessage:
        `quality-gate: ${failures.length} syntax failure(s) still unresolved after ` +
        `${MAX_ATTEMPTS} correction attempts. Not blocking further.\n- ` +
        failures.join("\n- "),
    });
  }

  return respond({
    decision: "block",
    reason:
      `quality-gate found syntax errors in files modified this session ` +
      `(attempt ${attempts + 1}/${MAX_ATTEMPTS}). Fix them, then finish:\n- ` +
      failures.join("\n- "),
  });
})();
