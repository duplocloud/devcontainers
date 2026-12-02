
# Gemini CLI and Antigravity CLI AI (ai-gemini)

Google's Gemini CLI and Antigravity CLI (agy) with VS Code integration, plus the plugins and MCP servers other features declare

## Example Usage

```json
"features": {
    "ghcr.io/duplocloud/devcontainers/ai-gemini:2": {}
}
```

## Options

| Options Id | Description | Type | Default Value |
|-----|-----|-----|-----|
| antigravity | Install the Antigravity CLI (agy) and sync declared plugins and MCP servers into it. Turn off to keep only Gemini CLI | boolean | true |
| plugins | Comma-separated Antigravity plugins to install, as name@marketplace (e.g. 'firebase@antigravity-plugins-official'; marketplace installs need an agy sign-in) | string | - |
| marketplaces | Comma-separated plugin marketplaces. agy cannot add marketplaces: only its built-in antigravity-plugins-official and antigravity-plugins-partners work | string | - |

## Customizations

### VS Code Extensions

- `Google.geminicodeassist`

## What it does

This feature installs Google's two coding-agent CLIs and the Gemini Code Assist VS Code extension:

- **[Antigravity CLI](https://antigravity.google/docs/getting-started) (`agy`)**, Google's newer agent harness. It replaced Gemini CLI for personal Google accounts, and it is what plugins and MCP servers from other DuploCloud features are synced into. Installed by default; set `antigravity` to `false` to skip it.
- **[Gemini CLI](https://geminicli.com/docs/) (`gemini`)**, the `@google/gemini-cli` npm package, installed globally. Keep using it with [Gemini Code Assist Standard or Enterprise](https://codeassist.google/products/standard) or a paid Google Cloud API key.
- **[Gemini Code Assist](https://marketplace.visualstudio.com/items?itemName=Google.geminicodeassist)** (`Google.geminicodeassist`) for VS Code.

It depends on the [`ai`](https://github.com/duplocloud/devcontainers/tree/main/src/ai) feature (`ai:2`), which provides Node.js 22+ and `duplo-ai`.

### Antigravity CLI install

`agy` is installed with Google's installer (`curl -fsSL https://antigravity.google/cli/install.sh | bash`), run as the remote user. The binary lands in that user's `~/.local/bin/agy` (the installer also adds that directory to the user's shell profiles), and `/usr/local/bin/agy` links to it so every user and root can run it. Because that link points into the remote user's home, root running `agy` executes a binary the remote user can write; treat running it as root like running anything else that user controls. `agy` updates itself in the background, in place. The feature also installs `git` (with apt, only if missing), since `agy plugin install <url>` clones the plugin with the system `git`. Sign in the first time you run `agy`; listing and installing plugins from a repository URL work without signing in.

At container creation the feature runs `duplo-ai sync antigravity`, which installs the plugins and MCP servers other DuploCloud features declare (for example `atlassian`), plus the plugins in this feature's options. Failures are printed per entry and never fail container creation. With `antigravity` off nothing is synced.

## Usage

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/ai-gemini:2": {}
  }
}
```

Gemini CLI only (Code Assist Standard/Enterprise or a paid GCP key):

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/ai-gemini:2": {
      "antigravity": false
    }
  }
}
```

With your own Antigravity plugins:

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/ai-gemini:2": {
      "plugins": "firebase@antigravity-plugins-official,stripe@antigravity-plugins-partners"
    }
  }
}
```

### Options

- `antigravity` (default `true`): install `agy` and sync into it.
- `plugins`: comma-separated `name@marketplace`. Each is installed with `agy plugin install <name>@<marketplace>`. Antigravity has two marketplaces, `antigravity-plugins-official` (Google) and `antigravity-plugins-partners`, and installing from them needs an `agy` sign-in. Before you sign in, each one fails with `unknown marketplace` and is retried on the next sync (run `duplo-ai sync antigravity` after signing in).
- `marketplaces`: accepted for parity with the other agent features, but `agy` has no command to add a marketplace. The two built-in ones are always available; any other is reported as a failure and never added.

The options are written to `/usr/local/share/duplocloud/ai-agents/antigravity.json` at build time.

## Plugins and MCP servers from other features

Tool features with an `ai` option write a declaration to `/usr/local/share/duplocloud/ai.d/`. For Antigravity:

- A plugin declared with a `source` URL is installed with `agy plugin install <url>`. `agy` would silently replace an installed plugin of the same name, so `duplo-ai` first reads the plugin's name with `agy plugin validate <url> --json` (a read-only fetch) and refuses to install over a same-named plugin that came from anywhere else. Use the repository URL, not a subfolder URL. A declared `plugin@marketplace` is installed as above. When a feature declares a plugin for Antigravity, its MCP server is expected to come from the plugin and is not registered separately, unless the plugin entry says `"includesMcp": false` (as `atlassian` does: Antigravity gets Atlassian's skills from the plugin and the Atlassian MCP server from `mcp_config.json`).
- Otherwise each declared MCP server is written to `~/.gemini/config/mcp_config.json` under `mcpServers.<name>`: `serverUrl` (plus any literal `headers`) for an HTTP server, `command`, `args` and `env` for a stdio one. That is the shape `agy mcp add` writes. Every other server and key in the file is kept, along with its indentation. The file is replaced at its real path through a temp file (a symlinked file stays a symlink and keeps its mode), and if it does not read back as written it is restored byte for byte. A file `duplo-ai` cannot parse as plain JSON (for example one with `//` comments, which `agy` accepts) is reported and left untouched.
- **`${VAR}` servers are skipped.** Antigravity does not expand environment variables in `mcp_config.json`, and `duplo-ai` never writes a resolved value, so a server whose url, headers, command, args or env reference `${VAR}` is not written for Antigravity. The sync prints `skipped mcp <name>: it references an environment variable (${...}) and antigravity cannot expand them, so it is not written`. The `github` MCP server (`Authorization: Bearer ${MCP_GITHUB_TOKEN}`) is one of these; add it yourself with `agy mcp add` if you want it.
- Remote servers sign in with OAuth when `agy` first connects to them.

