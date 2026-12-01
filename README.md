# DuploCloud Devcontainers

A curated list of dev workspace features to help anyone with a DuploCloud powered workspace. 

## Project Structure 

The following sections are each a directory or file in the top level of the repo and a description of what's inside. 

### `src`

A number of features for devcontainers are included for ultimate customization. Each of these are distributed to the Github artifacts and can be used by other devcontainers to add functionality. 

### `test`

Test scripts for each feature are included here. These can be run locally or in CI to verify the features work as expected.

## Features

The following devcontainer features are available in this repository:

- **[ai](src/ai/)** - Base for the AI features: Node.js 22+ and the `duplo-ai` CLI that syncs declared plugins and MCP servers into agents
- **[ai-claude](src/ai-claude/)** - Installs Claude Code (native build) with VS Code integration, and syncs plugins and MCP servers into it
- **[ai-codex](src/ai-codex/)** - Installs the Codex CLI with VS Code integration, and syncs plugins and MCP servers into it
- **[ai-gemini](src/ai-gemini/)** - Installs the Gemini CLI and the Antigravity CLI (`agy`) with VS Code integration, and syncs plugins and MCP servers into Antigravity
- **[atlassian](src/atlassian/)** - Installs the Atlassian CLI (`acli`) and VS Code extension, and declares the Atlassian plugin and MCP server for AI agents
- **[aws-cli](src/aws-cli/)** - Installs AWS CLI with custom aliases
- **[direnv](src/direnv/)** - Installs direnv and a DuploCloud direnvrc
- **[duploctl](src/duploctl/)** - Installs the duploctl CLI via pip or a prebuilt binary, and declares the DuploCloud MCP server for AI agents
- **[gcloud-cli](src/gcloud-cli/)** - Installs Google Cloud CLI with multi-architecture support
- **[git](src/git/)** - Configures git with user settings, signing keys, plugins, and global gitignore
- **[github](src/github/)** - Installs the GitHub CLI (`gh`) with optional Copilot CLI, and declares the GitHub MCP server for AI agents
- **[gitkraken](src/gitkraken/)** - Installs GitKraken CLI and GitLens VS Code extension, and declares the GitKraken plugin and MCP server for AI agents
- **[gitlab](src/gitlab/)** - Installs the GitLab CLI (`glab`) and VS Code extension, supports self-hosted GitLab, and declares the GitLab plugin and MCP server for AI agents
- **[kubernetes](src/kubernetes/)** - Configures Kubernetes with DuploCloud JIT authentication and VS Code extensions
- **[onepassword-cli](src/onepassword-cli/)** - Installs 1Password CLI with automatic SSH key configuration
- **[openvpn](src/openvpn/)** - Installs OpenVPN client for connecting to VPN networks
- **[terraform](src/terraform/)** - Installs Terraform with DuploCloud-specific helper functions

## AI Integration

AI agents get their plugins and MCP servers from the features that need them, not from per-project setup.

- **Declarations.** A tool feature (`atlassian`, `github`, `gitlab`, `gitkraken`, `duploctl`) has an `ai` option, on by default. When on, it writes a small JSON declaration to `/usr/local/share/duplocloud/ai.d/<feature-id>.json` listing the plugins and MCP servers it offers. Tool features never depend on an agent feature; with no agent installed the file is unused.
- **Agents.** `ai-claude`, `ai-codex` and `ai-gemini` (Antigravity) each depend on `ai:2`. When the container is created they run `duplo-ai sync <agent>`, which installs what the declarations ask for into that agent.
- **Plugins preferred, MCP as fallback.** Where a declaration lists a plugin for an agent, the plugin is installed and the MCP server is not registered separately, because the plugin carries it. Agents with no plugin entry get the MCP server directly. A plugin entry with `includesMcp: false` means the plugin does not bring the server, so both are installed.
- **No secrets on disk.** Headers and environment values only reference variables, such as `Bearer ${MCP_GITHUB_TOKEN}`; `duplo-ai` never writes a resolved value.
- **Ownership and pruning.** `duplo-ai` records only what it installed and removes those entries when they are no longer declared (feature removed, `ai` set to `false`). Anything you added by hand is left alone.
- **Opt out.** Set `"ai": false` on a tool feature, for example when a claude.ai connector already covers the same service.

The declaration schema, rules and commands are documented in [src/ai/NOTES.md](src/ai/NOTES.md).

## Creating Features

Each feature lives in `src/<feature-name>/` with this structure:

```
src/<feature-name>/
├── devcontainer-feature.json  # Metadata, options, dependencies
├── install.sh                 # Installation script (runs as root)
├── scripts/                   # Container scripts (if needed)
└── (optional files)           # Additional scripts or configs
```

