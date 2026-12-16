#!/usr/bin/env node
/**
 * Sync or validate `agent-maintainer-kit` inside any target repository.
 *
 * Usage:
 *   node ./bin/sync-kit.mjs [options]
 *
 * Options:
 *   --target <dir>         Target repository path (default: current working directory)
 *   --repo <owner/name>    Override detected GitHub repo slug
 *   --branch <name>        Override detected default branch (default: main)
 *   --skip-templates       Sync docs & version only; keep existing .github/ Issue & PR templates
 *   --with-sync-workflow   Also install .github/workflows/sync-maintainer-kit.yml
 *   --force-config         Overwrite existing agent-maintainer.config.yml
 *   --labels               Create/update canonical GitHub workflow labels via `gh`
 *   --dry-run              Preview actions without writing files or calling `gh`
 *   --check                Verify installed universal files & agent-maintainer.config.yml (exit 1 on drift)
 *   -h, --help             Show this help message
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const kitRoot = path.resolve(__dirname, "..");
const templatesRoot = path.join(kitRoot, "templates");
const kitVersion = fs.readFileSync(path.join(kitRoot, "VERSION"), "utf8").trim();

export const WORKFLOW_LABELS = [
  { name: "agent-triaging", color: "E4E669", description: "Transient triage lock" },
  { name: "agent-triaged", color: "0E8A16", description: "Triaged by maintainer agent" },
  { name: "backlog", color: "C5DEF5", description: "Valid idea deferred for later — see Revisit when criteria" },
  { name: "agent-implement", color: "1D76DB", description: "Human-approved for agent implementation" },
  { name: "in-progress", color: "FBCA04", description: "Claimed and being implemented by an agent" },
  { name: "in-review", color: "5319E7", description: "Draft PR open for review" },
  { name: "agent-reviewing", color: "D4C5F9", description: "Transient PR review lock" },
  { name: "agent-reviewed", color: "006B75", description: "Automated read-only review posted" },
  { name: "agent-fix-requested", color: "E99695", description: "Reviewer found blockers/conflicts — queued for Role B auto-fix" },
  { name: "needs-human-review", color: "D93F0B", description: "Paused: requires human maintainer decision (only when human_in_the_loop: true)" }
];

const USAGE = `agent-maintainer-kit v${kitVersion}

Usage:
  agent-maintainer-kit [options]

Options:
  --target <dir>         Target repository directory (default: cwd)
  --repo <owner/name>    Override detected GitHub repo slug
  --branch <name>        Override detected default branch (default: main)
  --skip-templates       Sync docs & config only; preserve custom .github/ Issue & PR templates
  --with-sync-workflow   Also install .github/workflows/sync-maintainer-kit.yml
  --force-config         Regenerate agent-maintainer.config.yml even if it already exists
  --labels               Create/update the 10 canonical GitHub workflow labels via gh CLI
  --dry-run              Preview planned changes without writing files
  --check                Verify universal docs & agent-maintainer.config.yml are valid and synced
  -h, --help             Show help
`;

function normalize(text) {
  return text.replace(/\r\n/g, "\n");
}

function parseArgs(argv) {
  const opts = {
    target: process.cwd(),
    repo: null,
    branch: null,
    skipTemplates: false,
    withSyncWorkflow: false,
    forceConfig: false,
    labels: false,
    dryRun: false,
    check: false,
    help: false
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") opts.help = true;
    else if (arg === "--init") {
      // Explicit alias for default sync mode
    } else if (arg === "--target" && argv[i + 1]) opts.target = path.resolve(argv[++i]);
    else if (arg === "--repo" && argv[i + 1]) opts.repo = argv[++i];
    else if (arg === "--branch" && argv[i + 1]) opts.branch = argv[++i];
    else if (arg === "--skip-templates") opts.skipTemplates = true;
    else if (arg === "--with-sync-workflow") opts.withSyncWorkflow = true;
    else if (arg === "--force-config") opts.forceConfig = true;
    else if (arg === "--labels") opts.labels = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--check") opts.check = true;
    else {
      throw new Error(`Unknown or incomplete option: ${arg}`);
    }
  }
  return opts;
}

/**
 * Minimal dependency-free parser for flat scalar + string-list YAML used in agent-maintainer.config.yml.
 */
