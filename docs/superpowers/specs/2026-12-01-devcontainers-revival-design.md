# DuploCloud Devcontainers Revival — Design

- **Date:** 2026-12-01
- **Owner:** Kelly Ferrone
- **Status:** Draft for review

## Why

This repo was last worked on seriously in early 2026. Since then:

- Every major coding agent got a **plugin system with marketplaces** (Claude Code, Codex, Antigravity). A plugin bundles skills, MCP servers, hooks and commands. Our home-grown `duplo-skills` downloader, which pulls zips from `duplocloud/ai-ops` releases, predates all of that and is now the wrong tool.
- Google moved consumer Gemini CLI users to the **Antigravity CLI (`agy`)** on 2026-06-18. Gemini CLI is still valid for Gemini Code Assist Standard/Enterprise and paid GCP API keys.
- Dependencies drifted. The worst is `gh` pinned to 2.64.0 against a current 2.106.0, and nothing watches for updates because there is no dependabot config.
- DuploCloud engineers and customers need Jira/Confluence and GitLab in their workspaces: the CLI, the VS Code extension, and the agent's tools for them.

The goal is a feature set where **AI is assumed**. Every feature that touches a tool also wires that tool into whichever agents are installed, and every such feature can still turn that off.

## Goals

1. Bring the repo up to date: dependencies, CI, release flow, branch hygiene, and automated update tracking.
2. Make **plugins a first-class part of a feature**. A feature such as `atlassian` sets up everything for its tool: CLI, VS Code extension, agent plugin or MCP.
3. One shared mechanism lets tool features contribute AI integrations and agent features consume them, without the two knowing about each other.
4. New features: `atlassian`, `gitlab`; Antigravity (`agy`) added to `ai-gemini`.
5. Replace `duplo-skills` with plugins. `duplocloud/ai-ops` is retired, and plugins are simply git repos (marketplaces or plugin repos) referenced by source.
6. Plan a separate leg to rethink the test strategy and refactor all the tests.

## Non-goals

- Provisioning credentials. Agents sign in to MCP servers themselves (OAuth via `/mcp` and equivalents), and features only *register* servers. The exception is the GitHub MCP token handoff, which already exists in the consuming workspace (see Constraints).
- Gemini CLI and GitHub Copilot CLI in the plugin/MCP sync. They keep installing as today. Sync support can be added later through the same mechanism.
- The terraform plugin. The official one runs a Docker image pinned at 0.4.0, so we skip it for now.
- Designing the new test strategy in this document. Leg 8 produces its own spec.

## Anti-goals (would make this a failure even if it works)

- A tool feature that hard-depends on a specific agent, or an agent feature that hard-codes knowledge of specific tools (N×M coupling).
- Writing MCP config into a **repo** (`.mcp.json`). Integrations go to **user scope** for the whole container.
- Silently breaking existing users. Removing options is a **major** version bump, since consumers pin `:1`.
- Credential-named environment variables in remote MCP headers (see Constraints).

## Constraints

- **Devcontainer lifecycle:** every feature's `install.sh` (as root, at build time) runs before any feature's `onCreateCommand` (as the remote user). That ordering *is* the "late hook": declarations written at install time are all present when agents sync at create time.
- **`dependsOn` does not pass options.** Features cannot read each other's options except through files they write.
- **Main branch ruleset (`default`):** 1 approval, required check `test-global` (strict, branch must be up to date), signed commits, no bypass. Releases are manual (`workflow_dispatch` on `main`).
- **Claude Code blanks credential-named variables** (`GITHUB_TOKEN`, `GH_TOKEN`, `*_PERSONAL_ACCESS_TOKEN`, …) when expanding a *remote* MCP server's url/headers. A name of our own (e.g. `MCP_GITHUB_TOKEN`) expands normally. This is why the official `github` plugin is unusable here. Its header is `Bearer ${GITHUB_PERSONAL_ACCESS_TOKEN}`.
- Claude Code's native installer refuses to run under sudo and installs per user (`~/.local/bin`).
- Docs: `src/*/README.md` are generated, so write docs in `src/*/NOTES.md` (`##` headings and below, no `#`). See `AGENTS.md`.

## The AI integration model (core design)

### Declarations

A tool feature with its `ai` option on (default **true**) writes a declaration at install time to:

```
/usr/local/share/duplocloud/ai.d/<feature-id>.json
```

```json
{
  "feature": "atlassian",
  "plugins": [
    { "agents": ["claude"],      "marketplace": "<claude marketplace>", "plugin": "atlassian" },
    { "agents": ["antigravity"], "source": "https://github.com/atlassian/atlassian-mcp-server" }
  ],
  "mcp": {
    "atlassian": { "type": "http", "url": "https://mcp.atlassian.com/v2/mcp" }
  }
}
```

**Rule, per agent:** if any `plugins[]` entry lists the agent, install that plugin and do *not* also register `mcp` (the plugin carries it). Otherwise register every `mcp` server. With `ai: false`, the feature writes no declaration.

Tool features **do not `dependsOn` any agent or the `ai` base**. If no agent is installed, declarations are inert files. That is what "expect AI to be installed" means here.

