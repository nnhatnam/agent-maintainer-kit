#!/usr/bin/env node
/**
 * Install or uninstall the `agent-maintainer-kit` skill for Claude Code and Antigravity.
 *
 * Usage:
 *   node ./bin/install-ai.mjs                   # install global Claude Code skill + Antigravity plugin
 *   node ./bin/install-ai.mjs --local <dir>     # copy repo-local skills into a target repository
 *   node ./bin/install-ai.mjs --uninstall       # remove global Claude Code skill + Antigravity plugin
 *
 * Safety: never reads or modifies `~/.gemini/config/config.json`.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, "..");
const skillSrc = path.join(pkgRoot, "skills", "agent-maintainer-kit", "SKILL.md");
const kitVersion = fs.readFileSync(path.join(pkgRoot, "VERSION"), "utf8").trim();

const args = process.argv.slice(2);
const uninstall = args.includes("--uninstall");
const localIdx = args.indexOf("--local");
const localTarget = localIdx >= 0 ? args[localIdx + 1] : null;
const homeIdx = args.indexOf("--home");
const homeDir = homeIdx >= 0 && args[homeIdx + 1] ? path.resolve(args[homeIdx + 1]) : os.homedir();

function writeFileEnsureDir(dest, content) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, content, "utf8");
  console.log(`installed  ${dest}`);
}

const skillContent = fs.readFileSync(skillSrc, "utf8");

if (localTarget) {
  const root = path.resolve(localTarget);
  writeFileEnsureDir(path.join(root, ".claude", "skills", "agent-maintainer-kit", "SKILL.md"), skillContent);
  writeFileEnsureDir(path.join(root, ".agents", "skills", "agent-maintainer-kit", "SKILL.md"), skillContent);
  console.log(`\nDone! Repo-local agent-maintainer-kit skills added to ${root}.`);
  process.exit(0);
}

const agyPluginDir = path.join(homeDir, ".gemini", "config", "plugins", "agent-maintainer-kit");
const claudeSkillDir = path.join(homeDir, ".claude", "skills", "agent-maintainer-kit");

if (uninstall) {
  let removed = 0;
  for (const dir of [agyPluginDir, claudeSkillDir]) {
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(`removed    ${dir}`);
      removed++;
    }
  }
  if (removed === 0) {
    console.log("nothing to remove (agent-maintainer-kit skill/plugin not installed)");
  }
  process.exit(0);
}

const pluginJson = JSON.stringify(
  {
    name: "agent-maintainer-kit",
    displayName: "Agent Maintainer Kit",
    description:
      "Bootstrap and sync the reusable multi-agent GitHub maintainer playbook (triage, implement, review + atomic locking) into any repository.",
    version: kitVersion,
    suggestedPrompts: [
      "Set up agent-maintainer-kit for this repository and tailor agent-maintainer.config.yml",
      "Check whether this repository is in sync with agent-maintainer-kit",
      "Configure Antigravity Web Cloud Automations for triage, implement, and review roles"
    ]
  },
  null,
  2
);

const pluginReadme = `# Agent Maintainer Kit Plugin

Teaches Antigravity / Gemini and Claude Code how to bootstrap, configure, and sync the reusable \`agent-maintainer-kit\` multi-agent GitHub playbook into any repository.

Installed via \`npm run install-ai\` from \`agent-maintainer-kit\`.
`;

writeFileEnsureDir(path.join(agyPluginDir, "plugin.json"), pluginJson + "\n");
writeFileEnsureDir(path.join(agyPluginDir, "README.md"), pluginReadme);
writeFileEnsureDir(path.join(agyPluginDir, "skills", "agent-maintainer-kit", "SKILL.md"), skillContent);
writeFileEnsureDir(path.join(claudeSkillDir, "SKILL.md"), skillContent);

console.log("\nDone! Claude Code and Antigravity now know how to bootstrap any repo with agent-maintainer-kit.");
