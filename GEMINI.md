# GEMINI.md

This file mirrors [CLAUDE.md](CLAUDE.md) for Antigravity / Gemini working inside `agent-maintainer-kit`.

`agent-maintainer-kit` is an open-source, zero-dependency Node.js toolkit that distributes a universal multi-agent GitHub maintainer playbook (`triage`, `implement`, `review`), atomic collision-prevention protocol, issue/PR templates, and a 1-command sync CLI to any repository (private or public).

## Key Design Rules

1. **Zero npm dependencies:** Keep `package.json` free of external `dependencies` and `devDependencies` (use Node 18+ built-ins and `node --test`).
2. **Strict Universal vs. Per-Repo Separation:**
   - `templates/docs/maintainer-agent.md` and `templates/docs/agent-workflow.md` MUST stay 100% stack-agnostic and read all project-specific settings from `agent-maintainer.config.yml`.
   - `bin/sync-kit.mjs` MUST NEVER overwrite an existing `agent-maintainer.config.yml` unless `--force-config` is explicitly passed.
3. **Single-Repo Isolation:** Synced target repositories get self-contained local copies so cloud agents never require cross-repo access at runtime.
4. **Keep `VERSION` and `package.json` version in sync** whenever cutting a release tag (`vX.Y.Z`).
5. **Keep all 3 `SKILL.md` copies synced:** Edit `skills/agent-maintainer-kit/SKILL.md` and run `npm run sync:skills`.
6. **Never touch `~/.gemini/config/config.json`:** `bin/install-ai.mjs` only writes under `~/.gemini/config/plugins/agent-maintainer-kit/` and `~/.claude/skills/agent-maintainer-kit/`.

## Commands

```bash
npm test              # run node --test suite
npm run check:skills  # verify all 3 SKILL.md copies match
npm run sync:skills   # sync .claude/ and .agents/ copies from skills/
npm run check         # full gate: check:skills + test
npm run install-ai    # install global Claude Code skill & Antigravity plugin
```
