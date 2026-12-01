## What it does

Installs the [GitLab CLI](https://gitlab.com/gitlab-org/cli) (`glab`) from the `.deb` package attached to its GitLab release, and the [GitLab Workflow VS Code extension](https://open-vsx.org/extension/GitLab/gitlab-workflow) (`GitLab.gitlab-workflow`). The `.deb` is published for amd64 and arm64 and is registered with dpkg.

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

With the `ai` option on (the default), the feature writes `/usr/local/share/duplocloud/ai.d/gitlab.json`. Agent features (`ai-claude`, `ai-codex`, `ai-gemini`) read it through `duplo-ai sync`:

- On `gitlab.com`, Claude installs the `gitlab` plugin from the official `anthropics/claude-plugins-official` marketplace.
- Every host registers the MCP server `https://<host>/api/v4/mcp`. Self-hosted hosts declare no plugin, only the MCP server.

The feature does not depend on `ai` or any agent. Without an agent feature the file is unused. Set `"ai": false` to skip it.

## Troubleshooting

Claude Code has had OAuth scope problems with GitLab's hosted MCP server. If authentication fails, `glab mcp serve` runs a local stdio MCP server using your `glab` login and is a workable fallback. This feature does not configure it.
