## Summary

<!-- Briefly explain what changed and why. -->

## Linked Issue

<!-- Link the tracking issue in {{REPO}}, e.g. Closes #12 -->
Closes #

## Type of Change

- [ ] `feat` — New feature or enhancement
- [ ] `fix` — Bug fix
- [ ] `docs` — Documentation or AI workflow update
- [ ] `refactor` — Internal refactor (no behavior/API change)
- [ ] `chore` — Tooling, CI, or maintenance

## Checklist

- [ ] Strictly scoped to `{{REPO}}` (no cross-repo edits, no secrets or sensitive business data)
- [ ] Follows all project architecture & style rules listed in `agent-maintainer.config.yml` (`rules_files`)
- [ ] Adds or updates unit/integration tests covering the change
- [ ] Updates relevant documentation / public exports (if API or behavior changed)
- [ ] All `verify_commands` from `agent-maintainer.config.yml` pass locally
- [ ] Reviewed `git diff` for cleanliness, minimal surface area, and zero unintended changes
