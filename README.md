# agent-maintainer-kit

A **zero-dependency, reusable multi-agent GitHub maintainer playbook** and sync CLI for running autonomous AI coding agents (**Google Antigravity**, **Claude Code**, **GitHub Actions**, etc.) safely across any repository (TypeScript/Node, Go, .NET, Python, and more).

Instead of copy-pasting long prompts or duplicating maintainer rules across every project, keep the universal playbook here and sync it into any repository in one command — while each project maintains only one tiny **`agent-maintainer.config.yml`** file.

---

## Why This Exists

Running autonomous AI agents on GitHub issues usually breaks down in four ways:
1. **Duplicate work & race conditions:** Two agents check open issues at the same time and both implement the same issue or post duplicate comments (GitHub labels are not an atomic mutex).
2. **Low-value / sloppy PRs:** Agents blindly implement junk, gimmicky, out-of-scope, or premature feature requests without pushing back or gatekeeping.
3. **Quota burn:** Agents read huge folders (`node_modules/`, `dist/`, lockfiles) or retry broken builds forever.
4. **Copy-paste drift:** Updating your agent rules means manually editing prompts across every repository.

`agent-maintainer-kit` solves all four with a clean **Universal Playbook + Per-Repo Config** design:
- **Universal playbook (`docs/maintainer-agent.md`)** is identical across every repo and reads your repo's `agent-maintainer.config.yml`.
- **Upgrades never touch your config:** Re-running the sync CLI updates universal playbooks/templates while preserving your custom `agent-maintainer.config.yml`.
- **Self-contained at runtime:** Each synced repo has local copies of its playbooks, so cloud agents inside private projects never need cross-repo access at runtime.

---

## How the Multi-Agent Workflow Works

### 1. Three Strict Roles & Label State Machine

```text
(new open issue, no workflow labels)
   │
   ▼  [Role A: triage]  — 6-point evaluation scorecard (read-only on code)
   ├──► wontfix + agent-triaged            (closed: "not planned" — junk / out-of-scope / bloat)
   ├──► backlog + agent-triaged            (open: valid idea, wrong timing — parked with "Revisit when...")
   ├──► needs-human-review + agent-triaged (open: ambiguous / breaking / needs human decision)
   └──► agent-triaged + agent-implement    (default: AI-only auto-approval; or `agent-triaged` if human gate enabled)
              │
              ▼  [Role B: implement]  — ATOMIC Git branch lock: agent/issue-<N>
         in-progress ──(fails verify_commands after retries)──► needs-human-review
              │
              ▼  [Draft PR opened with "Closes #<N>"]
          in-review
              │
              ▼  [Role C: review]  — fresh-context read-only PR critic
        agent-reviewed  (+ needs-human-review if blockers found)
              │
              ▼  [Default `auto_merge: true`: Role C marks ready & squash-merges after 0 blockers + green CI]
           merged
```

### 2. Senior Engineering Gatekeeping (6-Point Scorecard)
Before recommending code for any feature request, the **Triage Agent** explicitly scores:
1. **Problem Validity** — Real, concrete need vs. vague wish, spam, or gimmick.
2. **Repo Fit & Boundaries** — Checks your repo's `reject_criteria` (e.g., duplicates an upstream library or belongs in a consuming app).
3. **Value vs. Maintenance Cost** — Rejects disproportionate API surface bloat or bundle overhead.
4. **Timing & Readiness ("Now vs. Later")** — Checks your repo's `defer_criteria`; parks valid-but-premature or blocked ideas cleanly in **`backlog`** with concrete **"Revisit when..."** unblock conditions instead of coding them prematurely.
5. **Smallest Possible Solution** — Prefers docs, composition, or one tiny prop over a new subsystem.
6. **Appropriateness & Safety** — Rejects unsafe, off-topic, or policy-violating requests.

### 3. Collision-Free Multi-Agent Locking
- **Implementation Agents (`implement`) — Server-Atomic Git Branch Lock:**
  Every implementer contends on the exact deterministic branch name **`agent/issue-<number>`** using a **non-force** `git push -u origin agent/issue-<number>` before writing any code. Because GitHub's ref creation is atomic on the server, **strictly one agent wins** and any concurrent agent gets rejected (`fetch first`) and moves on cleanly.
- **Triage & Reviewer Agents (`triage`, `review`) — Server-Ordered Comment-ID Tie-Breaker:**
  Agents apply a transient lock label (`agent-triaging` / `agent-reviewing`), post `<!-- agent-claim: role=<role> run=<RUN_ID> -->`, wait 5 seconds, re-fetch comments, and sort by GitHub's monotonically increasing server comment `id`. **Only the lowest comment `id` wins**; later claimants exit silently.
