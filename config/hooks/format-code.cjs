"use strict";
// PostToolUse hook: format the one file Claude just wrote, using only the
// formatter the project already has. Also records the file in the session's
// touched list, which quality-gate.cjs and preserve-context.cjs read.

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const {
  readStdin,
  normalize,
  findProjectRoot,
  appendTouched,
  readJson,
  CLAUDE_HOME,
} = require("./lib.cjs");

const TIMEOUT = 10000;
const SKIP_DIRS =
  /\/(node_modules|\.git|dist|build|out|target|vendor|\.venv|venv|__pycache__|\.next|coverage|bin|obj)\//;
const GENERATED = /(\.min\.(js|css)|\.lock|-lock\.json|\.generated\.[^/]+|\.d\.ts)$/;
const TEXT_EXT =
  /\.(js|jsx|mjs|cjs|ts|tsx|json|jsonc|css|scss|less|html|md|yaml|yml|py|go|rs|cs)$/;

function bin(root, name) {
  for (const ext of process.platform === "win32" ? [".cmd", ".exe", ""] : [""]) {
    const p = path.join(root, "node_modules", ".bin", name + ext);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function onPath(name) {
  try {
    const which = process.platform === "win32" ? "where" : "which";
    execFileSync(which, [name], { stdio: "ignore", timeout: 3000 });
    return name;
  } catch {
    return null;
  }
}

function has(root, ...names) {
  return names.some((n) => fs.existsSync(path.join(root, n)));
}

function prettierConfigured(root) {
  if (
    has(
      root,
      ".prettierrc",
      ".prettierrc.json",
      ".prettierrc.js",
      ".prettierrc.cjs",
      ".prettierrc.yaml",
      ".prettierrc.yml",
      "prettier.config.js",
      "prettier.config.cjs",
      "prettier.config.mjs"
    )
  )
    return true;
  const pkg = readJson(path.join(root, "package.json"), {});
  return pkg && pkg.prettier !== undefined;
}

/** Returns [command, args] or null. Never installs anything. */
function pickFormatter(root, file, ext) {
  if (/^\.(js|jsx|mjs|cjs|ts|tsx|json|jsonc|css|scss|less|html|md|yaml|yml)$/.test(ext)) {
    if (has(root, "biome.json", "biome.jsonc")) {
      const b = bin(root, "biome");
      if (b) return [b, ["format", "--write", file]];
    }
    if (prettierConfigured(root)) {
      const p = bin(root, "prettier");
      if (p) return [p, ["--write", file]];
    }
    return null;
  }
  if (ext === ".py") {
    if (!has(root, "pyproject.toml", "ruff.toml", ".ruff.toml", "setup.cfg")) return null;
    const r = bin(root, "ruff") || onPath("ruff");
    if (r) return [r, ["format", file]];
    const b = bin(root, "black") || onPath("black");
    if (b) return [b, ["-q", file]];
    return null;
  }
  if (ext === ".go") {
    const g = onPath("gofmt");
    return g ? [g, ["-w", file]] : null;
  }
  if (ext === ".rs") {
    const r = onPath("rustfmt");
    return r ? [r, ["--edition", "2021", file]] : null;
  }
  if (ext === ".cs") {
    // Only when the project actually ships a format config.
    if (!has(root, ".editorconfig")) return null;
    const d = onPath("dotnet");
    return d ? [d, ["format", "--include", file, "--no-restore", "--verbosity", "quiet"]] : null;
  }
  return null;
}

function recordTouched(sessionId, file) {
  // Append-only: concurrency-safe under parallel agents (same pattern as agents.jsonl).
  // Readers (quality-gate.cjs, preserve-context.cjs) dedupe and cap on read.
  appendTouched(sessionId, file);
}

(async () => {
  const input = await readStdin();
  const tool = input.tool_name || "";
  if (!["Write", "Edit", "MultiEdit", "NotebookEdit", "Update"].includes(tool)) process.exit(0);

  const ti = input.tool_input || {};
  const raw = ti.file_path || ti.notebook_path || ti.path;
  if (!raw) process.exit(0);

  const abs = path.resolve(input.cwd || process.cwd(), raw);
  const norm = normalize(abs);
  const homeNorm = normalize(CLAUDE_HOME);

  if (norm.startsWith(homeNorm + "/")) process.exit(0); // never touch global config
  if (SKIP_DIRS.test(norm) || GENERATED.test(norm)) process.exit(0);
  if (!TEXT_EXT.test(norm)) process.exit(0);
  if (!fs.existsSync(abs)) process.exit(0);

  recordTouched(input.session_id, abs);

  const root = findProjectRoot(abs);
  if (!root) process.exit(0);

  const picked = pickFormatter(root, abs, path.extname(norm));
  if (!picked) process.exit(0);

  try {
    execFileSync(picked[0], picked[1], {
      cwd: root,
      timeout: TIMEOUT,
      stdio: "ignore",
      windowsHide: true,
    });
  } catch (e) {
    const name = path.basename(picked[0]);
    process.stderr.write(`[format-code] ${name} failed on ${path.basename(abs)}\n`);
  }
  process.exit(0);
})();