export function parseSimpleConfigYaml(content) {
  const result = {};
  let currentListKey = null;

  for (const rawLine of normalize(content).split("\n")) {
    const line = rawLine.trimEnd();
    if (!line.trim() || line.trim().startsWith("#")) continue;

    const listMatch = line.match(/^\s+-\s+(.*)$/);
    if (listMatch && currentListKey) {
      let val = listMatch[1].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      result[currentListKey].push(val);
      continue;
    }

    const kvMatch = line.match(/^([a-zA-Z0-9_]+):\s*(.*)$/);
    if (kvMatch) {
      const key = kvMatch[1];
      let val = kvMatch[2].trim();
      if (val === "") {
        result[key] = [];
        currentListKey = key;
      } else {
        currentListKey = null;
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        } else if (val === "true") {
          val = true;
        } else if (val === "false") {
          val = false;
        } else if (/^\d+$/.test(val)) {
          val = Number(val);
        }
        result[key] = val;
      }
    }
  }
  return result;
}

export function validateConfig(cfg) {
  const errors = [];
  if (typeof cfg.repo !== "string" || !/^[^/\s]+\/[^/\s]+$/.test(cfg.repo) || cfg.repo === "owner/repo-name") {
    errors.push('`repo` must be a valid "owner/repo-name" slug (not the placeholder).');
  }
  if (typeof cfg.default_branch !== "string" || !cfg.default_branch.trim()) {
    errors.push("`default_branch` must be a non-empty string.");
  }
  if (!Array.isArray(cfg.rules_files) || cfg.rules_files.length === 0) {
    errors.push("`rules_files` must list at least one file (e.g., GEMINI.md, CLAUDE.md, README.md).");
  }
  if (!Array.isArray(cfg.verify_commands) || cfg.verify_commands.length === 0) {
    errors.push("`verify_commands` must list at least one verification command.");
  }
  if (typeof cfg.max_items_per_run !== "number" || cfg.max_items_per_run < 1) {
    errors.push("`max_items_per_run` must be a positive integer.");
  }
  if (typeof cfg.max_fix_retries !== "number" || cfg.max_fix_retries < 0) {
    errors.push("`max_fix_retries` must be a non-negative integer.");
  }
  if (cfg.auto_implement !== undefined && !["none", "bugs", "all"].includes(cfg.auto_implement)) {
    errors.push('`auto_implement` must be one of "none", "bugs", or "all".');
  }
  if (cfg.auto_merge !== undefined && typeof cfg.auto_merge !== "boolean") {
    errors.push("`auto_merge` must be a boolean (true or false).");
  }
  if (cfg.review_non_draft_prs !== undefined && typeof cfg.review_non_draft_prs !== "boolean") {
    errors.push("`review_non_draft_prs` must be a boolean (true or false).");
  }
  if (cfg.human_in_the_loop !== undefined && typeof cfg.human_in_the_loop !== "boolean") {
    errors.push("`human_in_the_loop` must be a boolean (true or false).");
  }
  return errors;
}

