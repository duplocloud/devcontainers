
# GitHub CLI (github)

Installs GitHub CLI (gh) with optional GitHub Copilot CLI

## Example Usage

```json
"features": {
    "ghcr.io/duplocloud/devcontainers/github:2": {}
}
```

## Options

| Options Id | Description | Type | Default Value |
|-----|-----|-----|-----|
| version | GitHub CLI version to install (e.g., '2.100.0'), or 'latest' | string | latest |
| installCopilot | Install GitHub Copilot CLI extension | boolean | false |
| ai | Write an AI declaration (MCP server) that agent features install via duplo-ai sync | boolean | true |

## Customizations

### VS Code Extensions

- `github.vscode-pull-request-github`

## GitHub CLI Feature

Installs the GitHub CLI (`gh`), and optionally the GitHub Copilot CLI with `installCopilot`. Use the `version` option to pin `gh`.

### Usage in devcontainer.json

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/github:2": {
      "installCopilot": true
    }
  }
}
```

## AI declaration

With the `ai` option on (the default), the feature writes `/usr/local/share/duplocloud/ai.d/github.json`.

> Status: `ai-claude` 2.0, `ai-codex` 2.0 and `ai-gemini` 2.0 (Antigravity) consume this declaration through `duplo-ai sync`.

Agent features (`ai-claude`, `ai-codex`, and `ai-gemini` for Antigravity) read it through `duplo-ai sync` and register the [GitHub MCP server](https://github.com/github/github-mcp-server) hosted at `https://api.githubcopilot.com/mcp/`. The declaration sends `Authorization: Bearer ${MCP_GITHUB_TOKEN}`; the variable is left unexpanded in the file and each agent expands it at runtime.

- **The workspace must provide `MCP_GITHUB_TOKEN`** in the environment the agent starts in. A convenient source is `gh auth token` on the host, for example `MCP_GITHUB_TOKEN=$(gh auth token)` in `remoteEnv`.
- **Why not `GITHUB_TOKEN` or `GH_TOKEN`:** Claude Code blanks credential-named variables in MCP configuration, which breaks the official `github` plugin's header. `MCP_GITHUB_TOKEN` avoids that, and it keeps the MCP token separate from the one `gh` itself reads.
- **Antigravity skips this server.** It cannot expand environment variables in MCP headers.
- **Codex maps it** to `bearer_token_env_var = "MCP_GITHUB_TOKEN"`.
- **Connector overlap:** if you already use the claude.ai GitHub connector, this duplicates it. Set `"ai": false` to skip the declaration.

The feature does not depend on `ai` or any agent. Without an agent feature the file is unused.

## Upgrading from 1.x

- The `skills` option and the `DUPLO_AI_SKILLS` variable are gone, along with Copilot skills from `duplocloud/ai-ops`.
- The feature no longer depends on `ai`.

## Links

- [GitHub CLI manual](https://cli.github.com/manual/)
- [GitHub MCP server](https://github.com/github/github-mcp-server)
- [GitHub CLI releases](https://github.com/cli/cli/releases)
- [About GitHub Copilot CLI](https://docs.github.com/en/copilot/concepts/agents/about-copilot-cli)
- [GitHub Pull Requests extension](https://marketplace.visualstudio.com/items?itemName=GitHub.vscode-pull-request-github)


---

_Note: This file was auto-generated from the [devcontainer-feature.json](https://github.com/duplocloud/devcontainers/blob/main/src/github/devcontainer-feature.json).  Add additional notes to a `NOTES.md`._
