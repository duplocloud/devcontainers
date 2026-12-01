## Version Selection

The `version` option controls which release of `duploctl` to install. Available versions can be found at [GitHub Releases](https://github.com/duplocloud/duploctl/releases/latest).

- **Default:** `latest`
  - If `python3` + `pip` are available: installs the most recent version available on PyPI
  - If `pip` is not available: installs `v0.3.8` via a prebuilt binary (fallback)
- **Specific version:** e.g., `v0.3.8` or `0.3.8` — installs that exact release via pip (when available) or binary

### Usage Examples

Install default (`latest`):

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/duploctl:latest": {}
  }
}
```

Install a specific version:

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/duploctl:latest": {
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

- If `version: latest`, the feature falls back to `v0.3.8` (hardcoded) to keep installs working in minimal images
- Binary is extracted to `/usr/local/bin`
- Automatically detects your system architecture (amd64 or arm64) and OS (linux, darwin, windows)

Choose the binary installation method if your container doesn't include Python or if you prefer a self-contained executable.

## AI declaration

With the `ai` option on (the default), the feature writes `/usr/local/share/duplocloud/ai.d/duploctl.json`.

> Status: Agent sync arrives with `ai-claude` 2.0, `ai-codex` 2.0 and `ai-gemini` 2.0 (Antigravity); until then declarations are written but nothing consumes them.

Agent features (`ai-claude`, `ai-codex`, and `ai-gemini` for Antigravity) read it through `duplo-ai sync` and register a stdio MCP server that runs `duploctl mcp`. The `mcp` command is a plugin from the separate [`duplocloud-mcp`](https://pypi.org/project/duplocloud-mcp/) Python package, not part of `duplocloud-client`. When `ai` is on and the pip install path is used, the feature also installs `duplocloud-mcp` (latest). On the binary path (no Python/pip) the MCP server is unavailable, so no declaration is written and the install prints a note. It uses the `duploctl` on the `PATH`, so the agent needs your DuploCloud credentials in its environment the same way the CLI does. The feature does not depend on `ai` or any agent. Set `"ai": false` to skip it.

## References 

- [Duploctl JIT update_aws_config](https://cli.duplocloud.com/Jit/#duplo_resource.jit.DuploJit.update_aws_config) - Documentation for auto-configuring AWS CLI with JIT credentials

## Links

- [duploctl documentation](https://cli.duplocloud.com/)
- [duploctl repository and releases](https://github.com/duplocloud/duploctl)
- [duplocloud-mcp repository](https://github.com/duplocloud/mcp)
- [duplocloud-mcp on PyPI](https://pypi.org/project/duplocloud-mcp/)
