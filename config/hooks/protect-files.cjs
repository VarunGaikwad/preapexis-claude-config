"use strict";
// PreToolUse hook: block writes to secrets and critical configuration.
// Escape hatch: set CLAUDE_HOOKS_ALLOW_SENSITIVE=1 for the Claude Code process.

const { readStdinStrict, normalize, respond, guard, CLAUDE_HOME } = require("./lib.cjs");

guard();

const HOME = normalize(CLAUDE_HOME);

// Templates that are expected to be committed and carry no real secrets.
const ALLOW = [
  /\.env\.(example|sample|template|dist|defaults)$/,
  /\.pub$/,
  /\/\.gitignore$/,
  /\/\.gitattributes$/,
];

const DENY = [
  { re: /(^|\/)\.env$/, why: "environment secrets" },
  { re: /(^|\/)\.env\.[^/]+$/, why: "environment secrets" },
  { re: /\.(pem|key|p12|pfx|jks|keystore|asc|gpg)$/, why: "private key or certificate" },
  { re: /(^|\/)id_(rsa|dsa|ecdsa|ed25519)[^/]*$/, why: "SSH private key" },
  { re: /(^|\/)\.ssh\//, why: "SSH configuration" },
  { re: /(^|\/)\.aws\//, why: "AWS credentials" },
  { re: /(^|\/)\.azure\//, why: "Azure credentials" },
  { re: /(^|\/)\.netrc$/, why: "stored login credentials" },
  { re: /(^|\/)\.npmrc$/, why: "registry auth token" },
  { re: /(^|\/)\.pypirc$/, why: "registry auth token" },
  { re: /(^|\/)(credentials|secrets)(\.[^/]+)?$/, why: "credentials file" },
  { re: /(^|\/)\.credentials\.json$/, why: "credentials file" },
  { re: /(^|\/)foundry[^/]*\.(json|env|ya?ml)$/, why: "Microsoft Foundry credentials" },
  { re: /(^|\/)\.git\/(?!hooks\/)/, why: "Git internal metadata" },
];

// Global Claude Code configuration and auth, protected by exact location.
const GLOBAL_DENY = [
  { p: `${HOME}/settings.json`, why: "global Claude Code settings" },
  { p: `${HOME}/.credentials.json`, why: "Claude Code authentication" },
  { p: `${HOME}/settings.local.json`, why: "local Claude Code settings" },
];

function classify(p) {
  if (!p) return null;
  if (ALLOW.some((re) => re.test(p))) return null;
  for (const g of GLOBAL_DENY) if (p === g.p) return g.why;
  for (const d of DENY) if (d.re.test(p)) return d.why;
  return null;
}

// Tools that take a single file path we can evaluate reliably.
const PATH_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit", "Update"]);

// Shell heuristic only: a mutating verb plus a protected-looking target.
const SHELL_MUTATE =
  /(^|[\s;|&])(rm|mv|cp|tee|truncate|chmod|chown|shred|dd)\s|>>?\s|sed\s+-i|>\s*/;
const SHELL_TARGET =
  /(\.env\b(?!\.(example|sample|template|dist))|\.pem\b|\.pfx\b|\.p12\b|id_rsa|id_ed25519|\.ssh\/|\.netrc|\.npmrc|credentials|\.credentials\.json|settings\.json)/i;

function deny(reason) {
  return respond({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reason,
    },
  });
}

function ask(reason) {
  return respond({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "ask",
      permissionDecisionReason: reason,
    },
  });
}

(async () => {
  try {
    if (process.env.CLAUDE_HOOKS_ALLOW_SENSITIVE === "1") return;

    const input = await readStdinStrict();
    const tool = input.tool_name || "";
    const ti = input.tool_input || {};
    const cwd = input.cwd || process.cwd();

    if (PATH_TOOLS.has(tool)) {
      const p = normalize(ti.file_path || ti.notebook_path || ti.path, cwd);
      const why = classify(p);
      if (why) {
        return deny(
          `Blocked by protect-files hook: this path holds ${why}. ` +
            `Edit it manually, or restart Claude Code with CLAUDE_HOOKS_ALLOW_SENSITIVE=1 ` +
            `for a single intentional maintenance session.`
        );
      }
      return;
    }

    if (tool === "Bash") {
      const cmd = String(ti.command || "");
      if (SHELL_MUTATE.test(cmd) && SHELL_TARGET.test(cmd)) {
        return ask(
          "protect-files hook: this shell command looks like it modifies a secrets or " +
            "credentials file. Confirm before allowing. (Shell inspection is a heuristic, " +
            "not full protection.)"
        );
      }
    }
  } catch {
    // Safe evaluation was not possible: fail closed, never expose exception details.
    return deny(
      "Blocked by protect-files hook: could not safely verify this path is not sensitive " +
        "(internal evaluation error). Edit it manually, or restart Claude Code with " +
        "CLAUDE_HOOKS_ALLOW_SENSITIVE=1 for a single intentional maintenance session."
    );
  }
})();
