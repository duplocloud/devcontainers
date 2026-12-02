
# OpenAI Codex AI (ai-codex)

OpenAI's Codex CLI with VS Code integration, plus the plugins and MCP servers other features declare

## Example Usage

```json
"features": {
    "ghcr.io/duplocloud/devcontainers/ai-codex:2": {}
}
```

## Options

| Options Id | Description | Type | Default Value |
|-----|-----|-----|-----|
| plugins | Comma-separated plugins to install, as name@marketplace (e.g. 'atlassian@anthropics/claude-plugins-official') | string | - |
| marketplaces | Comma-separated plugin marketplaces to add, as owner/repo or a git URL (e.g. 'anthropics/claude-plugins-official') | string | - |

## Customizations

### VS Code Extensions

- `openai.chatgpt`

## What it does

- Installs the [Codex CLI](https://developers.openai.com/codex/cli) (`@openai/codex`) globally with npm. The [`ai`](https://github.com/duplocloud/devcontainers/tree/main/src/ai) feature, which this feature depends on as `ai:2`, provides Node.js 22+.
- Installs the [Codex VS Code extension](https://marketplace.visualstudio.com/items?itemName=openai.chatgpt) (`openai.chatgpt`).
- At container creation runs `duplo-ai sync codex`. That installs the plugins and MCP servers other DuploCloud features declare (for example `atlassian`), plus the plugins and marketplaces you list in this feature's options. Failures are printed per entry and never fail container creation.

## Usage

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/ai-codex:2": {}
  }
}
```

With your own plugins:

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/ai-codex:2": {
      "marketplaces": "anthropics/claude-plugins-official,acme/codex-tools",
      "plugins": "atlassian@anthropics/claude-plugins-official,review@acme/codex-tools"
    }
  }
}
```

- `marketplaces`: comma-separated marketplace sources, `owner/repo` or a git URL. Each is added with `codex plugin marketplace add <source>`.
- `plugins`: comma-separated `name@marketplace`. Prefer the marketplace's source (`atlassian@anthropics/claude-plugins-official`), the form feature declarations use, and list that source in `marketplaces` too. The marketplace's name as Codex lists it (`atlassian@claude-plugins-official`) also works. Each is installed with `codex plugin add <name>@<marketplace name>`.

The options are written to `/usr/local/share/duplocloud/ai-agents/codex.json` at build time and applied by `duplo-ai sync codex` when the container is created.

## Plugins and MCP servers from other features

Tool features with an `ai` option write a declaration to `/usr/local/share/duplocloud/ai.d/`. For Codex:

- A declared plugin is installed after its marketplace is added. When a feature declares a plugin for Codex, its MCP server comes from the plugin and is not registered separately. Codex installs plugins from a marketplace only: a declaration with a plain `source` plugin is reported as a failure for Codex.
- Otherwise each declared MCP server is added with `codex mcp add`. Codex does not expand `${VAR}` in its config, so `duplo-ai` maps references to the settings Codex has for them, and never writes a resolved value:
  - `Authorization: Bearer ${VAR}` becomes `bearer_token_env_var = "VAR"`.
  - Any other header whose whole value is `${VAR}` becomes an `env_http_headers` entry (the header is sent with the value of `VAR`).
  - A header with no `${...}` is stored as a plain `http_headers` entry.
  - Anything else that references a variable (text around it, several variables, a default, or a variable in the url, command, args or `env`) cannot be mapped. That server is skipped with a message (`skipped mcp <name> for codex: ...`) and reported as a failure.

  `codex mcp add` has no flag for headers, so `env_http_headers` and `http_headers` are appended to `${CODEX_HOME:-~/.codex}/config.toml` and read back with `codex mcp get`; if Codex does not report them as written, `config.toml` is restored byte for byte and the server is not added. Set the variables in your environment (for example with `remoteEnv`).
- An HTTP server without a bearer variable may use OAuth. With no browser in the container, `codex mcp add` waits for a sign-in that cannot happen; after 20 seconds `duplo-ai` carries on, since the server is already configured. Run `codex mcp login <name>` to sign in.

`duplo-ai` records what it installed in `${CODEX_HOME:-~/.codex}/duplocloud-ai-state.json` and removes only those entries when they are no longer declared. Plugins, marketplaces and MCP servers you added yourself are never changed. A marketplace `duplo-ai` added is removed with `codex plugin marketplace remove <name>` unless an installed plugin still uses it. See the [`ai` feature](https://github.com/duplocloud/devcontainers/tree/main/src/ai) for the declaration format and the full ownership rules.

Run a sync by hand at any time:

```bash
duplo-ai sync codex
codex plugin list
codex mcp list
```

## Upgrading from 1.x

- The `skills` option and the `DUPLO_AI_SKILLS` variable are gone, along with skills from `duplocloud/ai-ops` and `$CODEX_HOME/skills` installs. Use plugins instead (the `plugins` and `marketplaces` options, or a tool feature's `ai` option). Skills already installed stay where they are.

## Links

- [Codex CLI](https://developers.openai.com/codex/cli)
- [Codex on GitHub](https://github.com/openai/codex)
- [Codex plugins](https://developers.openai.com/codex/plugins)
- [Codex and MCP](https://developers.openai.com/codex/mcp)
- [Codex configuration reference](https://developers.openai.com/codex/config-reference)
- [Codex IDE extension](https://developers.openai.com/codex/ide)
- [Codex for VS Code (Marketplace)](https://marketplace.visualstudio.com/items?itemName=openai.chatgpt)


---

_Note: This file was auto-generated from the [devcontainer-feature.json](https://github.com/duplocloud/devcontainers/blob/main/src/ai-codex/devcontainer-feature.json).  Add additional notes to a `NOTES.md`._
