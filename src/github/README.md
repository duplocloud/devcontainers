
# GitHub CLI (github)

Installs GitHub CLI (gh) with optional GitHub Copilot CLI and skills support

## Example Usage

```json
"features": {
    "ghcr.io/duplocloud/devcontainers/github:1": {}
}
```

## Options

| Options Id | Description | Type | Default Value |
|-----|-----|-----|-----|
| version | GitHub CLI version to install (e.g., '2.100.0'), or 'latest' | string | latest |
| installCopilot | Install GitHub Copilot CLI extension | boolean | false |
| skills | Comma-separated list of Copilot skills to install (e.g., 'tf-module,api-design'). Skills are always downloaded when specified, regardless of authentication status. | string | - |

## Customizations

### VS Code Extensions

- `github.vscode-pull-request-github`

## Copilot Skills Location
GitHub Copilot agent skills are installed to the user scope directory `~/.copilot/skills` as documented in [Copilot Agent Skills](https://code.visualstudio.com/docs/copilot/customization/agent-skills). This feature downloads skills during container creation so they are ready for Copilot to discover.

Example:
```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/github:1": {
      "skills": "tf-module,devcontainers"
    }
  }
}
```
This installs skills into `~/.copilot/skills/` inside the container.


---

_Note: This file was auto-generated from the [devcontainer-feature.json](https://github.com/duplocloud/devcontainers/blob/main/src/github/devcontainer-feature.json).  Add additional notes to a `NOTES.md`._
