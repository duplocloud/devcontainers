
# GitLab (gitlab)

Installs the GitLab CLI (glab) and the GitLab Workflow VS Code extension, supports self-hosted GitLab, and declares the GitLab plugin and MCP server for AI agents

## Example Usage

```json
"features": {
    "ghcr.io/duplocloud/devcontainers/gitlab:1": {}
}
```

## Options

| Options Id | Description | Type | Default Value |
|-----|-----|-----|-----|
| version | GitLab CLI (glab) version to install, or latest | string | latest |
| host | GitLab host name. Set it for a self-hosted instance, for example gitlab.example.com | string | gitlab.com |
| ai | Write an AI declaration (plugin and MCP server) that agent features install via duplo-ai sync | boolean | true |

## Customizations

### VS Code Extensions

- `GitLab.gitlab-workflow`

## What it does

Installs the [GitLab CLI](https://gitlab.com/gitlab-org/cli) (`glab`) from the `.deb` package attached to its GitLab release, and the [GitLab Workflow VS Code extension](https://marketplace.visualstudio.com/items?itemName=GitLab.gitlab-workflow) (`GitLab.gitlab-workflow`). The `.deb` is published for amd64 and arm64 and is registered with dpkg.

`latest` resolves the newest release through the GitLab releases API. A specific `version` such as `1.134.0` (a leading `v` is accepted) installs that release. Run `glab auth login` once inside the container to sign in.

## Self-hosted GitLab

Set `host` to your instance, for example `gitlab.example.com`. A leading `https://` or `http://` and trailing slashes are removed. A host containing spaces or a path is rejected. When the host is not `gitlab.com`, the `onCreateCommand` runs `glab config set --global host <host>` as the remote user so `glab` talks to your instance by default.

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/gitlab:1": {
      "host": "gitlab.example.com"
    }
  }
}
```

## AI declaration

With the `ai` option on (the default), the feature writes `/usr/local/share/duplocloud/ai.d/gitlab.json`.

> Status: `ai-claude` 2.0, `ai-codex` 2.0 and `ai-gemini` 2.0 (Antigravity) consume this declaration through `duplo-ai sync`.

Agent features (`ai-claude`, `ai-codex`, and `ai-gemini` for Antigravity) read it through `duplo-ai sync`:

- On `gitlab.com`, Claude installs the `gitlab` plugin from the official `anthropics/claude-plugins-official` marketplace.
- Agents with no plugin entry get the MCP server `https://<host>/api/v4/mcp` registered. On `gitlab.com` Claude gets the plugin instead; self-hosted hosts declare no plugin, only the MCP server.

The feature does not depend on `ai` or any agent. Without an agent feature the file is unused. Set `"ai": false` to skip it.

**Connector overlap:** the plugin and MCP server duplicate a claude.ai GitLab connector for the same service. If you use the connector, set `"ai": false` to avoid duplicate tools.

## Troubleshooting

Claude Code has had OAuth scope problems with GitLab's hosted MCP server. If authentication fails, `glab mcp serve` runs a local stdio MCP server using your `glab` login and is a workable fallback. This feature does not configure it.

## Links

- [GitLab CLI documentation](https://docs.gitlab.com/cli/)
- [GitLab CLI repository and releases](https://gitlab.com/gitlab-org/cli)
- [GitLab Workflow extension on the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=GitLab.gitlab-workflow)
- [GitLab MCP server documentation](https://docs.gitlab.com/user/gitlab_duo/model_context_protocol/mcp_server/)
- [glab mcp serve](https://docs.gitlab.com/cli/mcp/serve/)
- [Claude gitlab plugin](https://github.com/anthropics/claude-plugins-official/tree/main/external_plugins/gitlab)


---

_Note: This file was auto-generated from the [devcontainer-feature.json](https://github.com/duplocloud/devcontainers/blob/main/src/gitlab/devcontainer-feature.json).  Add additional notes to a `NOTES.md`._
