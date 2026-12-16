import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  WORKFLOW_LABELS,
  detectProjectDefaults,
  parseGitHubSlug,
  parseSimpleConfigYaml,
  validateConfig
} from "../bin/sync-kit.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const kitRoot = path.resolve(__dirname, "..");
const syncBin = path.join(kitRoot, "bin", "sync-kit.mjs");
const installAiBin = path.join(kitRoot, "bin", "install-ai.mjs");

function makeTempDir(prefix = "agent-kit-test-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runNode(scriptPath, args = []) {
  return execFileSync(process.execPath, [scriptPath, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  });
}

describe("agent-maintainer-kit metadata & helpers", () => {
  it("keeps VERSION file aligned with package.json version", () => {
    const versionFile = fs.readFileSync(path.join(kitRoot, "VERSION"), "utf8").trim();
    const pkg = JSON.parse(fs.readFileSync(path.join(kitRoot, "package.json"), "utf8"));
    assert.equal(pkg.version, versionFile);
  });

  it("parses GitHub slugs from HTTPS, user-scoped HTTPS, and SSH remotes", () => {
    assert.equal(parseGitHubSlug("https://github.com/example-org/example-app.git"), "example-org/example-app");
    assert.equal(parseGitHubSlug("https://user@github.com/example-org/example-app"), "example-org/example-app");
    assert.equal(parseGitHubSlug("git@github.com:nnhatnam/agent-maintainer-kit.git"), "nnhatnam/agent-maintainer-kit");
    assert.equal(parseGitHubSlug("https://gitlab.com/org/repo.git"), null);
  });

  it("parses and validates agent-maintainer.config.yml", () => {
    const raw = `
# comment
repo: nnhatnam/demo-app
default_branch: main
rules_files:
  - GEMINI.md
  - CLAUDE.md
verify_commands:
  - npm run check
auto_implement: bugs
auto_merge: false
max_items_per_run: 10
max_fix_retries: 2
`;
    const parsed = parseSimpleConfigYaml(raw);
    assert.equal(parsed.repo, "nnhatnam/demo-app");
    assert.deepEqual(parsed.rules_files, ["GEMINI.md", "CLAUDE.md"]);
    assert.equal(parsed.auto_implement, "bugs");
    assert.equal(parsed.auto_merge, false);
    assert.equal(parsed.max_items_per_run, 10);
    assert.deepEqual(validateConfig(parsed), []);

    // Omitting optional auto_implement / auto_merge remains valid for backwards compatibility
    const legacyCfg = parseSimpleConfigYaml(`
repo: nnhatnam/legacy-app
default_branch: main
rules_files:
  - README.md
verify_commands:
  - npm test
max_items_per_run: 10
max_fix_retries: 2
`);
    assert.deepEqual(validateConfig(legacyCfg), []);

    // AI-only mode validates cleanly; invalid enum/boolean values fail
    const aiOnlyCfg = parseSimpleConfigYaml(`
repo: nnhatnam/ai-app
default_branch: main
rules_files:
  - README.md
verify_commands:
  - npm test
auto_implement: all
auto_merge: true
max_items_per_run: 10
max_fix_retries: 2
`);
    assert.equal(aiOnlyCfg.auto_merge, true);
    assert.deepEqual(validateConfig(aiOnlyCfg), []);

    const badAutonomy = parseSimpleConfigYaml(`
repo: nnhatnam/bad-app
default_branch: main
rules_files:
  - README.md
verify_commands:
  - npm test
auto_implement: maybe
auto_merge: yes
max_items_per_run: 10
max_fix_retries: 2
`);
    const badAutonomyErrors = validateConfig(badAutonomy);
    assert.equal(badAutonomyErrors.length, 2);

    const bad = parseSimpleConfigYaml("repo: owner/repo-name\ndefault_branch: main\n");
    assert.ok(validateConfig(bad).length >= 3);
  });
});

