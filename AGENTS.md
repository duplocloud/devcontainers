# Devcontainers

Devcontainer features for DuploCloud customer workspaces, published to `ghcr.io/duplocloud/devcontainers/<id>`. Each feature is a shell script in `src/<id>/install.sh`.

## Features

All features live in `src/<id>/`:

| Feature | Purpose |
|---------|---------|
| `ai` | Base for AI features: Node.js ≥22 and the `duplo-ai` sync CLI |
| `ai-claude` | Claude Code CLI with VS Code integration; `duplo-ai sync` installs declared plugins and MCP servers |
| `ai-codex` | Codex CLI with VS Code integration; `duplo-ai sync` installs declared plugins and MCP servers |
| `ai-gemini` | Gemini CLI and Antigravity CLI (`agy`) with VS Code integration; `duplo-ai sync` installs declared plugins and MCP servers into Antigravity |
| `atlassian` | Atlassian CLI (`acli`), VS Code extension and AI declaration (plugin and MCP) |
| `aws-cli` | AWS CLI with custom aliases and AWS Toolkit extension |
| `direnv` | direnv and a DuploCloud direnvrc |
| `duploctl` | duploctl CLI via pip or prebuilt binary, plus an AI declaration for the DuploCloud MCP server |
| `gcloud-cli` | Google Cloud CLI, multi-architecture |
| `git` | git plugins and global gitignore |
| `github` | GitHub CLI (`gh`) with optional Copilot CLI and an AI declaration for the GitHub MCP server |
| `gitkraken` | GitKraken CLI, GitLens extension and AI declaration (plugin and MCP) |
| `gitlab` | GitLab CLI (`glab`), VS Code extension, self-hosted host option and AI declaration (plugin and MCP) |
| `kubernetes` | Kubernetes config with DuploCloud JIT auth and VS Code extensions |
| `onepassword-cli` | 1Password CLI with optional automatic SSH key setup |
| `openvpn` | OpenVPN client |
| `terraform` | Terraform with DuploCloud helper functions |

## Project Layout

- `src/<id>/` - one feature: `devcontainer-feature.json`, `install.sh`, optional `scripts/` (files the feature installs or runs in the container, for example `src/ai/scripts/duplo-ai`), `NOTES.md`, and a generated `README.md`.
- `test/<id>/` - tests for that feature: `test.sh` (default run) and, optionally, `scenarios.json` plus scenario scripts.
- `test/_global/` - compose scenarios that span features. `test/_fakes/` - the canonical `recorder.sh` fake CLI that each `test/<id>/fakes/` copies.
- `scripts/` - `scripts/test` (the one local test command) and `scripts/ci/` (lint, changed-features, needs-ok, nightly-issue, release-gate) with host tests in `scripts/ci/test/`.
- `.devcontainer/` - this repo's own devcontainer. `.devcontainer/features` is a symlink to `src`, so `./features/<id>` references use the local source.
- `.github/workflows/` - `test.yml`, `nightly.yml`, `release.yml`.
- `.github/agents/` - `debug`, `devcontainer`, `git` agent definitions. `.github/prompts/` - `new-feature` and `ship` prompts. `.github/instructions/` - bash and YAML style rules.
- `docs/superpowers/` - design specs (`specs/`) and implementation plans (`plans/`).
- `README.md` - project overview and the "Creating Features" guide. See [CONTRIBUTING.md](CONTRIBUTING.md) for the contributor workflow.

## Code Style

- Bash follows `.github/instructions/bash.instructions.md`: `#!/usr/bin/env bash`, 2-space indent, `function` keyword, `UPPER_CASE` globals, `local lower_case` in functions, argument arrays.
- YAML follows `.github/instructions/yaml.instructions.md`: list items aligned with the parent key.

## Running Feature Tests

Unit tests for the `duplo-ai` CLI (Node built-ins only):

```bash
node --test 'src/ai/scripts/duplo-ai/test/*.test.js'
```

Install the pinned CLI once with `npm ci` (`scripts/test` uses `node_modules/.bin/devcontainer`). Run from the repo root; `scripts/test` sets `TMPDIR` itself and fails a run that executed no checks.

```bash
scripts/test                       # changed features: lint, unit, install + scenarios (+ --global if any changed)
scripts/test <id>                  # one feature: install on both PR images, then scenarios
scripts/test --install-only <id>   # install tests only
scripts/test --fast <id>           # scenarios only
scripts/test --global              # test/_global compose scenarios
scripts/test --lint                # repo lint and host tests
```

