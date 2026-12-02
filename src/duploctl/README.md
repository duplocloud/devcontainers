
# duploctl (duploctl)

Installs duploctl CLI via pip (if available) or prebuilt binary.

## Example Usage

```json
"features": {
    "ghcr.io/duplocloud/devcontainers/duploctl:1": {}
}
```

## Options

| Options Id | Description | Type | Default Value |
|-----|-----|-----|-----|
| version | Version to install (e.g. v0.3.8). If 'latest' and pip is unavailable, resolves the newest release (falling back to v0.4.5 if that fails) for binary install. | string | latest |
| ai | Write an AI declaration (MCP server) that agent features install via duplo-ai sync | boolean | true |

## Version Selection

The `version` option controls which release of `duploctl` to install. Available versions can be found at [GitHub Releases](https://github.com/duplocloud/duploctl/releases/latest).

- **Default:** `latest`
  - If `python3` + `pip` are available: installs the most recent version available on PyPI
  - If `pip` is not available: resolves the newest GitHub release and installs its prebuilt binary, falling back to `v0.4.5` if the latest release cannot be resolved
- **Specific version:** e.g., `v0.3.8` or `0.3.8` — installs that exact release via pip (when available) or binary. The pin always wins: with `ai` on, a pinned version that `duplocloud-mcp` cannot run with is still installed as pinned, and the MCP server is skipped (see [AI declaration](#ai-declaration)).

### Usage Examples

Install default (`latest`):

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/duploctl:1": {}
  }
}
```

Install a specific version:

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/duploctl:1": {
      "version": "v0.3.8"
    }
  }
}
```

## Installation Methods

The feature automatically selects the best installation method based on your container environment:

### Pip Install (Preferred)

If `python3` and `pip` are available in the container, `duploctl` is installed via pip. This is the preferred install method because it can install `latest` without needing to know a specific release tag.

- Uses version specified in the `version` option, or latest if `version: latest`
- Installed via `python3 -m pip`

### Binary Install (Fallback)

If Python is not available, the feature downloads and installs a prebuilt binary from [GitHub Releases](https://github.com/duplocloud/duploctl/releases/latest).

- If `version: latest`, the feature resolves the newest release from GitHub; if that fails it falls back to `v0.4.5` to keep installs working in minimal images
- Binary is extracted to `/usr/local/bin`
- Automatically detects your system architecture (amd64 or arm64) and OS (linux, darwin, windows)

Choose the binary installation method if your container doesn't include Python or if you prefer a self-contained executable.

## AI declaration

With the `ai` option on (the default), the feature writes `/usr/local/share/duplocloud/ai.d/duploctl.json`.

> Status: `ai-claude` 2.0, `ai-codex` 2.0 and `ai-gemini` 2.0 (Antigravity) consume this declaration through `duplo-ai sync`.

Agent features (`ai-claude`, `ai-codex`, and `ai-gemini` for Antigravity) read it through `duplo-ai sync` and register a stdio MCP server that runs `duploctl mcp`. The `mcp` command is a plugin from the separate [`duplocloud-mcp`](https://pypi.org/project/duplocloud-mcp/) Python package, not part of `duplocloud-client`. It uses the `duploctl` on the `PATH`, so the agent needs your DuploCloud credentials in its environment the same way the CLI does. The feature does not depend on `ai` or any agent. Set `"ai": false` to skip it.

- **Pip path:** `duplocloud-client` and `duplocloud-mcp` (latest) are installed in one `pip install`, so `duplocloud-mcp` can never change the `duploctl` version you pinned. If the two cannot be installed together (`duplocloud-mcp` needs a newer `duplocloud-client`, for example 0.4.2 or later, and Python 3.10 or later), the install prints a warning, installs `duplocloud-client` alone at the requested version, and writes no declaration. If the installed `duplocloud-client` ever ends up different from your pin, `duplocloud-mcp` is removed, the pin is reinstalled, and no declaration is written.
- **Binary path** (no Python/pip): the MCP server is unavailable, so no declaration is written and the install prints a note.

## Links

- [duploctl documentation](https://cli.duplocloud.com/)
- [duploctl repository and releases](https://github.com/duplocloud/duploctl)
- [duplocloud-mcp repository](https://github.com/duplocloud/mcp)
- [duplocloud-mcp on PyPI](https://pypi.org/project/duplocloud-mcp/)
- [Duploctl JIT update_aws_config](https://cli.duplocloud.com/Jit/#duplo_resource.jit.DuploJit.update_aws_config) - Documentation for auto-configuring AWS CLI with JIT credentials


---

_Note: This file was auto-generated from the [devcontainer-feature.json](https://github.com/duplocloud/devcontainers/blob/main/src/duploctl/devcontainer-feature.json).  Add additional notes to a `NOTES.md`._
