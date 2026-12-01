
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
| installCopilot | Install GitHub Copilot CLI extension | boolean | false |

## Customizations

### VS Code Extensions

- `github.vscode-pull-request-github`

## GitHub CLI Feature

Installs the GitHub CLI (`gh`), and optionally the GitHub Copilot CLI with `installCopilot`. Use the `version` option to pin `gh`.

## Upgrading from 1.x

- The `skills` option and the `DUPLO_AI_SKILLS` variable are gone, along with Copilot skills from `duplocloud/ai-ops`.
- The feature no longer depends on `ai`.

## Links

- [GitHub CLI manual](https://cli.github.com/manual/)
- [GitHub CLI releases](https://github.com/cli/cli/releases)
- [About GitHub Copilot CLI](https://docs.github.com/en/copilot/concepts/agents/about-copilot-cli)
- [GitHub Pull Requests extension](https://marketplace.visualstudio.com/items?itemName=GitHub.vscode-pull-request-github)
