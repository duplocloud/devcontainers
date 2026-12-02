
# Atlassian (atlassian)

Installs the Atlassian CLI (acli) and the Atlassian VS Code extension, and declares the Atlassian plugin and MCP server for AI agents

## Example Usage

```json
"features": {
    "ghcr.io/duplocloud/devcontainers/atlassian:1": {}
}
```

## Options

| Options Id | Description | Type | Default Value |
|-----|-----|-----|-----|
| version | Atlassian CLI (acli) version to install, or latest | string | latest |
| ai | Write an AI declaration (plugin and MCP server) that agent features install via duplo-ai sync | boolean | true |

## Customizations

### VS Code Extensions

- `Atlassian.atlascode`

## What it does

Installs the [Atlassian CLI](https://developer.atlassian.com/cloud/acli/) (`acli`) from Atlassian's signed apt repository, and the [Atlassian VS Code extension](https://marketplace.visualstudio.com/items?itemName=Atlassian.atlascode). The apt repository serves amd64 and arm64.

A specific `version` such as `1.3.41` installs the apt package `acli=1.3.41~*`. Run `acli jira auth login` once inside the container to sign in.

## AI declaration

With the `ai` option on (the default), the feature writes `/usr/local/share/duplocloud/ai.d/atlassian.json`.

> Status: `ai-claude` 2.0, `ai-codex` 2.0 and `ai-gemini` 2.0 (Antigravity) consume this declaration through `duplo-ai sync`.

Agent features (`ai-claude`, `ai-codex`, and `ai-gemini` for Antigravity) read it through `duplo-ai sync`:

- Claude installs the `atlassian` plugin from the official `anthropics/claude-plugins-official` marketplace.
- Antigravity installs the plugin from `https://github.com/atlassian/atlassian-mcp-server` (15 Atlassian skills) **and** gets the MCP server `https://mcp.atlassian.com/v2/mcp` registered directly. The repository's MCP config is in Claude Code's format, which Antigravity does not load, so its plugin entry says `"includesMcp": false`.
- Agents with no plugin entry (Codex) get the MCP server registered directly.

The feature does not depend on `ai` or any agent. Without an agent feature the file is unused. Set `"ai": false` to skip it.

If you use the claude.ai Atlassian connector, note that the plugin's MCP server is the same Atlassian Rovo server the connector uses. Set `"ai": false` if you do not want the plugin's skills, to avoid duplicate tools.

## Example

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/atlassian:1": {
      "version": "latest",
      "ai": true
    }
  }
}
```

## Links

- [Atlassian CLI documentation](https://developer.atlassian.com/cloud/acli/)
- [Install the Atlassian CLI](https://developer.atlassian.com/cloud/acli/guides/install-acli/)
- [Atlassian for VS Code on the Marketplace](https://marketplace.visualstudio.com/items?itemName=Atlassian.atlascode)
- [Atlassian MCP server plugin repository](https://github.com/atlassian/atlassian-mcp-server)
- [Claude official plugin marketplace](https://github.com/anthropics/claude-plugins-official)
- [Atlassian Rovo MCP server: getting started](https://support.atlassian.com/atlassian-rovo-mcp-server/docs/getting-started-with-the-atlassian-remote-mcp-server/)


---

_Note: This file was auto-generated from the [devcontainer-feature.json](https://github.com/duplocloud/devcontainers/blob/main/src/atlassian/devcontainer-feature.json).  Add additional notes to a `NOTES.md`._
