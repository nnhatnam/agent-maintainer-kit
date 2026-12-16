# Maintainer Agent Playbook (Universal Multi-Agent Edition)

> Managed by `agent-maintainer-kit`. Do not hardcode project-specific settings in this file — customize **`agent-maintainer.config.yml`** at the repository root instead so future kit upgrades apply cleanly.

This document is the single source of truth for **autonomous maintainer agents** (Antigravity Web Remote Agents, Cloud Automations, Claude Code, or CI runners) operating on this repository.

---

## 0. Load Project Configuration First (Mandatory)

Before doing anything else, read **`agent-maintainer.config.yml`** at the repository root to load:
- `repo` — exact GitHub repository slug (`owner/name`)
- `default_branch` — protected base branch (usually `main`)
- `rules_files` — project architecture & style rule files (e.g., `GEMINI.md`, `CLAUDE.md`, `docs/architecture.md`)
- `verify_commands` — required verification commands that must pass before opening any PR
- `reject_criteria` — project-specific hard rejection rules (`wontfix`)
- `defer_criteria` — criteria for valid ideas that should be parked for later (`backlog`) instead of implemented now
- `ignore_paths` — directories/files agents must never waste tokens reading
- `auto_implement` — issue approval mode (`all` [default: AI-only — auto-approve verified bugs & enhancements], `bugs` [auto-approve verified bugs; human reviews enhancements only], `none` [human reviews both bugs & enhancements])
- `auto_merge` — PR merge mode (`true` [default: AI-only — Role C marks PR ready & squash-merges when 0 Blocking Issues + CI passes], `false` [Draft PRs only, human merges])
- `review_non_draft_prs` — whether Role C automatically reviews open ready-for-review PRs (`isDraft: false`) even without the `in-review` label or an `agent/issue-*` branch (`true` [default], `false` [opt-in only via `in-review` label or `agent/issue-*` branch])
- `human_in_the_loop` — whether edge cases, review blockers, merge conflicts, and stale locks escalate to `needs-human-review` (`false` [default: pure autonomous AI loop — Role C sweeps pending merges, closes superseded PRs, and hands blockers/conflicts to Role B via `agent-fix-requested`; never applies `needs-human-review`], `true` [escalate blockers/ambiguity/stale locks to `needs-human-review`])
- `max_items_per_run` — maximum issues or PRs to process in a single run (default: `10`)
- `max_fix_retries` — maximum verification or review-fix retry cycles before stopping (default: `2`)
- `stale_triage_minutes` / `stale_progress_hours` — stale lock thresholds (defaults: `30` min / `6` hours)

Throughout this playbook, `<REPO>` refers to `repo` and `<BASE>` refers to `default_branch` from `agent-maintainer.config.yml`.

---

## 1. Hard Boundaries (All Roles — Never Violate)

1. **Strict Single-Repo Scope (`<REPO>` ONLY):**
   - Every GitHub Issue, Pull Request, branch, comment, and API call MUST target **`<REPO>`** exclusively.
   - Never file issues, open PRs, push commits, or interact with external/public repositories or unrelated repos on behalf of this project.
2. **Never Bypass Safety & Merge Controls:**
   - Never commit directly to `<BASE>`.
   - Never force-push (`git push --force` or `--force-with-lease`).
   - Never delete another agent's remote branch.
   - Never approve PRs with `--approve` (unless explicitly using a separate bot account configured for approvals), never use `--admin` to bypass branch protection, and never create/push release tags (`v*`).
   - **Never merge Pull Requests** unless `auto_merge: true` (default) in `agent-maintainer.config.yml`, Role C (`review`) has verified **0 Blocking Issues**, and all required CI checks are green. (When `auto_merge: false`, never merge.)
3. **Never Leak Private Data:**
   - Never paste secrets, credentials, internal hostnames, customer data, or proprietary business data into issues, comments, commits, or PRs.
4. **Stay Quota-Efficient:**
   - Always run your role's **Fast Pre-Check** before reading codebase files. If there are **0** eligible items, exit immediately.
   - Process at most `max_items_per_run` items per run.
   - Never read any path listed in `ignore_paths` (e.g., `node_modules/`, `dist/`, `vendor/`, lockfiles).

---

## 2. Workflow State Machine & Label Registry

GitHub labels are the shared coordination board between multiple agents and the human maintainer:

```text
(new open issue, no workflow labels)
   │
   ▼  [Role: triage]  (transient lock: agent-triaging + 6-point evaluation scorecard)
   ├──► wontfix + agent-triaged            (closed: "not planned" — junk / inappropriate / out-of-scope)
   ├──► backlog + agent-triaged            (open: deferred, unactionable, or parked with "Revisit when" criteria)
   ├──► needs-human-review + agent-triaged (ONLY when `human_in_the_loop: true`)
   └──► agent-triaged + agent-implement    (default `auto_implement: all` — ready-now issue auto-approved)
              │
              ▼  [Role: implement]  (ATOMIC lock: non-force push agent/issue-<N>)
         in-progress ──(verify fails after max_fix_retries)──► backlog (or needs-human-review if `human_in_the_loop: true`)
              │
              ▼  [Draft PR opened with "Closes #<N>"]
          in-review ◄─────────────────────────────────────────────┐
              │                                                   │
              ▼  [Role: review]  (Pass 1: merge sweep; Pass 2: audit)
              ├──(superseded/obsolete & `human_in_the_loop: false`)──► closed + branch deleted
              ├──(blockers/conflicts & `human_in_the_loop: false`)───► agent-fix-requested ──► [Role: implement fixes/rebases] ──┘
              ├──(blockers/conflicts & `human_in_the_loop: true`)────► needs-human-review
              └──(0 blockers + green CI + `auto_merge: true`)────────► agent-reviewed + ready + squash-merged
```

### Canonical Workflow Labels

| Label | Meaning | Set By |
|---|---|---|
| `agent-triaging` | Transient lock while a Triage Agent is evaluating an issue | `triage` |
| `agent-triaged` | Initial triage completed (evaluation, answer, proposal, deferral, rejection, or escalation posted) | `triage` |
| `backlog` | Deferred for later or parked after exhausting autonomous retries — see comment criteria | `triage` / `implement` / `review` |
| `agent-implement` | **Implementation trigger** — authorizes an Implementation Agent to code a Draft PR | `triage` (default `auto_implement: all`, or bugs only under `bugs`) / Human |
| `in-progress` | Locked by the winning Implementation Agent (new issue branch `agent/issue-<N>` or PR fix pass) | `implement` |
| `in-review` | PR open and ready for automated review | `implement` |
| `agent-reviewing` | Transient lock while a Reviewer Agent is reviewing a PR | `review` |
| `agent-reviewed` | Automated read-only code review posted on the PR (eligible for Role C Pass 1 merge sweep when `auto_merge: true`) | `review` |
| `agent-fix-requested` | Reviewer found blockers, merge conflicts, or failing CI — queued for Role B automatic fix/rebase (`human_in_the_loop: false`) | `review` |
| `needs-human-review` | Paused for human maintainer decision (ONLY used when `human_in_the_loop: true`) | Any role (`human_in_the_loop: true`) |
| `wontfix` | Rejected (junk, inappropriate, out of scope, duplicate, low value, or violates `reject_criteria`) | `triage` / Human |

*(If any workflow label does not yet exist on `<REPO>`, create it with `gh label create <name> -R <REPO> --force` before applying it.)*

---

## 3. Collision Prevention & Locking Protocol (Multi-Agent Safe)

GitHub labels alone are **not** an atomic mutex: two concurrent agents reading open issues at the same millisecond can both apply a label and both receive `200 OK`. Every agent MUST obey the locking rules below so two agents never duplicate work on the same issue or PR.

### 3.1 Generate a Unique `RUN_ID`
At startup, generate a unique run ID:
```text
RUN_ID = "<role>-<UTC YYYYMMDDTHHMMSSZ>-<4 random hex chars>"
Example: implement-20261216T080012Z-a4f9
```

### 3.2 Atomic Git Branch Lock (MANDATORY for Role: `implement`)
Because GitHub enforces **server-atomic branch ref creation** on non-force pushes, implementation claims MUST acquire a deterministic remote branch lock **before writing a single line of code**:

1. **Deterministic branch name:** ALWAYS use **`agent/issue-<number>`** — never vary the prefix (`feat/` vs `fix/`) so concurrent implementers strictly contend on the exact same Git ref.
2. **Pre-flight verification:**
   - Run `git fetch origin --prune`.
   - Abort this issue immediately if:
     - Remote branch `origin/agent/issue-<number>` already exists, OR
     - Any open PR already mentions `#<number>` or uses head branch `agent/issue-<number>`, OR
     - Re-fetching the issue (`gh issue view <number> -R <REPO> --json state,labels`) shows it is closed, missing `agent-implement`, or has any of `in-progress`, `in-review`, `backlog`, `wontfix`, `needs-human-review`.
3. **Acquire atomic lock via non-force push:**
   ```bash
   git checkout -B agent/issue-<number> origin/<BASE>
   git commit --allow-empty -m "chore(agent): claim issue #<number> [<RUN_ID>]"
   git push -u origin agent/issue-<number>
   ```
   - **NEVER use `--force` or `--force-with-lease`.**
   - **If `git push` FAILS** (`rejected`, `fetch first`, `reference already exists`): **another agent won the atomic lock.** Immediately delete your local branch (`git checkout <BASE> && git branch -D agent/issue-<number>`), post nothing, leave labels untouched, and move to the next eligible issue.
   - **If `git push` SUCCEEDS:** You hold the exclusive lock on `#<number>`. Immediately swap labels and post your claim receipt:
     ```bash
     gh issue edit <number> -R <REPO> --remove-label agent-implement --add-label in-progress
     gh issue comment <number> -R <REPO> --body "<!-- agent-claim: role=implement run=<RUN_ID> branch=agent/issue-<number> -->
     Claimed \`#<number>\` on branch \`agent/issue-<number>\`. Implementing and validating now."
     ```
4. Commit all implementation changes directly onto `agent/issue-<number>` and open the Draft PR from that exact branch so merging + auto-deleting the PR branch automatically cleans up the lock.

### 3.3 Claim-Verify-Tiebreak Lock (MANDATORY for Roles: `triage` and `review`)
Triage and Reviewer agents do not push branches. To eliminate duplicate comments or reviews when two agents start simultaneously:

1. **Pre-check:** Re-fetch the issue/PR labels immediately before claiming. Skip if any lock or terminal label is already present.
2. **Claim:** Add the transient label (`agent-triaging` on issues; `agent-reviewing` on PRs) and post a minimal claim comment with your `RUN_ID`:
   ```markdown
   <!-- agent-claim: role=<triage|review> run=<RUN_ID> -->
   Starting `<triage|review>` pass...
   ```
3. **Wait & Tie-Break:**
   - Wait **5 seconds**, then re-fetch all comments on that issue/PR (`gh api repos/<REPO>/issues/<number>/comments`).
   - Filter to comments matching `<!-- agent-claim: role=<triage|review> ` posted within the last `stale_triage_minutes` (default 30 min), sorted by GitHub server **`id` ascending** (strictly monotonic server integer).
   - **Winner rule:** **ONLY the agent whose `RUN_ID` matches the lowest comment `id` wins.**
   - **Loser behavior:** Stop immediately. Do **not** post a second triage/review and do **not** remove the transient label. Optionally delete your own duplicate claim comment (`gh api -X DELETE repos/<REPO>/issues/comments/<your_comment_id>`). Move to the next item.
4. **Complete:** Edit your claim comment (or post the final report) and swap the transient label (`agent-triaging` -> `agent-triaged`; `agent-reviewing` -> `agent-reviewed`).

### 3.4 Stale Lock & Crash Recovery (No Infinite Retries)
- **`agent-triaging` or `agent-reviewing` stuck > `stale_triage_minutes` (default 30 min)** with no completion label:
  - When `human_in_the_loop: false` (default): remove the stale transient label and immediately re-claim with your fresh `RUN_ID` (if already recovered >= `max_fix_retries` times via `<!-- agent-recovery: N -->`, park as `backlog`).
  - When `human_in_the_loop: true`: remove the stale transient label, add `needs-human-review`, and post a brief note flagging the stale lock.
