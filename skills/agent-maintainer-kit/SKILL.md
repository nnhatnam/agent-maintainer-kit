---
name: agent-maintainer-kit
description: Use when bootstrapping, configuring, or upgrading the reusable multi-agent GitHub maintainer playbook (triage, implement, review + atomic locking) from `nnhatnam/agent-maintainer-kit` in any repository.
---

# Bootstrapping Repositories with `agent-maintainer-kit`

`agent-maintainer-kit` separates the **universal multi-agent GitHub maintainer playbook** (`docs/maintainer-agent.md`, `docs/agent-workflow.md`, and optional `.github/` templates) from **project-specific configuration** (`agent-maintainer.config.yml`).

Every target repository gets self-contained local copies so cloud agents (Antigravity Web Remote Agents, Claude Code, CI) never need cross-repo access at runtime.

## How to Set Up or Upgrade a Target Repository

1. **Preview first (`--dry-run`):**
   ```bash
   # Directly from GitHub:
   npx github:nnhatnam/agent-maintainer-kit#v1.2.0 --target . --dry-run

   # Or from a local clone of agent-maintainer-kit:
   node /path/to/agent-maintainer-kit/bin/sync-kit.mjs --target . --dry-run
   ```
   - Add `--skip-templates` if the target repo already maintains custom domain-specific `.github/ISSUE_TEMPLATE/` and `.github/PULL_REQUEST_TEMPLATE.md` files.
   - Add `--with-sync-workflow` to also install `.github/workflows/sync-maintainer-kit.yml` (`workflow_dispatch`).
   - Add `--labels` to provision the 10 canonical workflow labels (`agent-triaging`, `agent-triaged`, `backlog`, `agent-implement`, `in-progress`, `in-review`, `agent-reviewing`, `agent-reviewed`, `agent-fix-requested`, `needs-human-review`) via `gh` (or print the exact `gh label create` commands if `gh` is unavailable).

2. **Run the sync** (omitting `--dry-run`):
   - Creates `agent-maintainer.config.yml` automatically if missing (auto-detecting `repo`, `default_branch`, `rules_files`, `verify_commands`, and `ignore_paths` for Node/TS, Go, .NET, or Python).
   - **Never overwrites** an existing `agent-maintainer.config.yml` unless `--force-config` is passed.
   - Writes `docs/maintainer-agent.md`, `docs/agent-workflow.md`, `.github/agent-maintainer.version`, and (unless `--skip-templates`) `.github/` issue & PR templates.

3. **Tailor `agent-maintainer.config.yml` for the target repo:**
   Inspect the repo's real docs, build scripts, and architecture rules, then refine:
   - `repo`: exact `owner/name`
   - `rules_files`: exact docs agents should read (`GEMINI.md`, `CLAUDE.md`, `docs/architecture.md`, etc.)
   - `verify_commands`: exact pass/fail quality gate (`npm run check`, `go test ./...`, `dotnet test`, `pytest`)
   - `reject_criteria`: crisp domain-specific rules for what Triage Agents should reject as `wontfix`
   - `defer_criteria`: conditions for valid ideas that should be parked in `backlog` (with `"Revisit when..."` notes) instead of built prematurely
   - `ignore_paths`: heavy generated/vendor folders agents should never read
   - `auto_implement`: `all` (default: AI-only — auto-approve verified bugs & enhancements), `bugs` (auto-approve verified bugs; human reviews enhancements only), or `none` (human reviews all issues)
   - `auto_merge`: `true` (default: AI-only — Role C marks ready & squash-merges after 0 blockers + green CI) or `false` (human merges Draft PRs)

4. **Link the playbook in the target repo's docs:**
   Add a 1-line pointer to `docs/maintainer-agent.md` and `agent-maintainer.config.yml` in `CONTRIBUTING.md`, `GEMINI.md`, `CLAUDE.md`, and `README.md` (and note `agent/issue-<number>` as the reserved atomic branch prefix for automated implementer agents).

5. **Verify sync & config integrity:**
   ```bash
   npx github:nnhatnam/agent-maintainer-kit#v1.2.0 --target . --check
   # (Add --skip-templates if custom Issue/PR templates were kept)
   ```

6. **Follow formal Git rules:** Commit the bootstrapped files on a branch (e.g., `chore/setup-agent-maintainer-kit`), verify the project's own checks pass, and open a PR targeting the default branch.