### Agent features consume declarations

Each agent feature's `onCreateCommand` runs `duplo-ai sync <agent>`. The command comes from the `ai` base feature and:

1. Adds marketplaces (git repo sources) and installs plugins from the agent feature's own `marketplaces` / `plugins` options.
2. Walks `ai.d/*.json` and applies the per-agent rule above.
3. Is idempotent and can be re-run by hand (`duplo-ai sync`). Failures are reported per entry and never fail container creation.

Per-agent mechanics (the builder verifies exact flags against current CLIs):

| Agent | Plugins | MCP fallback (user scope) |
|---|---|---|
| Claude (`ai-claude`) | `claude plugin marketplace add` / `claude plugin install --scope user`, or declaratively via `extraKnownMarketplaces` + `enabledPlugins` in user settings (respect `CLAUDE_CONFIG_DIR`) | `claude mcp add-json --scope user` |
| Codex (`ai-codex`) | `codex plugin marketplace add` / `codex plugin add` | `codex mcp add` (or `~/.codex/config.toml`, respecting `CODEX_HOME`) |
| Antigravity (`ai-gemini`) | `agy plugins install <url>` | `~/.gemini/config/mcp_config.json` (`serverUrl` for remote) |

### Secrets in MCP entries

Declarations may reference an environment variable for a header value (e.g. `Bearer ${MCP_GITHUB_TOKEN}`), never contain one. Sync **never writes a resolved secret to disk**. If an agent's config cannot expand environment variables, sync skips that server for that agent and prints why. Agent config dirs are often inside the workspace (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`), so a written secret would land in the repo checkout. Variable names must not look like credentials (see Constraints).

### Ownership and pruning

Agent config dirs often outlive the container. `duplo-ai` keeps a per-agent state file of what *it* installed (plugins, marketplaces, MCP servers). On each sync it removes its own entries that are no longer declared: a removed feature, `ai: false`, or a changed GitLab `host`. It **never touches entries it did not create**: anything the user added by hand, or that a repo's `.mcp.json` provides.

### The `ai` base feature (v2)

- Installs Node, with the minimum raised **18 → 22**. Claude Code's npm package now requires ≥22, and Node 18/20 are end of life.
- Ships `duplo-ai` (sync command + declaration schema).
- **Removes `duplo-skills`**, `adm-zip`, and the committed `node_modules`.

### Agent features (v2)

- Option `skills` and the `DUPLO_AI_SKILLS` env are **removed**. New options: `plugins` (comma list of `name@marketplace`) and `marketplaces` (comma list of git repo sources, e.g. `owner/repo` or a URL). No DuploCloud marketplace is assumed. Major bump.
- `ai-claude` switches from npm to the **native installer**, run as the remote user.
- `ai-gemini` keeps installing Gemini CLI (enterprise/GCP), loses `skills`, and gets no sync this pass.
- `github` loses its Copilot `skills` option (major bump). The Copilot CLI install stays.

### Feature dependencies

Today `ai-claude`, `ai-codex`, `ai-gemini` and `github` `dependsOn` `ai:latest`. The v1 `skills` option is already dead with ai-ops retired, so there is nothing left to protect on v1. The v2 features depend on `ai:2`, and going forward **no feature depends on `:latest` of another feature**. Pin the major. The 2026-12-01 snapshot release (`snapshot-2026-12-01`) records the v1 line.

## Legs

### Leg 1 — Up to date (partly done)

Done 2026-12-01: PR #24 (`timeout --foreground`, onepassword-cli 1.1.4) and PR #23 (docs plus the release fix) merged. Release now commits docs via the GitHub API through `actions/github-script@v9` so commits are signed, and dispatches `test.yml` so `test-global` reports.

Remaining:

- Run Release and confirm the docs PR commit is Verified and its CI runs. Delete the merged remote branches. Turn on auto-delete head branches.
- **Version strategy:** every binary-installing feature exposes `version` (default `latest`, resolved at install time, never the rate-limited unauthenticated API when avoidable). Nothing is hardcoded in scripts.
- **`dependabot.yml`:** `github-actions` and `devcontainers` ecosystems.
- Bumps: `gh` (becomes `version: latest`), gitkraken default 3.1.51 → latest, duploctl binary fallback v0.3.8 → v0.4.5, kubernetes feature kubectl 1.32 → 1.37, `actions/checkout` v6 → v7, this repo's own devcontainer (Python 3.13 → 3.15, node/docker-outside feature pins).
- **Agent and contributor docs:** bring `AGENTS.md` up to date with how the repo actually works now: every feature, the AI integration model, the release flow, the ruleset (signed commits, required `test-global`), the version strategy, and the NOTES/README rules. Add a `CLAUDE.md` that imports `AGENTS.md`. Add `CONTRIBUTING.md` modeled on duploctl's: setup, branching, signed commits, tests, versioning features, releasing. Do this last in the project so it describes the final state. Leg 1 gets a first pass, and the final pass comes after Leg 7.
- Bug: `onepassword-cli` on-create touches rc files before the "disabled" check (fails the `disabled` scenario; red on main since May).