describe("stack auto-detection", () => {
  it("detects Node/TS, Go, .NET, and Python project defaults", () => {
    const nodeDir = makeTempDir("kit-node-");
    const goDir = makeTempDir("kit-go-");
    const dotnetDir = makeTempDir("kit-dotnet-");
    const pyDir = makeTempDir("kit-py-");

    try {
      fs.writeFileSync(
        path.join(nodeDir, "package.json"),
        JSON.stringify({ scripts: { check: "tsc && vitest", "build:standalone": "node b.mjs", "test:standalone": "node t.mjs" } })
      );
      fs.writeFileSync(path.join(nodeDir, "GEMINI.md"), "# rules");
      const nodeCfg = detectProjectDefaults(nodeDir, { repo: "nnhatnam/node-app" });
      assert.deepEqual(nodeCfg.verify_commands, ["npm run check", "npm run build:standalone && npm run test:standalone"]);
      assert.ok(nodeCfg.rules_files.includes("GEMINI.md"));
      assert.ok(nodeCfg.ignore_paths.includes("dist-standalone/"));
      assert.equal(nodeCfg.max_items_per_run, 10);
      assert.equal(nodeCfg.auto_implement, "all");
      assert.equal(nodeCfg.auto_merge, true);

      fs.writeFileSync(path.join(goDir, "go.mod"), "module example.com/svc\n");
      const goCfg = detectProjectDefaults(goDir, { repo: "nnhatnam/go-svc" });
      assert.deepEqual(goCfg.verify_commands, ["go vet ./...", "go test ./..."]);
      assert.ok(goCfg.ignore_paths.includes("vendor/"));

      fs.writeFileSync(path.join(dotnetDir, "App.csproj"), "<Project />");
      const dotnetCfg = detectProjectDefaults(dotnetDir, { repo: "nnhatnam/dotnet-app" });
      assert.deepEqual(dotnetCfg.verify_commands, ["dotnet build", "dotnet test"]);
      assert.ok(dotnetCfg.ignore_paths.includes("obj/"));

      fs.writeFileSync(path.join(pyDir, "pyproject.toml"), "[project]\nname='x'\n");
      const pyCfg = detectProjectDefaults(pyDir, { repo: "nnhatnam/py-app" });
      assert.deepEqual(pyCfg.verify_commands, ["pytest"]);
      assert.ok(pyCfg.ignore_paths.includes(".venv/"));
    } finally {
      for (const d of [nodeDir, goDir, dotnetDir, pyDir]) fs.rmSync(d, { recursive: true, force: true });
    }
  });
});