Scenario runs use a temporary copy of `src/` and `test/` in which the `ai-*` features use the local `ai` feature instead of `ghcr.io/duplocloud/devcontainers/ai:2`, and a `duplo-ai` fingerprint is written for the contract tests to check. Install-only and `--global` runs keep the published `ai:2`. `scripts/test --help` lists every flag.

Every test script starts with the 7-line header from `.github/prompts/new-feature.prompt.md` and ends with `_DONE=1; reportResults`. Fakes are copies of `test/_fakes/recorder.sh` in `test/<id>/fakes/`.

Docker-outside-of-Docker caveat: `docker exec` can drop output on a slow check, and the runner may print "Passed" after a truncated run. Count the checks that actually executed instead of trusting the summary line; CI is the arbiter.

## Versions

- Every changed feature bumps `version` in its `devcontainer-feature.json`. Removing or renaming an option is a major bump, adding an option is minor, a fix is patch.
- Documentation-only changes (`NOTES.md`) do not bump the feature version.
- Do not make a feature `dependsOn` another at `:latest`; pin the major, for example `ghcr.io/duplocloud/devcontainers/ai:2`. No feature depends on `:latest` now. `ai-claude`, `ai-codex` and `ai-gemini` depend on `ai:2`; tool features such as `github` do not depend on `ai` at all.
- Tool versions: features that install a tool expose a `version` option defaulting to `latest`. `latest` is resolved at install time from the GitHub `/releases/latest` redirect (see `resolve_latest_tag` in `src/github/install.sh`), not hardcoded.
- Prefer depending on an upstream devcontainer feature through `dependsOn` over installing the tool yourself (see `aws-cli`, `terraform`, `git`). Users then pin a version by adding the upstream feature to their own `devcontainer.json`.
- Dependabot watches the `github-actions` and `devcontainers` ecosystems (`.github/dependabot.yml`).

## Branch Protection

The `main` ruleset `default` requires:
- a pull request with 1 approving review from someone other than the author
- the `ci` status check, with the branch up to date with `main` (strict). `ci` is the only required check; it aggregates every test job
- signed commits
- bypass allowed for repository admins, maintainers and the duploctl GitHub App (still prefer a reviewed PR)

The Actions approval policy is "first-time contributors", so release docs PRs from `github-actions[bot]` run CI without manual approval.

Merge with a merge commit or squash, never rebase-merge (rebase drops GitHub's signatures).

## Adding AI integration to a feature

When a tool feature has something an AI agent should use (a plugin or an MCP server):

- Add an `ai` boolean option (default `true`). When it is true, `install.sh` writes a declaration to `/usr/local/share/duplocloud/ai.d/<feature-id>.json`.
- The schema, the plugin-versus-MCP rule, secret handling (reference `${VAR}`, never a value; variable names must not look like credentials) and pruning are defined in `src/ai/NOTES.md`. Read it before writing a declaration.
- Never make the tool feature `dependsOn` `ai` or an agent feature. With no agent installed the file is simply unused.
- Mirror `src/atlassian` (plugin plus MCP) or `src/github` (MCP only), including their tests and NOTES.md, and add a connector-overlap note.

## Releasing

1. Merge changes (with version bumps) to `main`.
2. Run the "Release dev container features & Generate Documentation" workflow manually (`workflow_dispatch`) from `main`.
3. It publishes each feature to `ghcr.io/duplocloud/devcontainers/<id>` with tags like `1`, `1.1`, `1.1.4` and `latest`, plus git tags `feature_<id>_<version>`.
4. It regenerates `src/*/README.md`. If docs changed it opens a docs PR on an `automated-documentation-update-*` branch. The commit is created through the GitHub API via `actions/github-script`, so it is signed.
5. PRs created with `GITHUB_TOKEN` do not trigger CI, so the workflow dispatches `test.yml` on the docs branch to satisfy `ci`.

Release refuses to run unless the `test.yml` push run for the `main` commit passed (`scripts/ci/release-gate`).

## Documentation Policies

- `src/*/README.md` files are generated. Never edit them; read them for the full docs.
- Write feature docs in `src/<id>/NOTES.md`. It is appended to the generated README by the release workflow.
- Use `##` headings and below in NOTES.md (never `#`), and start directly with a `##` section so no text floats at the top.
- Include examples for the feature.
- Links: use `[Title](http://link)` format. In the main `README.md`, save reference URLs under `## References`. Every feature NOTES.md ends with a `## Links` section of `[Title](http://link)` entries for its important external pages (upstream docs and install guide, repo or releases, VS Code Marketplace page, and for AI integration the plugin repo and MCP docs).

## Specs and Plans

Design specs and implementation plans live in `docs/superpowers/specs/` and `docs/superpowers/plans/`. Read them for the intent behind larger changes.