- **Stale Lock Recovery:**
  Stuck transient locks (> 30 min) or abandoned `in-progress` branches with no PR (> 6 hours) escalate to `needs-human-review` — agents never force-push or delete another agent's remote branch.

---

## Quick Start

Requires **Node.js 18+** (zero external npm packages installed).

### 1. Preview changes in any target repository (`--dry-run`)
```bash
npx github:nnhatnam/agent-maintainer-kit#v1.2.0 --target . --dry-run
```

### 2. Bootstrap a repository
```bash
# Full setup (docs + Issue/PR templates + auto-detected agent-maintainer.config.yml)
npx github:nnhatnam/agent-maintainer-kit#v1.2.0 --target .

# Keep your existing custom .github/ISSUE_TEMPLATE and PULL_REQUEST_TEMPLATE.md
npx github:nnhatnam/agent-maintainer-kit#v1.2.0 --target . --skip-templates

# Also add manual GitHub Actions sync workflow and create the 9 workflow labels via gh
npx github:nnhatnam/agent-maintainer-kit#v1.2.0 --target . --with-sync-workflow --labels
```

*(You can also run from a local clone: `node /path/to/agent-maintainer-kit/bin/sync-kit.mjs --target /path/to/your-repo`.)*

### 3. Review & customize `agent-maintainer.config.yml`
On first run, `sync-kit` auto-detects your GitHub slug (`origin`), default branch, existing rule docs (`GEMINI.md`, `CLAUDE.md`, `CONTRIBUTING.md`, `docs/`), and stack verification commands (**Node/TS**, **Go**, **.NET**, **Python**). Customize `reject_criteria` and `defer_criteria` for your project:

```yaml
repo: your-org/your-repo
default_branch: main

rules_files:
  - GEMINI.md
  - CLAUDE.md
  - CONTRIBUTING.md
  - docs/architecture.md

verify_commands:
  - npm run check

reject_criteria:
  - Junk, low-effort, gimmicky, or unsafe requests lacking a concrete use case
  - One-off app logic that does not belong in this repository
  - Duplicates an upstream dependency without clear value

defer_criteria:
  - Premature abstraction with only one consumer so far
  - Blocked by an upstream library release or missing prerequisite

ignore_paths:
  - node_modules/
  - dist/
  - package-lock.json

# Autonomy & human-review gates (preserved across sync-kit upgrades)
auto_implement: all        # all (default) | bugs | none
auto_merge: true           # true (default) | false
review_non_draft_prs: true # true (default: reviews ready PRs too) | false (opt-in only)
human_in_the_loop: false   # false (default: zero human interference) | true (escalate edge cases to needs-human-review)

max_items_per_run: 10
max_fix_retries: 2
stale_triage_minutes: 30
stale_progress_hours: 6
```

### 4. Verify sync status (great for CI)
```bash
npx github:nnhatnam/agent-maintainer-kit#v1.2.0 --target . --check
# Add --skip-templates if your repo keeps custom Issue/PR templates
```

---

## Autonomy & Human Review Modes

By default, `agent-maintainer-kit` runs in **AI-Only mode (no human review required)**:
- Role A (`triage`) evaluates every bug and enhancement against the 6-point scorecard and automatically adds `agent-implement` to valid, non-breaking issues.
- Role B (`implement`) acquires the atomic branch lock, passes all `verify_commands`, and opens a **Draft PR** (`in-review`).
- Role C (`review`) runs an independent fresh-context audit; if **0 Blocking Issues** and **0 failing CI checks** are found, it marks the PR ready (`gh pr ready`) and squash-merges it automatically (`gh pr merge --auto --squash --delete-branch`).

All autonomy settings live in **`agent-maintainer.config.yml`** (never hardcoded in `docs/maintainer-agent.md`), so your choice **persists permanently across every future `sync-kit` upgrade**:

| Mode | `auto_implement` | `auto_merge` | Bugs | Enhancements | PR Merge |
|---|---|---|---|---|---|
| **1 · Default — AI-Only (No Human Review)** | `all` | `true` | Triage auto-adds `agent-implement` | Triage auto-adds `agent-implement` | Role C marks ready & squash-merges after 0 blockers + green CI |
| **2 · Auto-Fix Bugs, Human Reviews Enhancements Only** | `bugs` | `false` | Triage auto-adds `agent-implement` | Human adds `agent-implement` | Human merges *(or keep `auto_merge: true` to auto-merge clean PRs)* |
| **3 · Full Human Review (Bugs, Enhancements & Merges)** | `none` | `false` | Human adds `agent-implement` | Human adds `agent-implement` | Human merges |