`duplo-ai` records what it installed in `~/.gemini/config/duplocloud-ai-state.json` and removes only those entries when they are no longer declared. Plugins and MCP servers you added yourself are never changed, even when a declaration uses the same name. See the [`ai` feature](https://github.com/duplocloud/devcontainers/tree/main/src/ai) for the declaration format and the full ownership rules.

Run a sync by hand at any time:

```bash
duplo-ai sync antigravity
agy plugin list
agy mcp list
```

## Upgrading from 1.x

- The `skills` option and the `DUPLO_AI_SKILLS` variable are gone, along with skills from `duplocloud/ai-ops`. Use plugins instead (the `plugins` option, or a tool feature's `ai` option).
- The feature now depends on `ai:2`.
- The Antigravity CLI is new and on by default; set `"antigravity": false` to keep the 1.x footprint (Gemini CLI only).

## Links

- [Antigravity CLI: get started](https://antigravity.google/docs/getting-started)
- [Antigravity plugins](https://antigravity.google/docs/plugins)
- [Antigravity Marketplace](https://antigravity.google/docs/marketplace)
- [Antigravity MCP](https://antigravity.google/docs/mcp)
- [Antigravity CLI installer](https://antigravity.google/cli/install.sh)
- [Gemini CLI repository](https://github.com/google-gemini/gemini-cli)
- [Gemini CLI documentation](https://geminicli.com/docs/)
- [Gemini Code Assist Standard and Enterprise](https://codeassist.google/products/standard)
- [Gemini Code Assist (VS Code Marketplace)](https://marketplace.visualstudio.com/items?itemName=Google.geminicodeassist)


---

_Note: This file was auto-generated from the [devcontainer-feature.json](https://github.com/duplocloud/devcontainers/blob/main/src/ai-gemini/devcontainer-feature.json).  Add additional notes to a `NOTES.md`._
