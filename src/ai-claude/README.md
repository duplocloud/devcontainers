
# Claude Code AI (ai-claude)

Anthropic's Claude Code CLI (native build) with VS Code integration, plus the plugins and MCP servers other features declare

## Example Usage

```json
"features": {
    "ghcr.io/duplocloud/devcontainers/ai-claude:2": {}
}
```

## Options

| Options Id | Description | Type | Default Value |
|-----|-----|-----|-----|
| plugins | Comma-separated plugins to install, as name@marketplace, where marketplace is the marketplace's source and is also listed in marketplaces (e.g. 'atlassian@anthropics/claude-plugins-official') | string | - |
| marketplaces | Comma-separated plugin marketplaces to add, as owner/repo or a git URL (e.g. 'anthropics/claude-plugins-official') | string | - |

## Customizations

### VS Code Extensions

- `anthropic.claude-code`

## What it does

- Installs [Claude Code](https://code.claude.com/docs/en/overview) with Anthropic's native installer, run as the remote user, so it lives in `~/.local/bin/claude` and keeps itself up to date. `/usr/local/bin/claude` links to it so `claude` works for the remote user and for root.
- Because that link points into the remote user's home, root running `claude` executes a binary the remote user can write. Treat running it as root like running anything else that user controls.
- Installs the [Claude Code for VS Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) extension.
- At container creation runs `duplo-ai sync claude` (from the [`ai`](https://github.com/duplocloud/devcontainers/tree/main/src/ai) feature, which this feature depends on as `ai:2`). That installs the plugins and MCP servers other DuploCloud features declare (for example `atlassian`), plus the plugins and marketplaces you list in this feature's options. Failures are printed per entry and never fail container creation.

## Usage

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/ai-claude:2": {}
  }
}
```

With your own plugins:

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/ai-claude:2": {
      "marketplaces": "anthropics/claude-plugins-official,acme/claude-tools",
      "plugins": "atlassian@anthropics/claude-plugins-official,review@acme/claude-tools"
    }
  }
}
```

- `marketplaces`: comma-separated marketplace sources, `owner/repo` or a git URL. Each is added with `claude plugin marketplace add <source> --scope user`.
- `plugins`: comma-separated `name@marketplace`. Prefer the marketplace's source (`atlassian@anthropics/claude-plugins-official`), the form feature declarations use, and list that source in `marketplaces` too. The marketplace's name as Claude lists it (`atlassian@claude-plugins-official`) also works. Each is installed with `claude plugin install <name>@<marketplace name> --scope user`.

The options are written to `/usr/local/share/duplocloud/ai-agents/claude.json` at build time and applied by `duplo-ai sync claude` when the container is created.

## Plugins and MCP servers from other features

Tool features with an `ai` option write a declaration to `/usr/local/share/duplocloud/ai.d/`. For Claude:

- A declared plugin is installed at user scope after its marketplace is added. When a feature declares a plugin for Claude, its MCP server comes from the plugin and is not registered separately.
- Otherwise each declared MCP server is added with `claude mcp add-json <name> <json> --scope user`. Header and `env` values that reference an environment variable (`Bearer ${MCP_GITHUB_TOKEN}`) are stored as written; Claude Code expands them when it connects, so set the variable in your environment (for example with `remoteEnv`).

When the same plugin is wanted under both forms and one goes away, it stays installed (`kept plugin … (still desired as …)`).

`duplo-ai` records what it installed in `${CLAUDE_CONFIG_DIR:-~/.claude}/duplocloud-ai-state.json` and removes only those entries when they are no longer declared. Plugins, marketplaces and MCP servers you added yourself are never changed. A marketplace `duplo-ai` added is removed with `claude plugin marketplace remove <name>`, which removes it from every scope (user, project and local settings), unless an installed plugin still uses it. See the [`ai` feature](https://github.com/duplocloud/devcontainers/tree/main/src/ai) for the declaration format and the full ownership rules.

Run a sync by hand at any time:

```bash
duplo-ai sync claude
claude plugin list
claude mcp list
```

## Upgrading from 1.x

- Claude Code now comes from the native installer, not the `@anthropic-ai/claude-code` npm package.
- The `skills` option and the `DUPLO_AI_SKILLS` variable are gone, along with skills from `duplocloud/ai-ops`. Use plugins instead (the `plugins` and `marketplaces` options, or a tool feature's `ai` option).

## Links

- [Claude Code overview](https://code.claude.com/docs/en/overview)
- [Claude Code setup and native install](https://code.claude.com/docs/en/setup)
- [Claude Code plugins](https://code.claude.com/docs/en/plugins)
- [Install and manage plugins](https://code.claude.com/docs/en/discover-plugins)
- [Plugin marketplaces](https://code.claude.com/docs/en/plugin-marketplaces)
- [Claude Code official plugin marketplace](https://github.com/anthropics/claude-plugins-official)
- [Connect Claude Code to tools via MCP](https://code.claude.com/docs/en/mcp)
- [Claude Code in VS Code](https://code.claude.com/docs/en/vs-code)
- [Claude Code for VS Code (Marketplace)](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code)
- [Claude Code on GitHub](https://github.com/anthropics/claude-code)


---

_Note: This file was auto-generated from the [devcontainer-feature.json](https://github.com/duplocloud/devcontainers/blob/main/src/ai-claude/devcontainer-feature.json).  Add additional notes to a `NOTES.md`._