### devcontainer-feature.json

Defines the feature metadata per the [Features Schema](https://containers.dev/implementors/features/):

```json
{
  "id": "my-feature",
  "version": "1.0.0",
  "name": "My Feature",
  "description": "What it does",
  "options": {
    "version": {
      "type": "string",
      "default": "latest"
    }
  },
  "installsAfter": [], # transient dependencies
  "dependsOn": {}      # dependencies
}
```

### install.sh

Runs during container build. Access options via environment variables (`$VERSION`).

```bash
#!/usr/bin/env bash
set -e
echo "Installing with version: ${VERSION}"
```

### Testing Features

Each feature has tests in `test/<feature-name>/` with the following structure:

```
test/<feature-name>/
├── test.sh              # Main test file (always runs)
├── scenarios.json       # Test scenarios with different options
├── <scenario-name>.sh   # Test for each scenario
└── (optional)           # Additional test files
```

#### Run All Tests

```bash
devcontainer features test
```

#### Test a Specific Feature

Put the target (`.`) before `-f`; a path placed after `-f` is read as a second feature.

```bash
devcontainer features test . -f <feature-name>
```

Example:
```bash
devcontainer features test . -f kubernetes
```

#### Test Only Scenarios

```bash
devcontainer features test . -f <feature-name> --skip-autogenerated --skip-duplicated
```

#### Test Options

- `--base-image` - Specify base image (default: `ubuntu:focal`)
- `--skip-autogenerated` - Skip auto-generated tests
- `--skip-scenarios` - Skip scenario tests
- `--skip-duplicated` - Skip duplicate/idempotence tests

Full documentation: [Dev Container Features Testing Guide](https://github.com/devcontainers/cli/blob/main/docs/features/test.md)

See [Feature Starter Repo](https://github.com/devcontainers/feature-starter) for additional testing patterns.

## Feature Dependencies

> **Note:** The `dependsOn` property in devcontainer features only ensures that dependent features are installed—it does **not** pass options between features. If you need to configure options for a dependent feature, you must explicitly include it in your `devcontainer.json` with the desired options. Manually including a feature satisfies any `dependsOn` requirements from other features.

Example with `gitkraken` which depends on `git`:

```json
{
  "features": {
    // GitKraken will automatically install git feature
    "ghcr.io/duplocloud/devcontainers/gitkraken:1": {},
    
    // Explicitly include git to configure its options
    "ghcr.io/duplocloud/devcontainers/git:1": {
      "userName": "Your Name",
      "userEmail": "you@example.com"
    }
  }
}
```

Prefer depending on an upstream devcontainer feature (`dependsOn`) over installing the tool yourself. Users can then pin a version by adding that upstream feature to their own `devcontainer.json`, as `aws-cli`, `git`, `terraform` and `kubernetes` do. Pin the major of every dependency, never `:latest`.

## Devcontainer Base Image

You can use any docker image you like for the base image.
We recommend this is as a sane starting point: `mcr.microsoft.com/vscode/devcontainers/python:3.13`

## References 

- [Devcontainer CLI Git Repo](https://github.com/devcontainers/cli)
- [Feature Starter Github Repo](https://github.com/devcontainers/feature-starter) - The template repo for building devcontainer features.
- [Developing inside a container - vscode](https://code.visualstudio.com/docs/devcontainers/containers)
- [Github Codespaces Intro to Devcontainers](https://docs.github.com/en/codespaces/setting-up-your-project-for-codespaces/adding-a-dev-container-configuration/introduction-to-dev-containers)
- [Available Dev Container Templates](https://containers.dev/templates)
- [Available Dev Container Features](https://containers.dev/features)
- [Schema for Features json](https://containers.dev/implementors/features/)
- [Node.js Devcontainer](https://github.com/nodejs/devcontainer)
- [GitKraken CLI Documentation](https://www.gitkraken.com/cli)
- [GitLens VS Code Extension](https://marketplace.visualstudio.com/items?itemName=eamodio.gitlens)
- [GitKraken Website](https://www.gitkraken.com/gitlens)
- [Atlassian CLI (acli)](https://developer.atlassian.com/cloud/acli/)
- [GitLab CLI (glab)](https://docs.gitlab.com/cli/)
- [Atlassian Rovo MCP Server](https://support.atlassian.com/atlassian-rovo-mcp-server/docs/getting-started-with-the-atlassian-remote-mcp-server/)
- [GitLab MCP Server](https://docs.gitlab.com/user/gitlab_duo/model_context_protocol/mcp_server/)
- [Antigravity CLI](https://antigravity.google/docs/getting-started)
- [Claude Code Plugins](https://code.claude.com/docs/en/plugins)
- [Codex Plugins](https://developers.openai.com/codex/plugins)