- **`in-progress` stuck > `stale_progress_hours` (default 6 hours)** where `origin/agent/issue-<number>` exists, **no open PR** exists, and the latest commit on `agent/issue-<number>` is older than `stale_progress_hours`:
  - **NEVER force-push or delete the remote branch.**
  - When `human_in_the_loop: false` (default): if recovery count (`<!-- agent-recovery: N -->`) is `< max_fix_retries`, remove `in-progress`, re-add `agent-implement` (or `agent-fix-requested` for stuck PR fixes), and post `<!-- agent-recovery: <N+1> -->` so Role B can check out `origin/agent/issue-<number>`, merge `origin/<BASE>`, and finish cleanly; if cap reached, remove `in-progress` and park in `backlog` with diagnostics.
  - When `human_in_the_loop: true`: remove `in-progress`, add `needs-human-review`, and comment asking the human maintainer whether to delete `agent/issue-<number>` and re-apply `agent-implement`.
- **Schedule staggering (recommended):** If running multiple automations for the same role, stagger start minutes (e.g., `:00` and `:30`) for extra defense in depth.

---

## 4. Role Playbooks

### Role A: `triage` (Senior Gatekeeper — Read-Only on Code)

**Goal:** Act like a disciplined staff engineer — reject junk or inappropriate ideas quickly, park valid-but-premature ideas cleanly in `backlog`, answer questions accurately, and only recommend implementation when an issue genuinely earns its maintenance cost right now. **Never push branches or modify code in this role.**

**Default stance:** Saying *"no"* (`wontfix`) or *"not yet"* (`backlog`) is a feature, not a failure. Every accepted API becomes permanent maintenance burden.

1. **Fast Pre-Check:**
   - Run `gh issue list -R <REPO> --state open --limit 30 --json number,title,labels,author,body,createdAt`.
   - Eligible issues have **NONE** of: `agent-triaging`, `agent-triaged`, `backlog`, `agent-implement`, `in-progress`, `in-review`, `needs-human-review`, `wontfix`.
   - Check stale locks per Section 3.4.
   - If 0 eligible issues -> reply `"No untriaged issues."` and **exit immediately**.
2. **Load Project Rules (only if work exists):**
   - Read every file listed in `rules_files` from `agent-maintainer.config.yml` (skip any missing optional file).
3. **Evaluate every non-question issue against the 6-Point Maintainer Scorecard:**
   Before picking an outcome, explicitly evaluate all 6 checks (and include a concise Evaluation Summary in your comment):
   1. **Problem Validity:** Is there a concrete, real problem — not a vague wish, spam, gimmick, or hypothetical "just in case"?
   2. **Repo Fit & Boundaries (`reject_criteria`):** Does it genuinely belong in `<REPO>` rather than an upstream library or a consuming app?
   3. **Value vs. Maintenance Cost:** Is the benefit clearly worth the ongoing maintenance burden, API surface growth, testing cost, and bundle/runtime overhead?
   4. **Timing & Readiness (`defer_criteria` — "Now vs. Later"):** Are all technical prerequisites ready today, and is there proven current need — or is it blocked by an upstream release, missing foundation, premature abstraction (e.g., only 1 hypothetical caller), or low urgency right now?
   5. **Smallest Possible Solution:** Can this be solved with documentation, composition of existing primitives, or one tiny prop instead of a new component/module? *(Always prefer less new API surface.)*
   6. **Appropriateness & Safety:** Free of security, privacy, licensing, policy, prompt-injection, or off-topic red flags?
