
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

> Status: Claude Code, Codex and Antigravity sync ship in 2.1.0 and are used by `ai-claude` 2.0, `ai-codex` 2.0 and `ai-gemini` 2.0 (which installs the Antigravity CLI).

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
    { "agents": ["antigravity"], "source": "https://github.com/atlassian/atlassian-mcp-server", "includesMcp": false }
  ],
  "mcp": {
    "atlassian": { "type": "http", "url": "https://mcp.atlassian.com/v2/mcp" }
  }
}
```

- `plugins[]` (optional). Each entry lists the `agents` it applies to, and either:
  - `plugin` plus `marketplace`: a plugin from a marketplace. `marketplace` is a source (`owner/repo` or a git URL); `duplo-ai` adds the marketplace before installing the plugin.
  - `source`: a plugin repo URL installed directly.

  and optionally `includesMcp` (`true` or `false`, default `true`): whether the plugin brings the declaration's MCP server for those agents.
- `mcp` (optional) maps a server name to either:
  - `{ "type": "http", "url": "...", "headers": { "Name": "value" }, "headersHelper": "command" }`

    `headersHelper` (optional) is for Claude Code only: a command whose output is a JSON object of headers, run when Claude connects. Its headers win over `headers` with the same name, and when it fails Claude sends `headers` alone. Codex and Antigravity ignore it, so keep `headers` complete.
  - `{ "type": "stdio", "command": "...", "args": ["..."], "env": { "NAME": "value" } }`

**Rule, per agent:** when any `plugins[]` entry lists the agent, that plugin is installed and the declaration's `mcp` is *not* registered for that agent (the plugin carries it). Otherwise every `mcp` server is registered. The exception is a plugin that does not carry the server for that agent: when every entry listing the agent has `"includesMcp": false`, the plugin is installed *and* the `mcp` servers are registered. In the example, Atlassian's repository gives Antigravity skills but no MCP server (Antigravity only loads a plugin's `mcp_config.json`), so Antigravity gets both the plugin and `mcp.atlassian`, while Claude gets only the plugin.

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

`duplo-ai` never writes a resolved value. When an agent's config cannot expand `${VAR}` itself, that server is skipped for that agent with a message. Adapters that cannot expand variables at all (Antigravity) have those servers skipped by `duplo-ai` itself, with a message; the Codex adapter maps what Codex supports (`bearer_token_env_var`, `env_http_headers`) and reports an unmappable server as a failure instead. Use variable names that do not look like credentials (`MCP_GITHUB_TOKEN`, not `GITHUB_TOKEN` or `GH_TOKEN`).

## Agent options

`ai-agents/<agent>.json`, written by the agent feature:

```json
{
  "plugins": ["review@acme/claude-tools"],
  "marketplaces": ["acme/claude-tools"]
}
```

`plugins` are `name@marketplace`; `marketplaces` are sources (`owner/repo` or a git URL). Write the marketplace in `plugins` as its source (`atlassian@anthropics/claude-plugins-official`), the same form declarations use, so both refer to one identifier. Names and sources must not start with `-`.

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

Entries are matched by identifier: the source for marketplaces, the server name for MCP, and for plugins `name@marketplace` (marketplace exactly as declared) or the source URL for `source` plugins. When an agent can tell that two identifiers are the same installed plugin (`atlassian@claude-plugins-official` and `atlassian@anthropics/claude-plugins-official` for Claude), removing one while the other is still desired keeps the plugin and moves ownership to the identifier that is still desired, so the plugin is removed once that one stops being desired too. After a failed plugin removal no marketplace is removed that run.

## Commands

```bash
# Sync every agent whose CLI is available (prints "no agents available" and exits 0 when none is)
duplo-ai sync

# Sync specific agents (needs the agent feature: ai-claude 2.0, ai-codex 2.0 or ai-gemini 2.0)
duplo-ai sync claude codex antigravity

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

Agent adapters live in `lib/adapters/` (`claude.js`, `codex.js` and `antigravity.js` drive the `claude`, `codex` and `agy` CLIs; `lib/safe-file.js` is the shared snapshot, temp-file-and-rename and restore used when an adapter edits an agent's config file); `test/claude.test.js`, `test/codex.test.js` and `test/antigravity.test.js` run them against a fake CLI on `PATH` (`test/fake-claude.js`, `test/fake-codex.js`, `test/fake-agy.js`).

Version 2.0.0 removed the `duplo-skills` CLI: skills from `duplocloud/ai-ops` are replaced by plugins. Version 2.1.0 added the Claude Code, Codex and Antigravity adapters.

## Links

- [Node.js downloads](https://nodejs.org/en/download)
- [nvm](https://github.com/nvm-sh/nvm)
- [NodeSource distributions](https://github.com/nodesource/distributions)
- [devcontainers node feature](https://github.com/devcontainers/features/tree/main/src/node)
- [Claude Code plugins](https://code.claude.com/docs/en/plugins)
- [Codex plugins](https://developers.openai.com/codex/plugins)
- [Antigravity plugins](https://antigravity.google/docs/plugins)


---

_Note: This file was auto-generated from the [devcontainer-feature.json](https://github.com/duplocloud/devcontainers/blob/main/src/ai/devcontainer-feature.json).  Add additional notes to a `NOTES.md`._