### Default AI-Only Setup (One-Time GitHub Repo Settings)

To let Role C merge PRs cleanly with zero human steps on GitHub:
- **Settings → General → Pull Requests:** Enable **Allow squash merging**, **Allow auto-merge**, and **Automatically delete head branches**.
- **Settings → Branches / Rulesets (`main`):** Require your CI status checks to pass, and **do not require a human PR approval** (GitHub blocks an account from approving its own PR unless Role B and Role C authenticate as two separate GitHub accounts/Apps).

Built-in safety circuit breakers stay active even in AI-only mode:
- The **6-Point Maintainer Scorecard** still rejects junk (`wontfix`), parks premature ideas (`backlog`), and escalates ambiguous, breaking, or unsafe requests to `needs-human-review`.
- Role B still opens a **Draft PR** first so nothing can merge before Role C finishes its independent fresh-context audit.
- Role C **never merges** if any Blocking Issue is found, if `needs-human-review` is present, or if any CI check fails, and **never** uses `--force` or `--admin`.

### Optional: Re-Enable Human Review (Enhancements Only or Everything)

Edit **`agent-maintainer.config.yml`** in your target repository (do **not** hand-edit `docs/maintainer-agent.md`, which gets overwritten on kit upgrades):

- **Keep bugs fully automated, review enhancements only:**
  ```yaml
  auto_implement: bugs
  auto_merge: false
  ```
- **Require human review for both bugs and enhancements (and manual PR merges):**
  ```yaml
  auto_implement: none
  auto_merge: false
  ```

---

## Using With Cloud Automations (Antigravity Web, Claude Code, CI)

Once synced into your repo, each cloud automation only needs a short prompt — choose **single-repo** or **multi-repo** depending on how your workspace is configured:

- **Managing multiple repos at once (Antigravity Web Remote Project):** See [examples/prompts/antigravity-web-multi-repo.md](examples/prompts/antigravity-web-multi-repo.md) for the 3 copy-paste multi-repo prompts (`triage`, `implement`, `review`) that auto-discover every configured repo in the workspace and run each in strict isolation.
- **Single-repo & on-demand runs (`agy`, Claude Code, Antigravity Web):** See [examples/prompts/single-repo-prompts.md](examples/prompts/single-repo-prompts.md).

Quick single-repo preview (full details in `docs/maintainer-agent.md`):

- **Triage Automation** *(lightweight model, e.g. daily or every 6h at `:00`)*:
  ```text
  You are a Maintainer Triage Agent for this repository.
  Read `agent-maintainer.config.yml` and `docs/maintainer-agent.md`, then execute strictly as Role A (`triage`), obeying the Claim-Verify-Tiebreak Lock (Section 3.3) and all Hard Boundaries.
  If there are zero untriaged issues, exit immediately.
  ```
- **Implementation Automation** *(flagship coding model, e.g. at `:15`)*:
  ```text
  You are a Maintainer Implementation Agent for this repository.
  Read `agent-maintainer.config.yml` and `docs/maintainer-agent.md`, then execute strictly as Role B (`implement`), acquiring the Atomic Git Branch Lock (`agent/issue-<number>`, Section 3.2) before writing any code.
  Only process issues explicitly labeled `agent-implement`, and open Draft PRs only. If none are eligible, exit immediately.
  ```
- **PR Reviewer Automation** *(independent critic model, e.g. at `:30`)*:
  ```text
  You are a Maintainer PR Reviewer Agent for this repository.
  Read `agent-maintainer.config.yml` and `docs/maintainer-agent.md`, then execute strictly as Role C (`review`), obeying the Claim-Verify-Tiebreak Lock (Section 3.3).
  Post comment-only reviews (`--comment`) and follow `auto_merge` in `agent-maintainer.config.yml` (mark ready & squash-merge when `auto_merge: true`, 0 blockers, and 0 failing CI; never use `--admin`). If no PRs await review, exit immediately.
  ```

---

## Examples

Browse [examples/README.md](examples/README.md) for copy-pasteable setups across different tools and stacks:

| Category | Example | What It Shows |
|---|---|---|
| **Multi-Repo Prompts** | [antigravity-web-multi-repo.md](examples/prompts/antigravity-web-multi-repo.md) | 3 prompts (`triage`, `implement`, `review`) running safely across multiple attached GitHub repos |
| **Single-Repo & CLI** | [single-repo-prompts.md](examples/prompts/single-repo-prompts.md) | Short scheduled prompts, targeted `#issue` / `#PR` prompts, and `agy -p` headless usage |
| **Stack Configs** | [Node/TS](examples/configs/node-typescript.config.yml) · [Go](examples/configs/go-service.config.yml) · [.NET](examples/configs/dotnet-app.config.yml) · [Python](examples/configs/python-package.config.yml) | Real-world `agent-maintainer.config.yml` files with tailored `verify_commands`, `reject_criteria`, and `defer_criteria` |
| **Event-Driven CI** | [agent-triage.yml](examples/github-actions/agent-triage.yml) · [auto-release.yml](examples/github-actions/auto-release.yml) | Trigger Role A (`triage`) on `issues: [opened]` via `google-antigravity` SDK, and publish zero-token SemVer GitHub Releases on `feat:`/`fix:` merges to `main` |

---

## CLI Reference (`bin/sync-kit.mjs`)

| Flag | Description |
|---|---|
| `--target <dir>` | Target repository directory (defaults to current working directory) |
| `--repo <owner/name>` | Override GitHub repo slug auto-detected from `git remote origin` |
| `--branch <name>` | Override default branch (defaults to `origin/HEAD` or `main`) |
| `--skip-templates` | Sync `docs/` & config only; preserve custom `.github/ISSUE_TEMPLATE/*` and `PULL_REQUEST_TEMPLATE.md` |
| `--with-sync-workflow` | Also install `.github/workflows/sync-maintainer-kit.yml` (`workflow_dispatch`) |
| `--force-config` | Regenerate `agent-maintainer.config.yml` even if one already exists |
| `--labels` | Provision the 9 canonical workflow labels via `gh` (or print exact `gh` commands if `gh` is unavailable) |
| `--dry-run` | Preview all create/update/preserve actions without modifying files |
| `--check` | Fail with exit code `1` if managed files drifted or `agent-maintainer.config.yml` is invalid |

---

## Global AI Skill Installer (Claude Code & Antigravity)

Install the bundled skill once so Claude Code and Antigravity know how to bootstrap any future repository with `agent-maintainer-kit`:

```bash
npm run install-ai
```

Install into a single repo only:
```bash
node ./bin/install-ai.mjs --local /path/to/your-repo
```

Uninstall global skill anytime:
```bash
node ./bin/install-ai.mjs --uninstall
```

---

## Repository Structure

```text
agent-maintainer-kit/
├── VERSION                                  # SemVer source of truth (matches package.json)
├── bin/
│   ├── sync-kit.mjs                         # Zero-dependency sync, stack detector & drift checker
│   └── install-ai.mjs                       # Claude Code & Antigravity global/local skill installer
├── templates/
│   ├── agent-maintainer.config.yml          # Starter per-repo config
│   ├── docs/
│   │   ├── maintainer-agent.md              # Universal 3-role playbook, 6-pt scorecard & atomic locks
│   │   └── agent-workflow.md                # Universal contributor/consumer issue & PR runbook
│   └── .github/
│       ├── ISSUE_TEMPLATE/                  # Structured GitHub Issue Forms (question, feat, bug)
│       ├── PULL_REQUEST_TEMPLATE.md         # Standard PR checklist
│       └── workflows/sync-maintainer-kit.yml # Optional manual workflow_dispatch kit updater
├── examples/
│   ├── prompts/                             # Multi-repo & single-repo prompts (Antigravity Web, agy, Claude)
│   ├── configs/                             # Sample agent-maintainer.config.yml (Node/TS, Go, .NET, Python)
│   └── github-actions/                      # Event-driven GitHub Actions triage example
├── skills/agent-maintainer-kit/SKILL.md     # AI bootstrapping skill (synced to .claude/ & .agents/)
├── scripts/check-skills-sync.mjs            # Verifies all 3 SKILL.md copies stay identical
└── tests/sync-kit.test.mjs                  # Zero-dependency Node built-in test suite
```

## Development

```bash
npm test              # Run Node built-in test suite (zero dependencies)
npm run check:skills  # Verify all 3 SKILL.md copies match
npm run sync:skills   # Sync .claude/ and .agents/ copies from skills/
npm run check         # Full CI gate: check:skills + test
```

## License

[MIT](LICENSE)