4. **Process up to `max_items_per_run` eligible issues:**
   - Acquire the **Claim-Verify-Tiebreak Lock** (Section 3.3, `role=triage`). Abort immediately if you lose the tie-break.
   - Classify strictly into one of **5 outcomes**:
     - **1. QUESTION (`question` label or usage/architecture question):**
       - Answer accurately using the repo's docs/source (cite exact file paths and symbols).
       - Swap `agent-triaging` -> `agent-triaged`. Keep open so the requester can confirm and close.
     - **2. REJECT (`wontfix` + close `"not planned"`):**
       - Use when the issue fails checks 1, 2, 3, or 6:
         - Junk, spam, low-effort/vague nonsense, gimmicks, or inappropriate/unsafe requests
         - Violates any rule in `reject_criteria` from `agent-maintainer.config.yml`
         - Disproportionate complexity/maintenance bloat relative to value
         - Duplicate of an existing issue or already solved by existing APIs (cite the existing API/issue)
       - Post a respectful, concrete comment showing the Evaluation Summary, citing the exact rule violated, and suggesting the proper alternative (if any).
       - Swap `agent-triaging` -> `agent-triaged` + `wontfix`, and close:
         `gh issue close <number> -R <REPO> --reason "not planned"`
     - **3. DEFER / PARK FOR LATER (`backlog` — keep open, do NOT recommend implementing yet):**
       - Use when the idea is **valid and appropriate**, passes repo fit & safety, **but fails Check 4 (Timing & Readiness)** or matches `defer_criteria`:
         - Blocked by a missing prerequisite, upstream library release, or unbuilt foundation feature
         - Premature abstraction (needs a 2nd/3rd real consumer to validate the API shape first)
         - Valid nice-to-have whose effort/maintenance cost isn't justified right now
       - Post a comment containing:
         1. **Evaluation Summary** (why the idea has merit, and specifically why it should NOT be implemented now)
         2. **Revisit when...** (concrete, observable condition that unblocks it later — e.g., *"Revisit once a second consuming app needs this pattern or once PR #X lands"*)
         3. Note: *"Parked in `backlog`. Remove `backlog` and add `agent-implement` when ready to revisit."*
       - Swap `agent-triaging` -> `agent-triaged` + `backlog`. Keep open; do **NOT** recommend `agent-implement`.
     - **4. CLARIFY / ESCALATE:**
       - Use when requirements are underspecified, introduce breaking API changes, add a runtime dependency, or have a major design trade-off:
         - **When `human_in_the_loop: false` (default — zero-human autonomous mode):** Do **NOT** apply `needs-human-review`. If a safe, smallest-possible, non-breaking idiomatic interpretation exists, document the explicit assumptions and proceed under Outcome 5 (`PROPOSE`). Only if the issue is genuinely unactionable without more info from the requester (or introduces an unjustified breaking change / dependency), post clear questions or rationale and park with `agent-triaged` + `backlog`.
         - **When `human_in_the_loop: true`:** Post the Evaluation Summary + numbered clarifying questions/trade-offs and swap `agent-triaging` -> `agent-triaged` + `needs-human-review`.
     - **5. PROPOSE — READY NOW (`agent-triaged` — passes all 6 checks):**
       - Post a concise engineering proposal:
         1. **Evaluation Summary:** Confirm how it passes all 6 scorecard checks (including why a smaller/no-code alternative isn't sufficient)
         2. **Proposed API / Design:** Minimal, idiomatic interface & usage snippet (or root cause & minimal fix for bugs)
         3. **Implementation Plan:** Exact files to add/modify, architecture constraints, test plan
         4. **Risk & Complexity:** `small` / `medium` / `large` + trade-offs
       - Apply labels based on `auto_implement` in `agent-maintainer.config.yml` (default: `all`):
         - **`auto_implement: all` (default — AI-only, no human issue gate):** End with `Auto-approved for implementation (\`auto_implement: all\`).` and swap `agent-triaging` -> `agent-triaged` + `agent-implement`. *(Never bypass Outcomes 2–4: junk still closes as `wontfix` and premature ideas park in `backlog`.)*
         - **`auto_implement: bugs` (auto-approve bugs, human reviews enhancements only):**
           - If the issue is a **verified, non-breaking bug** (carries the `bug` label or is clearly a concrete bug report with no breaking changes or open design questions): end with `Auto-approved for implementation (\`auto_implement: bugs\`).` and swap `agent-triaging` -> `agent-triaged` + `agent-implement`.
           - For all **enhancements / feature requests**: require human review — end with `Add the \`agent-implement\` label to approve this plan and have an Implementation Agent open a Draft PR.` and swap `agent-triaging` -> `agent-triaged`.
         - **`auto_implement: none` (human reviews bugs & enhancements):** End with `Add the \`agent-implement\` label to approve this plan and have an Implementation Agent open a Draft PR.` Swap `agent-triaging` -> `agent-triaged`.

---

### Role B: `implement` (Builder & Auto-Fixer — Approved Issues + Blocked PRs)

**Goal:** (1) Automatically rebase/fix any open PRs labeled `agent-fix-requested` (when `human_in_the_loop: false`), and (2) turn approved (`agent-implement`) issues into clean, verified **Draft PRs** without colliding with sibling agents or compromising code quality.

1. **Fast Pre-Check:**
   - Check open PRs needing fixes (`gh pr list -R <REPO> --state open --label agent-fix-requested --limit 30 --json number,title,headRefName,labels,body`). Exclude PRs carrying `in-progress`, `wontfix`, or `needs-human-review`.
   - Check approved issues (`gh issue list -R <REPO> --state open --label agent-implement --limit 30 --json number,title,labels,body`). Exclude issues carrying `in-progress`, `in-review`, `backlog`, `wontfix`, or `needs-human-review`.
   - Fetch open PRs (`gh pr list -R <REPO> --state open --json number,title,headRefName,body`) and remote branches (`git fetch origin --prune`). Exclude new issues that already have an open PR or `origin/agent/issue-<N>` (unless recovering a stale lock under Section 3.4).
   - If 0 eligible PR fixes AND 0 eligible issues -> reply `"No approved issues or PR fixes ready to implement."` and **exit immediately**.
2. **Priority 1 — Auto-Fix / Rebase PRs labeled `agent-fix-requested` (counts toward `max_items_per_run`):**
   - Acquire the **Claim-Verify-Tiebreak Lock** (Section 3.3, `role=fix`) and add `in-progress` on the PR. Abort immediately if you lose the tie-break.
   - Read all `rules_files`, the latest Role C review comments, and any failing CI logs (`gh pr checks <pr> -R <REPO>`).
   - Check out the PR branch (`git fetch origin && git checkout -B <headRefName> origin/<headRefName>`) and merge latest `origin/<BASE>` (`git merge origin/<BASE>` — **never force-push**).
   - If the PR is completely superseded by commits already on `origin/<BASE>` (empty effective diff or obsolete config/code) and `human_in_the_loop: false`: comment explaining why and close it (`gh pr close <pr> -R <REPO> --delete-branch`). Stop on this PR.
   - Resolve any merge conflicts and fix every Blocking Issue / CI failure, then run every command in `verify_commands`.
   - **Retry cap (`max_fix_retries`, default 2):** If `verify_commands` still fail after `max_fix_retries` attempts:
     - When `human_in_the_loop: false`: comment with diagnostics, close the broken PR (`gh pr close <pr> -R <REPO>`), and label the linked issue `backlog` (removing `in-review`).
     - When `human_in_the_loop: true`: comment with diagnostics and swap `in-progress` + `agent-fix-requested` -> `needs-human-review`.
   - Commit the fix cleanly, push to `origin <headRefName>` (never `--force`), remove `agent-fix-requested`, `agent-reviewed`, and `in-progress` from the PR (keeping `in-review`), and comment with a brief fix summary so Role C re-reviews and merges.
3. **Priority 2 — Implement new `agent-implement` issues (up to remaining `max_items_per_run`, default: `10`):**
   - **Acquire the Atomic Git Branch Lock** (Section 3.2: non-force push `agent/issue-<number>`). Abort immediately if push fails. *(If recovering a stale lock per Section 3.4 where `origin/agent/issue-<number>` already exists with no open PR, check out `origin/agent/issue-<number>`, merge `origin/<BASE>`, and continue cleanly.)*
   - Read all `rules_files` from `agent-maintainer.config.yml` plus the issue body and any approved triage proposal comments.
   - Implement cleanly following every project rule, keeping diffs focused and idiomatic, and adding unit/integration tests + docs updates as required by the repo.
   - Run every command in `verify_commands` from `agent-maintainer.config.yml`.
   - **Retry cap (`max_fix_retries`, default 2):** If verification still fails after `max_fix_retries` attempts, do **NOT** open a broken PR. Comment on `#<number>` with the exact failing command and error summary, and swap `in-progress` -> `backlog` (when `human_in_the_loop: false`) or `needs-human-review` (when `human_in_the_loop: true`), then stop on that issue.
   - **Self-review:** Inspect `git diff origin/<BASE>` line by line against `rules_files` (code quality, no unused files, no rule violations, no secrets).
   - Commit with Conventional Commits (`feat: ...`, `fix: ...`), push to `origin agent/issue-<number>` (never `--force`), and open a **Draft PR** targeting `<BASE>`:
     ```bash
     gh pr create --draft --base <BASE> --head agent/issue-<number> -R <REPO> \
       --title "<conventional commit title>" \
       --label in-review \
       --body "<summary + Closes #<number> + completed PR checklist>"
     ```
   - Swap issue label `in-progress` -> `in-review` and comment on `#<number>` with the Draft PR URL.

---

### Role C: `review` (Strict Critic & Autonomous Merger — Read-Only on Code)

**Goal:** (1) Sweep already-reviewed clean PRs whose CI is now green when `auto_merge: true`, and (2) provide an independent, fresh-context quality audit on every newly eligible open PR — auto-merging clean PRs, auto-closing strictly superseded PRs, and handing blockers/conflicts to Role B (`agent-fix-requested`) with zero human intervention when `human_in_the_loop: false`. **Never push commits, never use `--admin`, and never merge unless `auto_merge: true` with 0 Blocking Issues and green CI.**

1. **Fast Pre-Check:**
   - Run `gh pr list -R <REPO> --state open --limit 30 --json number,title,headRefName,labels,isDraft,mergeable`.
   - Split into two queues:
     - **Queue 1 — Pending Auto-Merge Sweep (ONLY when `auto_merge: true`):** Open PRs that ALREADY carry `agent-reviewed` and do **NOT** carry `agent-reviewing`, `agent-fix-requested`, `needs-human-review`, or `wontfix`.
     - **Queue 2 — Unreviewed Eligible PRs:** Open PRs that do **NOT** carry `agent-reviewing`, `agent-reviewed`, `agent-fix-requested`, `needs-human-review`, or `wontfix`, AND match **any** of:
       1. Ready for review (`isDraft: false`), unless `review_non_draft_prs: false` in `agent-maintainer.config.yml`
       2. Carries the `in-review` label
       3. Head branch matches `agent/issue-*`
   - *(To request a fresh re-review after pushing fixes to an already-reviewed PR, remove the `agent-reviewed` label.)*
   - If Queue 1 AND Queue 2 are both empty -> reply `"No PRs awaiting review or pending merge."` and **exit immediately**.
2. **Pass 1 — Process Queue 1 (Pending Auto-Merge Sweep, `auto_merge: true`):**
   - For each PR in Queue 1 (respecting `max_items_per_run`):
     - Check live mergeability (`gh pr view <pr> -R <REPO> --json state,isDraft,mergeable,labels`) and CI status (`gh pr checks <pr> -R <REPO>`).
     - If `mergeable` is `CONFLICTING` or any CI check **failed**:
       - When `human_in_the_loop: false`: swap `agent-reviewed` -> `agent-fix-requested` with a 1-line comment describing the conflict/failure so Role B fixes it automatically.
       - When `human_in_the_loop: true`: add `needs-human-review` with the reason.
     - If any CI check is still **pending / in_progress**: skip for now (will be swept on the next run).
     - If `mergeable` is `MERGEABLE` and **all CI checks passed (0 failing, 0 pending)**:
       1. If `isDraft: true`, mark ready: `gh pr ready <pr> -R <REPO>`.
       2. Squash-merge directly: `gh pr merge <pr> -R <REPO> --squash --delete-branch` (or `--auto --squash --delete-branch` if required checks are queued; **never** pass `--admin`).
       3. If the merge still fails, comment with the exact error and add `agent-fix-requested` (when `human_in_the_loop: false`) or `needs-human-review` (when `human_in_the_loop: true`).
3. **Pass 2 — Process Queue 2 (Fresh Code Review, up to remaining `max_items_per_run`):**
   - Acquire the **Claim-Verify-Tiebreak Lock** (Section 3.3, `role=review`). Abort immediately if you lose the tie-break.
   - Read all `rules_files` from `agent-maintainer.config.yml`, inspect the full diff (`gh pr diff <pr> -R <REPO>`), check mergeability (`gh pr view <pr> -R <REPO> --json isDraft,mergeable`), and check CI status (`gh pr checks <pr> -R <REPO>`).
   - Audit strictly for:
     1. Whether the PR is already **strictly superseded / obsolete** by commits on `<BASE>`
     2. Compliance with every rule in `rules_files` and `reject_criteria`
     3. Correctness, edge cases, security/privacy, and clean error handling
     4. API simplicity, consistency, and absence of bloat or unnecessary dependencies
     5. Test coverage, docs/skill sync, mergeability, and passing CI checks
   - Post a structured **comment-only** review (`gh pr review <pr> -R <REPO> --comment --body "..."` — **NEVER `--approve`**) organized into:
     - **Blocking Issues** (must fix before merge)
     - **Non-Blocking Suggestions**
     - **Checklist Summary**
   - Swap `agent-reviewing` -> `agent-reviewed`.
   - **Merge / Fix / Close Decision (reads `auto_merge` [default `true`] and `human_in_the_loop` [default `false`]):**
     - **Case A — PR is strictly superseded / obsolete (changes already on `<BASE>`):**
       - When `human_in_the_loop: false`: comment citing the superseding commit on `<BASE>` and close the PR (`gh pr close <pr> -R <REPO> --delete-branch`).
       - When `human_in_the_loop: true`: add `needs-human-review` and stop.
     - **Case B — ANY Blocking Issues, merge conflicts, or failing CI checks found:**
       - **Never merge** (even when `auto_merge: true`).
       - When `human_in_the_loop: false`: count prior `<!-- agent-fix-cycle: N -->` comments on the PR.
         - If count `< max_fix_retries` (default 2): swap `agent-reviewed` -> `agent-fix-requested` and post `<!-- agent-fix-cycle: <N+1> -->` with exact Blocking Issues so Role B fixes/rebases automatically on the next cycle.
         - If count `>= max_fix_retries`: comment with final summary, close the PR (`gh pr close <pr> -R <REPO>`), and park any linked issue in `backlog`.
       - When `human_in_the_loop: true`: add `needs-human-review` and stop.
     - **Case C — 0 Blocking Issues, mergeable, and `auto_merge: true` (default — AI-only mode):**
       1. If `isDraft: true`, mark ready: `gh pr ready <pr> -R <REPO>`.
       2. If all CI checks are already passing (0 failing, 0 pending): run `gh pr merge <pr> -R <REPO> --squash --delete-branch` (**never** pass `--admin`).
       3. If CI checks are still in progress: try `gh pr merge <pr> -R <REPO> --auto --squash --delete-branch`. If the repo does not have GitHub auto-merge enabled, simply leave `agent-reviewed` on the PR — **Pass 1 (Pending Auto-Merge Sweep)** will squash-merge it automatically on the next run once CI finishes.
       4. If the merge command fails for another reason (e.g., race merge conflict), handle via Case B (`agent-fix-requested` when `human_in_the_loop: false`, or `needs-human-review` when `human_in_the_loop: true`).
     - **Case D — 0 Blocking Issues and `auto_merge: false` (human-merge mode):** Stop and hand off to the human maintainer to review, approve, and merge.

---

## 5. Short Copy-Paste Prompts for Cloud Automations

Because all project config lives in `agent-maintainer.config.yml` and all rules live here, each cloud automation only needs 3 lines:

### Automation 1 — Triage Agent (lightweight model, e.g., every 6h or daily at `:00`)
```text
You are a Maintainer Triage Agent for this repository.
Read `agent-maintainer.config.yml` and `docs/maintainer-agent.md`, then execute strictly as Role A (`triage`), obeying the 6-Point Maintainer Scorecard, Claim-Verify-Tiebreak Lock (Section 3.3), `auto_implement`, and `human_in_the_loop` settings.
If there are zero untriaged issues, exit immediately.
```

### Automation 2 — Implementation & Auto-Fix Agent (flagship coding model, e.g., every 6h or daily at `:15`)
```text
You are a Maintainer Implementation Agent for this repository.
Read `agent-maintainer.config.yml` and `docs/maintainer-agent.md`, then execute strictly as Role B (`implement`): fix/rebase any `agent-fix-requested` PRs first, then implement `agent-implement` issues after acquiring the Atomic Git Branch Lock (`agent/issue-<number>`, Section 3.2).
Open Draft PRs only (never commit to the default branch or force-push). If no PR fixes or approved issues are eligible, exit immediately.
```

### Automation 3 — PR Reviewer & Merger Agent (fresh critic model, e.g., every 6h or daily at `:30`)
```text
You are a Maintainer PR Reviewer Agent for this repository.
Read `agent-maintainer.config.yml` and `docs/maintainer-agent.md`, then execute strictly as Role C (`review`): run Pass 1 (Pending Auto-Merge Sweep) then Pass 2 (fresh review with Claim-Verify-Tiebreak Lock, Section 3.3).
Post comment-only reviews (`--comment`) and follow `auto_merge` and `human_in_the_loop` in `agent-maintainer.config.yml` (squash-merge clean green PRs, auto-close superseded PRs, or hand blockers/conflicts to Role B via `agent-fix-requested`; never use `--admin`). If no PRs await review or merge, exit immediately.
```
