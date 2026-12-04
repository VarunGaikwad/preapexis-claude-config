"use strict";
// Notification hook: non-blocking Windows toast when Claude needs attention.
// The toast text is derived from notification_type only — never from the
// prompt, the code or the project path.

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { readStdin, readJson, writeJson, STATE_DIR } = require("./lib.cjs");

const COOLDOWN_MS = 15000;
const STATE = path.join(STATE_DIR, "notify.json");

const MESSAGES = {
  permission_required: "Permission needed",
  permission: "Permission needed",
  idle: "Waiting for your input",
  waiting: "Waiting for your input",
  input_required: "Waiting for your input",
  elicitation: "A tool is asking you a question",
};

function toast(title, message) {
  if (process.platform !== "win32") return;
  const ps = `
    [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
    [Windows.UI.Notifications.ToastNotification, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
    [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime] > $null
    $t = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
    $x = $t.GetElementsByTagName("text")
    $x.Item(0).AppendChild($t.CreateTextNode(${JSON.stringify(title)})) > $null
    $x.Item(1).AppendChild($t.CreateTextNode(${JSON.stringify(message)})) > $null
    $n = [Windows.UI.Notifications.ToastNotification]::new($t)
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier("Claude Code").Show($n)
  `;
  try {
    // Detached: the hook returns immediately, Claude Code is never blocked.
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.unref();
  } catch {
    process.stderr.write("\x07[notify] no desktop notifier available; used terminal bell\n");
  }
}

module.exports = { toast };

// Imported by quality-gate.cjs for the completion toast; only the
// Notification event runs this file as a script.
if (require.main !== module) return;

(async () => {
  const input = await readStdin();
  const type = String(input.notification_type || "").toLowerCase();
  const message = MESSAGES[type] || "Claude needs your attention";

  // Deduplicate: same notification type within the cooldown window is dropped,
  // which also collapses bursts from parallel agents.
  const now = Date.now();
  const prev = readJson(STATE, {});
  if (prev.type === type && now - (prev.ts || 0) < COOLDOWN_MS) process.exit(0);
  writeJson(STATE, { type, ts: now });

  toast("Claude Code", message);
  process.exit(0);
})();
