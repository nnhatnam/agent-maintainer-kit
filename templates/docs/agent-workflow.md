# AI Agent Workflow Instructions (Contributor & Consumer Runbook)

> Managed by `agent-maintainer-kit`. Project-specific settings live in **`agent-maintainer.config.yml`** at the repository root.
> For autonomous maintainer agents (`triage`, `implement`, `review` roles + multi-agent locking), see [docs/maintainer-agent.md](maintainer-agent.md).

---

## 0. Read Project Configuration First

Read **`agent-maintainer.config.yml`** at the repository root to determine:
- `repo` (`<REPO>`, e.g., `owner/repo-name`)
- `default_branch` (`<BASE>`, usually `main`)
- `rules_files` (architecture & style guides such as `GEMINI.md`, `CLAUDE.md`, `docs/architecture.md`)
- `verify_commands` (required local checks before opening a PR)
- `reject_criteria` (out-of-scope rules to check before filing a feature request)

---

## 1. Hard Boundaries (Never Violate)

1. **Strict Single-Repo Scope (`<REPO>` ONLY):**
   - Every GitHub Issue, Pull Request, branch, and commit for this project MUST target **`<REPO>`** exclusively.
   - Never file issues, open PRs, push commits, or interact with external/public repositories or unrelated repos on behalf of this project.
2. **Never Patch Installed Dependencies (`node_modules/`, `vendor/`, etc.):**
   - If you are working inside a consuming project, never edit installed dependency folders. File a Feature Request or Bug Report on `<REPO>` instead.
3. **Never Bypass Human Review:**
   - Never commit directly to `<BASE>`.
   - Never force-push (`git push --force`), approve/merge PRs, or create/push release tags without explicit human approval.
4. **Protect Private Data:**
   - Never copy secrets, API keys, internal hostnames, customer data, or proprietary business logic into Issues or PRs. Use minimal sanitized examples.
5. **Confirm Before Creating Remote GitHub Objects (When Unsure):**
   - If the user has not explicitly asked you to submit a GitHub Issue or PR yet, draft the exact title and body first and ask whether to submit it to `<REPO>`.

---

## 2. Quick Decision Tree

| What you need to do | Follow |
|---|---|
| Understand APIs, architecture, or rules | Read all `rules_files` in `agent-maintainer.config.yml` first |
| Ask an unanswered question | **Workflow A: Ask a Question** |
| Propose a reusable feature or enhancement | **Workflow B: Request a Feature** |
| Report a bug or regression | **Workflow C: Report a Bug** |
| Implement an approved change inside this repo | **Workflow D: Branch, Verify & Open PR** |

---

## 3. Workflow A: Asking a Question

1. Check all `rules_files` and search existing issues first:
   ```bash
   gh issue list -R <REPO> --state all --label question
   ```
2. Open a structured `question` issue strictly on `<REPO>`:
   ```bash
   gh issue create -R <REPO> \
     --label question \
     --title "[question]: <concise summary>" \
     --body "<Area, Question, Pre-flight check, sanitized context, Submitted by>"
   ```
3. **Offline / No-`gh` Fallback:** If `gh` is unavailable or unauthenticated, output the exact formatted title and markdown body in chat for the user to post on `<REPO>`.

---

## 4. Workflow B: Requesting a Feature

1. **Check `reject_criteria` in `agent-maintainer.config.yml` first.** If the idea is out of scope, duplicates an upstream dependency, or belongs in a consuming app instead of this repo, stop — do not file a feature request.
2. Search existing issues (`gh issue list -R <REPO> --state all --label enhancement`) to avoid duplicates.
3. Open an `enhancement` issue strictly on `<REPO>`:
   ```bash
   gh issue create -R <REPO> \
     --label enhancement \
     --title "[feat]: <short capability name>" \
     --body "<Problem & Use Case, Scope Gate, Proposed API/Design, Constraints & Edge Cases, Submitted by>"
   ```
4. **Offline / No-`gh` Fallback:** Draft the formatted feature request in chat for the user to review and post on `<REPO>`.

---

## 5. Workflow C: Reporting a Bug

Open a `bug` issue strictly on `<REPO>`:
```bash
gh issue create -R <REPO> \
  --label bug \
  --title "[bug]: <area> — <short description>" \
  --body "<Affected Module, Version/Ref, Steps to Reproduce, Expected vs Actual, Sanitized Logs>"
```

---

## 6. Workflow D: Implementing an Approved Change (Inside `<REPO>` Only)

1. Sync `<BASE>` and cut a typed branch:
   ```bash
   git checkout <BASE>
   git pull --ff-only
   git checkout -b feat/<short-kebab-name>   # or fix/, docs/, refactor/, chore/
   ```
   *(Autonomous maintainer agents use `agent/issue-<number>` per [docs/maintainer-agent.md](maintainer-agent.md).)*
2. Implement cleanly following every file in `rules_files`. Add/update tests and documentation in the same branch.
3. Run every command in `verify_commands` from `agent-maintainer.config.yml` and ensure all pass cleanly.
4. Commit with Conventional Commits (`feat: ...`, `fix: ...`, `docs: ...`), push strictly to `origin`, and open a Pull Request targeting `<BASE>` linking `Closes #<issue-number>`.
5. Hand off the PR URL and verification output to the human maintainer — never approve or merge without explicit human approval.
