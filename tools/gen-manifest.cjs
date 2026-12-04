"use strict";
// Regenerates manifest.json for this package: SHA-256 + byte size of every tracked file.
// install.ps1 / verify.ps1 / uninstall.ps1 all read manifest.json as their source of truth
// for package integrity and the install/uninstall allowlist (entries under config/).
//
// Run from the package root after any change to a tracked file:
//   node tools/gen-manifest.cjs
//
// Excludes: .git internals, and anything that should never be hashed into a shipped
// manifest (backups, archives, local test destinations) even if accidentally present.
const fs = require("fs"), path = require("path"), crypto = require("crypto");

const root = path.resolve(__dirname, "..");
const EXCLUDE_DIRS = new Set([".git", "backups", "pkg-build", "test-dest", "node_modules"]);
const EXCLUDE_FILES = /\.zip$|\.tar\.gz$|\.7z$|\.bak$|\.bak\.\d|backup-manifest\.json$/i;

const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (EXCLUDE_DIRS.has(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    const rel = path.relative(root, p).split(path.sep).join("/");
    if (rel === "manifest.json") continue;
    if (EXCLUDE_FILES.test(rel)) continue;
    files.push(rel);
  }
})(root);
files.sort();

const pkgVersion = fs.existsSync(path.join(root, "VERSION"))
  ? fs.readFileSync(path.join(root, "VERSION"), "utf8").trim()
  : "0.0.0";

const m = {
  name: "preapexis-claude-config",
  version: pkgVersion,
  generated: new Date().toISOString().slice(0, 10),
  requires: { node: ">=18", claudeCode: ">=2.1.0", os: "Windows", powershell: ">=5.1", git: "optional" },
  plugins: [
    { name: "ponytail", marketplace: "DietrichGebert/ponytail", install: "/plugin install ponytail@ponytail", bundled: false },
    { name: "caveman", marketplace: "JuliusBrussee/caveman", install: "/plugin install caveman@caveman", bundled: false },
  ],
  files: files.map((f) => {
    const buf = fs.readFileSync(path.join(root, f));
    return { path: f, bytes: buf.length, sha256: crypto.createHash("sha256").update(buf).digest("hex") };
  }),
};
fs.writeFileSync(path.join(root, "manifest.json"), JSON.stringify(m, null, 2) + "\n");
console.log(`manifest.json regenerated: ${files.length} files, version ${pkgVersion}`);
