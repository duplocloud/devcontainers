
# AI Base (ai)

Base for the AI agent features: Node.js 22+ and duplo-ai, which syncs feature-declared plugins and MCP servers into agents

## Example Usage

```json
"features": {
    "ghcr.io/duplocloud/devcontainers/ai:2": {}
}
```

## Options

| Options Id | Description | Type | Default Value |
|-----|-----|-----|-----|


## What it does

> Status: Agent sync arrives with `ai-claude` 2.0, `ai-codex` 2.0 and `ai-gemini` 2.0 (Antigravity); until then declarations are written but nothing consumes them.

The `ai` feature is the base for the agent features (`ai-claude`, `ai-codex`, and `ai-gemini` for Antigravity). It installs:

- **Node.js 22 or newer.** An existing Node of 22+ is reused (for example from the [devcontainers node feature](https://github.com/devcontainers/features/tree/main/src/node)). Otherwise it installs the LTS through nvm when present, or from NodeSource with apt.
- **`duplo-ai`**, a small Node CLI (built-ins only) that installs the plugins and MCP servers other features declare into each AI agent, and removes the ones it installed when they are no longer declared.

It also creates two directories, both mode 755:

- `/usr/local/share/duplocloud/ai.d/`: one declaration per tool feature
- `/usr/local/share/duplocloud/ai-agents/`: one options file per agent feature

You rarely add `ai` yourself. The agent features depend on `ghcr.io/duplocloud/devcontainers/ai:2`.

## How it fits together

1. A tool feature (for example `atlassian`) with its `ai` option on writes `ai.d/<feature-id>.json` at build time. Tool features never depend on an agent; with no agent installed the file is simply unused.
2. An agent feature writes its `plugins` and `marketplaces` options to `ai-agents/<agent>.json` at build time.
3. At container creation the agent feature runs `duplo-ai sync <agent>` as the remote user. Failures are printed per entry and never fail container creation.

Agents are named `claude`, `codex` and `antigravity`.

## Declarations

`ai.d/<feature-id>.json`:

```json
{
  "feature": "atlassian",
  "plugins": [
    { "agents": ["claude"], "plugin": "atlassian", "marketplace": "anthropics/claude-plugins-official" },
    { "agents": ["antigravity"], "source": "https://github.com/atlassian/atlassian-mcp-server" }
  ],
  "mcp": {
    "atlassian": { "type": "http", "url": "https://mcp.atlassian.com/v2/mcp" }
  }
}
```

- `plugins[]` (optional). Each entry lists the `agents` it applies to, and either:
  - `plugin` plus `marketplace`: a plugin from a marketplace. `marketplace` is a source (`owner/repo` or a git URL); `duplo-ai` adds the marketplace before installing the plugin.
  - `source`: a plugin repo URL installed directly.
- `mcp` (optional) maps a server name to either:
  - `{ "type": "http", "url": "...", "headers": { "Name": "value" } }`
  - `{ "type": "stdio", "command": "...", "args": ["..."], "env": { "NAME": "value" } }`

**Rule, per agent:** when any `plugins[]` entry lists the agent, that plugin is installed and the declaration's `mcp` is *not* registered for that agent (the plugin carries it). Otherwise every `mcp` server is registered.

A file that is not valid JSON or does not match the schema is reported and skipped; the other files still apply.

### Secrets

A header or `env` value may *reference* an environment variable, never contain a secret:

```json
"github": {
  "type": "http",
  "url": "https://api.githubcopilot.com/mcp/",
  "headers": { "Authorization": "Bearer ${MCP_GITHUB_TOKEN}" }
}
```

`duplo-ai` never writes a resolved value. When an agent's config cannot expand `${VAR}` itself, that server is skipped for that agent with a message. Use variable names that do not look like credentials (`MCP_GITHUB_TOKEN`, not `GITHUB_TOKEN` or `GH_TOKEN`).

## Agent options

`ai-agents/<agent>.json`, written by the agent feature:

```json
{
  "plugins": ["review@acme-tools"],
  "marketplaces": ["acme/claude-tools"]
}
```

`plugins` are `name@marketplace`; `marketplaces` are sources (`owner/repo` or a git URL).

## Ownership and pruning

Each agent has a state file next to its config dir (for example `${CLAUDE_CONFIG_DIR:-~/.claude}/duplocloud-ai-state.json`) recording what `duplo-ai` installed:

```json
{
  "version": 1,
  "marketplaces": ["anthropics/claude-plugins-official"],
  "plugins": [
    { "plugin": "atlassian", "marketplace": "anthropics/claude-plugins-official" },
    { "source": "https://github.com/atlassian/atlassian-mcp-server" }
  ],
  "mcp": { "github": "<sha256 of the declared server>" }
}
```

It holds names and fingerprints only, never server config or secret values. On every sync:

- Anything the agent already has (added by hand, or from a repo's `.mcp.json`) is left alone, never recorded as owned and never removed, even when a declaration uses the same name.
- Entries `duplo-ai` installed that are no longer declared (feature removed, `ai: false`) are removed.
- An MCP server `duplo-ai` installed whose declaration changed (for example a new GitLab `host`) is removed and added again with the new config.
- If you remove an entry `duplo-ai` installed, the next sync puts it back. To opt out, turn the feature's `ai` option off.
- When any declaration or agent options file is invalid, nothing is removed that run (`not pruning: invalid input`). Additions still happen.
- Only successful operations are recorded. A failed install is retried on the next sync, and a failed removal stays owned and is retried.
- A missing state file means `duplo-ai` owns nothing. A corrupt one is reported and treated the same way.

Entries are matched by identifier: the source for marketplaces, the server name for MCP, and for plugins `name@marketplace` (marketplace exactly as declared) or the source URL for `source` plugins.

## Commands

```bash
# Sync every agent whose CLI is available (prints "no agents available" and exits 0 when none is)
duplo-ai sync

# Sync specific agents (needs the agent feature, for example ai-claude 2.0 or ai-codex 2.0)
duplo-ai sync claude codex

# Show declarations, invalid files and agents
duplo-ai list

duplo-ai --version
duplo-ai --help
```

Exit status is 0 when nothing failed, 1 when an entry failed, and 2 for usage errors such as an unknown agent. `DUPLO_AI_ROOT` overrides `/usr/local/share/duplocloud`, which is handy for trying declarations out:

```bash
mkdir -p /tmp/ai/ai.d
cp my-feature.json /tmp/ai/ai.d/
DUPLO_AI_ROOT=/tmp/ai duplo-ai list
```

## Development

`duplo-ai` lives in `src/ai/scripts/duplo-ai` and has no npm dependencies. Run its tests with:

```bash
node --test 'src/ai/scripts/duplo-ai/test/*.test.js'
```

Version 2.0.0 removed the `duplo-skills` CLI: skills from `duplocloud/ai-ops` are replaced by plugins.


---

_Note: This file was auto-generated from the [devcontainer-feature.json](https://github.com/duplocloud/devcontainers/blob/main/src/ai/devcontainer-feature.json).  Add additional notes to a `NOTES.md`._