describe("sync-kit CLI end-to-end", () => {
  it("supports --dry-run, full sync, config preservation, --check, --skip-templates, --with-sync-workflow, and --labels", () => {
    const dir = makeTempDir("kit-e2e-");
    try {
      fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ scripts: { check: "npm test" } }));
      fs.writeFileSync(path.join(dir, "README.md"), "# Demo\n");

      // 1. Dry run leaves workspace untouched
      const dryOut = runNode(syncBin, ["--target", dir, "--repo", "nnhatnam/demo-repo", "--dry-run", "--labels"]);
      assert.match(dryOut, /\[dry-run\]/);
      assert.equal(fs.existsSync(path.join(dir, "agent-maintainer.config.yml")), false);
      assert.equal(fs.existsSync(path.join(dir, "docs", "maintainer-agent.md")), false);
      for (const l of WORKFLOW_LABELS) {
        assert.ok(dryOut.includes(l.name), `dry-run labels should include ${l.name}`);
      }

      // 2. Full sync + optional sync workflow
      runNode(syncBin, ["--target", dir, "--repo", "nnhatnam/demo-repo", "--with-sync-workflow"]);
      assert.equal(fs.existsSync(path.join(dir, "agent-maintainer.config.yml")), true);
      assert.equal(fs.existsSync(path.join(dir, "docs", "maintainer-agent.md")), true);
      assert.equal(fs.existsSync(path.join(dir, "docs", "agent-workflow.md")), true);
      assert.equal(fs.existsSync(path.join(dir, ".github", "ISSUE_TEMPLATE", "question.yml")), true);
      assert.equal(fs.existsSync(path.join(dir, ".github", "PULL_REQUEST_TEMPLATE.md")), true);
      assert.equal(fs.existsSync(path.join(dir, ".github", "workflows", "sync-maintainer-kit.yml")), true);
      assert.equal(fs.existsSync(path.join(dir, ".github", "agent-maintainer.version")), true);

      // Rendered {{REPO}} placeholder check & 6-point scorecard / backlog / defer_criteria presence
      const qTpl = fs.readFileSync(path.join(dir, ".github", "ISSUE_TEMPLATE", "question.yml"), "utf8");
      assert.ok(qTpl.includes("nnhatnam/demo-repo"));
      assert.equal(qTpl.includes("{{REPO}}"), false);

      const syncedPlaybook = fs.readFileSync(path.join(dir, "docs", "maintainer-agent.md"), "utf8");
      assert.ok(syncedPlaybook.includes("6-Point Maintainer Scorecard"));
      assert.ok(syncedPlaybook.includes("DEFER / PARK FOR LATER (`backlog`"));
      assert.ok(syncedPlaybook.includes("auto_implement: bugs"));
      assert.ok(syncedPlaybook.includes("auto_merge: true"));
      assert.ok(syncedPlaybook.includes("review_non_draft_prs: false"));
      assert.ok(syncedPlaybook.includes("human_in_the_loop: false"));
      assert.ok(syncedPlaybook.includes("Pending Auto-Merge Sweep"));
      assert.ok(syncedPlaybook.includes("agent-fix-requested"));
      const syncedCfg = fs.readFileSync(path.join(dir, "agent-maintainer.config.yml"), "utf8");
      assert.ok(syncedCfg.includes("defer_criteria:"));
      assert.ok(syncedCfg.includes("auto_implement: all"));
      assert.ok(syncedCfg.includes("auto_merge: true"));
      assert.ok(syncedCfg.includes("review_non_draft_prs: true"));
      assert.ok(syncedCfg.includes("human_in_the_loop: false"));
      assert.ok(syncedCfg.includes("max_items_per_run: 10"));
      assert.ok(WORKFLOW_LABELS.some((l) => l.name === "backlog"));
      assert.ok(WORKFLOW_LABELS.some((l) => l.name === "agent-fix-requested"));

      // 3. --check passes cleanly
      const checkOut = runNode(syncBin, ["--target", dir, "--with-sync-workflow", "--check"]);
      assert.match(checkOut, /^OK:/);

      // 4. Customize agent-maintainer.config.yml and verify re-sync PRESERVES it
      const cfgPath = path.join(dir, "agent-maintainer.config.yml");
      const customMarker = "  - Custom rejection rule that must survive upgrades\n";
      fs.appendFileSync(cfgPath, `# keep-me\n`, "utf8");
      const beforeCfg = fs.readFileSync(cfgPath, "utf8").replace(
        "reject_criteria:\n",
        `reject_criteria:\n${customMarker}`
      );
      fs.writeFileSync(cfgPath, beforeCfg, "utf8");

      const resyncOut = runNode(syncBin, ["--target", dir, "--with-sync-workflow"]);
      assert.match(resyncOut, /preserved\s+agent-maintainer\.config\.yml/);
      assert.equal(fs.readFileSync(cfgPath, "utf8"), beforeCfg);

      // 5. Modify a managed doc and verify --check detects drift
      const playbookPath = path.join(dir, "docs", "maintainer-agent.md");
      fs.appendFileSync(playbookPath, "\n<!-- drift -->\n", "utf8");
      assert.throws(() => runNode(syncBin, ["--target", dir, "--check"]), /Out of sync/);

      // 6. Re-sync with --skip-templates restores docs while leaving custom templates untouched
      const customPrTpl = path.join(dir, ".github", "PULL_REQUEST_TEMPLATE.md");
      fs.writeFileSync(customPrTpl, "# Custom PR Template\n", "utf8");
      runNode(syncBin, ["--target", dir, "--skip-templates"]);
      assert.equal(fs.readFileSync(customPrTpl, "utf8"), "# Custom PR Template\n");
      const skipCheckOut = runNode(syncBin, ["--target", dir, "--skip-templates", "--check"]);
      assert.match(skipCheckOut, /^OK:/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("install-ai.mjs", () => {
  it("installs and uninstalls global skills in isolated --home without touching config.json", () => {
    const fakeHome = makeTempDir("kit-home-");
    const localRepo = makeTempDir("kit-local-");
    try {
      runNode(installAiBin, ["--home", fakeHome]);
      const agySkill = path.join(fakeHome, ".gemini", "config", "plugins", "agent-maintainer-kit", "skills", "agent-maintainer-kit", "SKILL.md");
      const claudeSkill = path.join(fakeHome, ".claude", "skills", "agent-maintainer-kit", "SKILL.md");
      const forbiddenConfig = path.join(fakeHome, ".gemini", "config", "config.json");

      assert.equal(fs.existsSync(agySkill), true);
      assert.equal(fs.existsSync(claudeSkill), true);
      assert.equal(fs.existsSync(forbiddenConfig), false);

      runNode(installAiBin, ["--local", localRepo]);
      assert.equal(fs.existsSync(path.join(localRepo, ".claude", "skills", "agent-maintainer-kit", "SKILL.md")), true);
      assert.equal(fs.existsSync(path.join(localRepo, ".agents", "skills", "agent-maintainer-kit", "SKILL.md")), true);

      runNode(installAiBin, ["--uninstall", "--home", fakeHome]);
      assert.equal(fs.existsSync(agySkill), false);
      assert.equal(fs.existsSync(claudeSkill), false);
    } finally {
      fs.rmSync(fakeHome, { recursive: true, force: true });
      fs.rmSync(localRepo, { recursive: true, force: true });
    }
  });
});

describe("examples integrity", () => {
  it("ships valid example stack configs and prompt/workflow guides", () => {
    const expectedDocs = [
      "examples/README.md",
      "examples/prompts/antigravity-web-multi-repo.md",
      "examples/prompts/single-repo-prompts.md",
      "examples/github-actions/agent-triage.yml",
      "examples/github-actions/auto-release.yml"
    ];
    for (const rel of expectedDocs) {
      assert.equal(fs.existsSync(path.join(kitRoot, rel)), true, `missing ${rel}`);
    }

    const configDir = path.join(kitRoot, "examples", "configs");
    const configFiles = fs.readdirSync(configDir).filter((f) => f.endsWith(".yml"));
    assert.ok(configFiles.length >= 4, "expected at least 4 stack config examples");

    for (const file of configFiles) {
      const parsed = parseSimpleConfigYaml(fs.readFileSync(path.join(configDir, file), "utf8"));
      assert.deepEqual(validateConfig(parsed), [], `${file} should pass validateConfig`);
      assert.ok(Array.isArray(parsed.reject_criteria) && parsed.reject_criteria.length > 0, `${file} needs reject_criteria`);
      assert.ok(Array.isArray(parsed.defer_criteria) && parsed.defer_criteria.length > 0, `${file} needs defer_criteria`);
    }
  });
});
