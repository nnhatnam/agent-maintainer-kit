# Examples (`agent-maintainer-kit`)

Ready-to-use prompts, stack configurations, and CI integrations showing how to run `agent-maintainer-kit` across one or many repositories.

## Cloud & Local Agent Prompts
- **[Antigravity Web — Multi-Repo Cloud Automations](prompts/antigravity-web-multi-repo.md)**
  Run one set of 3 scheduled automations (`triage`, `implement`, `review`) across multiple connected GitHub repositories in strict isolation.
- **[Single-Repo & On-Demand Prompts (Antigravity Web, `agy`, Claude Code)](prompts/single-repo-prompts.md)**
  Short 3-line prompts for single-repo automations plus targeted manual runs (e.g., triage one issue or review one PR).

## Sample `agent-maintainer.config.yml` Files by Stack
- **[Node.js / TypeScript Library](configs/node-typescript.config.yml)**
- **[Go Backend Service](configs/go-service.config.yml)**
- **[.NET / C# Application](configs/dotnet-app.config.yml)**
- **[Python Package / API](configs/python-package.config.yml)**

## Event-Driven CI Examples
- **[GitHub Actions Issue Triage (`google-antigravity` SDK)](github-actions/agent-triage.yml)**
  Trigger Role A (`triage`) automatically when a new GitHub issue is opened, using `GEMINI_API_KEY` from Google AI Studio.
- **[GitHub Actions Auto-Release (Zero-Token SemVer)](github-actions/auto-release.yml)**
  Automatically compute `patch` / `minor` / `major` from Conventional Commits on `push` to `main` (skipping `docs:`/`chore:`), push the `vX.Y.Z` tag, and publish a GitHub Release with zero AI tokens.