### Leg 2 — AI integration framework

The model above: `ai` v2, `duplo-ai sync`, the declaration schema, and agent features v2 for Claude, Codex and Antigravity.

### Leg 3 — Retire `duplo-skills` (ai-ops is gone)

`duplocloud/ai-ops` was retired. Remove every trace of it: `duplo-skills`, its tests, the `skills` options, and the `DUPLO_AI_SKILLS` docs. Plugins come from git repos named in options or declarations. This leg folds into Leg 2's release.

### Leg 4 — `atlassian` feature (new)

- Installs **acli** (Atlassian's apt repo; `version` option) and the VS Code extension `Atlassian.atlascode` (builder verifies the id).
- AI: Claude gets the official `atlassian` plugin. Antigravity gets Atlassian's repo as a plugin (it ships Claude/Gemini/Cursor manifests and skills). Codex falls back to MCP `https://mcp.atlassian.com/v2/mcp`. Sign-in is OAuth inside the agent.
- **My call:** named `atlassian`, not `jira`, because Atlassian's server also covers Confluence and Bitbucket.

### Leg 5 — `gitlab` feature (new)

- Installs **glab** (`version` option) and the VS Code extension `GitLab.gitlab-workflow`.
- Option `host` (default `gitlab.com`) for self-hosted instances (Kelly's decision). glab is configured for that host.
- AI: on `gitlab.com`, Claude gets the official `gitlab` plugin. On any other host, and for Codex and Antigravity, MCP `https://<host>/api/v4/mcp`. Known risk: Claude Code had OAuth-scope trouble with GitLab's hosted MCP. `glab mcp serve` (stdio, experimental) is the fallback if it is still broken.

### Leg 6 — Antigravity in `ai-gemini`

- **Kelly's decision:** no separate feature. `ai-gemini` installs both Gemini CLI (still valid for Code Assist Standard/Enterprise and paid GCP keys) and the Antigravity CLI `agy`, via Google's installer as the remote user, symlinked into `/usr/local/bin`. It gets the same `plugins` / `marketplaces` options as the other agents and runs `duplo-ai sync antigravity` at create time. An `antigravity` boolean (default `true`) lets Gemini-CLI-only users skip `agy`.

### Leg 7 — AI integrations on existing features

- `github`: declares the GitHub MCP (`https://api.githubcopilot.com/mcp/`) with a **non-credential-named** token variable, not the official plugin (see Constraints). Where the token comes from is the consuming workspace's business (e.g. `MCP_GITHUB_TOKEN`), documented in NOTES.
- `duploctl`: declares its MCP server directly (`duploctl mcp`, stdio).
- `gitkraken`: `gk mcp` exists, so declare it (stdio).
- Others (aws-cli, gcloud-cli, kubernetes, terraform) get the `ai` option only when there is something worth declaring. Not this pass.

### Leg 8 — Test & CI strategy (separate spec, later)

Research, then write its own spec, then refactor all tests. Known inputs so far:

- Tests hit live external APIs unauthenticated: the `ai` feature's checksum test failed on 1 of 5 images on 2026-12-01, most likely GitHub's anonymous rate limit.
- A known-red scenario lived on main for months unnoticed because only `test-global` is required.
- The matrix is 15 features × 5 images of autogenerated tests, plus scenarios. Cost and value are both unexamined.
- PRs opened by `GITHUB_TOKEN` get no CI unless dispatched.

Not started until Kelly says so.

## Order

1 → 2+3 → (4, 5, 6 in any order) → 7 → 8.

Leg 2 ships the `ai` and agent features v2 together, since they share `duplo-ai`. Leg 3 is part of that same change.

## Decisions

**Kelly's decisions:**

- One `ai` toggle per tool feature, default on, plugin preferred with MCP fallback.
- Replace skills with plugins. ai-ops is retired, and plugins are git repos.
- Sync targets this pass: Claude, Codex, Antigravity.
- GitLab supports both gitlab.com and self-hosted via `host`.
- Fix the release flow with the job's own token, not a GitHub App.
- The test strategy is its own later leg.

**My calls (check these):**

- The `atlassian` name.
- The github integration uses our own MCP declaration, not the official plugin.
- Terraform is skipped this pass.
- Declarations live in `/usr/local/share/duplocloud/ai.d/`.
- Sync never writes secrets to disk. It skips an agent that cannot expand environment variables.
- Sync keeps a state file and prunes only its own stale entries.
- No `:latest` feature dependencies. v2 features depend on `ai:2`. No v1 compat patch, since v1 skills are already dead.

## Left to the builder

- Exact CLI flags and settings keys for each agent's plugin and MCP commands (verify against current CLIs).
- The Claude built-in marketplace id (this container shows `anthropic-plugin-directory`).
- Whether Antigravity accepts Atlassian's repo directly as a plugin source.
- How `latest` is resolved per tool, and the PATH handling for per-user installs.
- Test coverage for new features until the Leg 8 strategy lands. Follow the existing `test/<feature>/` pattern.