export function parseGitHubSlug(remoteUrl) {
  if (!remoteUrl) return null;
  const trimmed = remoteUrl.trim();
  const httpsMatch = trimmed.match(/github\.com[/:]([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i);
  if (httpsMatch) {
    return `${httpsMatch[1]}/${httpsMatch[2]}`;
  }
  return null;
}

function detectGitRemoteSlug(targetDir) {
  try {
    const url = execFileSync("git", ["-C", targetDir, "remote", "get-url", "origin"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    });
    return parseGitHubSlug(url);
  } catch {
    return null;
  }
}

function detectDefaultBranch(targetDir) {
  try {
    const ref = execFileSync("git", ["-C", targetDir, "symbolic-ref", "refs/remotes/origin/HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
    const parts = ref.split("/");
    return parts[parts.length - 1] || "main";
  } catch {
    return "main";
  }
}

export function detectProjectDefaults(targetDir, overrides = {}) {
  const repo = overrides.repo || detectGitRemoteSlug(targetDir) || `owner/${path.basename(targetDir)}`;
  const defaultBranch = overrides.branch || detectDefaultBranch(targetDir) || "main";

  const candidateRules = [
    "GEMINI.md",
    "CLAUDE.md",
    "CONTRIBUTING.md",
    "docs/architecture.md",
    "docs/components.md",
    "README.md"
  ];
  const rulesFiles = candidateRules.filter((rel) => fs.existsSync(path.join(targetDir, rel)));
  if (rulesFiles.length === 0) {
    rulesFiles.push("README.md");
  }

  let verifyCommands = [];
  let ignorePaths = [];
  let rejectCriteria = [
    "Junk, low-effort, gimmicky, or unsafe/inappropriate requests lacking a concrete use case",
    "One-off app-specific logic that does not belong in this repository",
    "Duplicates an existing capability or standard dependency without clear value",
    "Introduces disproportionate complexity or unapproved runtime dependencies"
  ];
  let deferCriteria = [
    "Blocked by an upstream library release or missing prerequisite feature",
    "Premature abstraction with only one hypothetical consumer so far",
    "Valid nice-to-have whose maintenance cost outweighs immediate urgency"
  ];

  const pkgJsonPath = path.join(targetDir, "package.json");
  const goModPath = path.join(targetDir, "go.mod");
  const pyprojectPath = path.join(targetDir, "pyproject.toml");
  const requirementsPath = path.join(targetDir, "requirements.txt");
  const entries = fs.existsSync(targetDir) ? fs.readdirSync(targetDir) : [];
  const hasDotnet = entries.some((name) => name.endsWith(".csproj") || name.endsWith(".sln"));

  if (fs.existsSync(pkgJsonPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
      const scripts = pkg.scripts || {};
      if (scripts.check) {
        verifyCommands.push("npm run check");
      } else {
        for (const name of ["typecheck", "lint", "test", "build"]) {
          if (scripts[name]) {
            verifyCommands.push(name === "test" ? "npm test" : `npm run ${name}`);
          }
        }
      }
      if (scripts["build:standalone"] && scripts["test:standalone"]) {
        verifyCommands.push("npm run build:standalone && npm run test:standalone");
      }
      ignorePaths = ["node_modules/", "dist/", "package-lock.json"];
      if (scripts["build:standalone"]) {
        ignorePaths.push("dist-standalone/");
      }
    } catch {
      verifyCommands.push("npm test");
      ignorePaths = ["node_modules/", "dist/", "package-lock.json"];
    }
  } else if (fs.existsSync(goModPath)) {
    verifyCommands = ["go vet ./...", "go test ./..."];
    ignorePaths = ["vendor/", "bin/"];
  } else if (hasDotnet) {
    verifyCommands = ["dotnet build", "dotnet test"];
    ignorePaths = ["bin/", "obj/"];
  } else if (fs.existsSync(pyprojectPath) || fs.existsSync(requirementsPath)) {
    verifyCommands = ["pytest"];
    ignorePaths = [".venv/", "__pycache__/", "dist/"];
  }

  if (verifyCommands.length === 0) {
    verifyCommands = ["echo \"Configure verify_commands in agent-maintainer.config.yml\""];
  }
  if (ignorePaths.length === 0) {
    ignorePaths = ["node_modules/", "dist/"];
  }

  return {
    repo,
    default_branch: defaultBranch,
    rules_files: rulesFiles,
    verify_commands: verifyCommands,
    reject_criteria: rejectCriteria,
    defer_criteria: deferCriteria,
    ignore_paths: ignorePaths,
    auto_implement: "all",
    auto_merge: true,
    review_non_draft_prs: true,
    human_in_the_loop: false,
    max_items_per_run: 10,
    max_fix_retries: 2,
    stale_triage_minutes: 30,
    stale_progress_hours: 6
  };
}

function formatYamlList(key, items) {
  return `${key}:\n${items.map((item) => `  - ${item}`).join("\n")}`;
}

export function renderConfigYaml(cfg) {
  return [
    "# Per-repository configuration for agent-maintainer-kit",
    "# Universal playbooks (docs/maintainer-agent.md, docs/agent-workflow.md) read this file.",
    "# Re-running sync-kit updates universal templates WITHOUT overwriting this config file.",
    "",
    `repo: ${cfg.repo}`,
    `default_branch: ${cfg.default_branch}`,
    "",
    "# Architecture, coding standards, and API docs agents must read before triaging or coding",
    formatYamlList("rules_files", cfg.rules_files),
    "",
    "# Required verification commands that must pass cleanly before opening any PR",
    formatYamlList("verify_commands", cfg.verify_commands),
    "",
    "# Project-specific criteria for rejecting junk, inappropriate, or out-of-scope requests (wontfix)",
    formatYamlList("reject_criteria", cfg.reject_criteria),
    "",
    "# Criteria for valid ideas that should be parked for later (backlog) instead of built now",
    formatYamlList("defer_criteria", cfg.defer_criteria || []),
    "",
    "# Paths agents must never waste tokens reading",
    formatYamlList("ignore_paths", cfg.ignore_paths),
    "",
    "# Autonomy & human-review gates (preserved across sync-kit upgrades)",
    "# auto_implement: all (default: AI-only triage->implement) | bugs (auto-fix bugs, human reviews enhancements) | none (human reviews all issues)",
    `auto_implement: ${cfg.auto_implement ?? "all"}`,
    "# auto_merge: true (default: AI-only, Role C marks ready & squash-merges when 0 blockers + green CI) | false (Draft PRs, human merges)",
    `auto_merge: ${cfg.auto_merge ?? true}`,
    "# review_non_draft_prs: true (default: Role C reviews ready-for-review PRs even without in-review label) | false (opt-in only)",
    `review_non_draft_prs: ${cfg.review_non_draft_prs ?? true}`,
    "# human_in_the_loop: false (default: zero human interference — auto-fix blockers, sweep merges, auto-close superseded PRs) | true (escalate to needs-human-review)",
    `human_in_the_loop: ${cfg.human_in_the_loop ?? false}`,
    "",
    "# Bounded execution & stale-lock guardrails",
    `max_items_per_run: ${cfg.max_items_per_run}`,
    `max_fix_retries: ${cfg.max_fix_retries}`,
    `stale_triage_minutes: ${cfg.stale_triage_minutes}`,
    `stale_progress_hours: ${cfg.stale_progress_hours}`,
    ""
  ].join("\n");
}

function renderTemplate(relPath, vars) {
  let content = fs.readFileSync(path.join(templatesRoot, relPath), "utf8");
  for (const [token, value] of Object.entries(vars)) {
    content = content.replaceAll(`{{${token}}}`, value);
  }
  return content;
}

function writeManagedFile(targetDir, relPath, content, dryRun) {
  const dest = path.join(targetDir, relPath);
  const exists = fs.existsSync(dest);
  if (exists && normalize(fs.readFileSync(dest, "utf8")) === normalize(content)) {
    return "unchanged";
  }
  if (!dryRun) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, "utf8");
  }
  return exists ? "updated" : "created";
}

function provisionLabels(repo, dryRun) {
  const commands = WORKFLOW_LABELS.map(
    (l) => `gh label create ${l.name} -R ${repo} --color ${l.color} --description "${l.description}" --force`
  );

  if (dryRun) {
    console.log("\n[dry-run] Would run GitHub label setup commands:");
    for (const cmd of commands) console.log(`  ${cmd}`);
    return;
  }

  let ghAvailable = true;
  try {
    execFileSync("gh", ["--version"], { stdio: "ignore" });
  } catch {
    ghAvailable = false;
  }

  if (!ghAvailable) {
    console.log("\nNOTE: `gh` CLI was not found in PATH. Run these commands once where `gh` is authenticated:");
    for (const cmd of commands) console.log(`  ${cmd}`);
    return;
  }

  for (const l of WORKFLOW_LABELS) {
    execFileSync(
      "gh",
      ["label", "create", l.name, "-R", repo, "--color", l.color, "--description", l.description, "--force"],
      { stdio: "inherit" }
    );
  }
  console.log(`\nProvisioned ${WORKFLOW_LABELS.length} workflow labels on ${repo}.`);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(USAGE);
    process.exit(0);
  }

  if (!fs.existsSync(opts.target)) {
    console.error(`ERROR: Target directory does not exist: ${opts.target}`);
    process.exit(1);
  }

  const configPath = path.join(opts.target, "agent-maintainer.config.yml");
  const hasExistingConfig = fs.existsSync(configPath);
  let effectiveConfig;

  if (hasExistingConfig && !opts.forceConfig) {
    effectiveConfig = parseSimpleConfigYaml(fs.readFileSync(configPath, "utf8"));
    if (opts.repo) effectiveConfig.repo = opts.repo;
    if (opts.branch) effectiveConfig.default_branch = opts.branch;
  } else {
    effectiveConfig = detectProjectDefaults(opts.target, { repo: opts.repo, branch: opts.branch });
  }

  const templateVars = {
    REPO: effectiveConfig.repo || "owner/repo-name",
    BASE: effectiveConfig.default_branch || "main",
    KIT_VERSION: `v${kitVersion}`
  };

  const universalFiles = [
    "docs/maintainer-agent.md",
    "docs/agent-workflow.md"
  ];

  const githubTemplateFiles = [
    ".github/ISSUE_TEMPLATE/config.yml",
    ".github/ISSUE_TEMPLATE/question.yml",
    ".github/ISSUE_TEMPLATE/feature_request.yml",
    ".github/ISSUE_TEMPLATE/bug_report.yml",
    ".github/PULL_REQUEST_TEMPLATE.md"
  ];

  const managedFiles = [...universalFiles];
  if (!opts.skipTemplates) {
    managedFiles.push(...githubTemplateFiles);
  }
  if (opts.withSyncWorkflow) {
    managedFiles.push(".github/workflows/sync-maintainer-kit.yml");
  }

  const versionRel = ".github/agent-maintainer.version";
  const versionStamp = `v${kitVersion}\n`;

  if (opts.check) {
    const problems = [];
    if (!hasExistingConfig) {
      problems.push("Missing agent-maintainer.config.yml");
    } else {
      const cfgErrors = validateConfig(effectiveConfig);
      for (const err of cfgErrors) problems.push(`agent-maintainer.config.yml: ${err}`);
    }

    for (const rel of managedFiles) {
      const dest = path.join(opts.target, rel);
      const expected = normalize(renderTemplate(rel, templateVars));
      if (!fs.existsSync(dest)) {
        problems.push(`Missing managed file: ${rel}`);
      } else if (normalize(fs.readFileSync(dest, "utf8")) !== expected) {
        problems.push(`Out of sync with kit v${kitVersion}: ${rel}`);
      }
    }

    const versionFile = path.join(opts.target, versionRel);
    if (!fs.existsSync(versionFile)) {
      problems.push(`Missing version stamp: ${versionRel}`);
    } else if (normalize(fs.readFileSync(versionFile, "utf8")).trim() !== `v${kitVersion}`) {
      problems.push(`Version stamp mismatch in ${versionRel} (expected v${kitVersion})`);
    }

    if (problems.length > 0) {
      console.error("ERROR: agent-maintainer-kit check failed:");
      for (const p of problems) console.error(`  - ${p}`);
      process.exit(1);
    }

    console.log(`OK: ${opts.target} is in sync with agent-maintainer-kit v${kitVersion} (${effectiveConfig.repo}).`);
    process.exit(0);
  }

  const prefix = opts.dryRun ? "[dry-run] " : "";
  console.log(`${prefix}Syncing agent-maintainer-kit v${kitVersion} -> ${opts.target} (${templateVars.REPO})`);

  if (!hasExistingConfig || opts.forceConfig) {
    const status = writeManagedFile(opts.target, "agent-maintainer.config.yml", renderConfigYaml(effectiveConfig), opts.dryRun);
    console.log(`  ${status.padEnd(10)} agent-maintainer.config.yml`);
  } else {
    console.log(`  ${"preserved".padEnd(10)} agent-maintainer.config.yml`);
  }

  for (const rel of managedFiles) {
    const content = renderTemplate(rel, templateVars);
    const status = writeManagedFile(opts.target, rel, content, opts.dryRun);
    console.log(`  ${status.padEnd(10)} ${rel}`);
  }

  const versionStatus = writeManagedFile(opts.target, versionRel, versionStamp, opts.dryRun);
  console.log(`  ${versionStatus.padEnd(10)} ${versionRel}`);

  if (opts.labels) {
    provisionLabels(templateVars.REPO, opts.dryRun);
  }

  if (!opts.dryRun) {
    console.log(`\nDone! Review agent-maintainer.config.yml to refine reject_criteria and verify_commands.`);
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  try {
    main();
  } catch (err) {
    console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
