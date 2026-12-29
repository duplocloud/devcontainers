
# GitHub CLI (github)

Installs GitHub CLI (gh) and gh-token, with optional GitHub Copilot CLI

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

## gh-token

`gh-token` gives the GitHub token this container uses, from the first source that has one:

1. `MCP_GITHUB_TOKEN` that you set: no `MCP_GITHUB_TOKEN_SOURCE`, or one other than `gh-login`.
2. `GH_TOKEN` that you set, when it differs from `MCP_GITHUB_TOKEN`.
3. `MCP_GITHUB_TOKEN` copied from the host's `gh` login, marked `MCP_GITHUB_TOKEN_SOURCE=gh-login`.
4. `gh auth login` inside the container.

A token that GitHub refuses is reported, and `gh-token` never moves on to the next source. `GITHUB_TOKEN` is left out on purpose, although `gh` reads it (Codespaces and Actions set it): set `MCP_GITHUB_TOKEN` or `GH_TOKEN` instead.

```bash
gh-token --check duplocloud/devcontainers
```

prints where the token came from, its kind, account, scopes and expiry, and whether it can read that repository. A GitHub App installation token has no account, so it is checked through the repositories it can see. A repository that answers 404, or an organization whose SSO has not authorized the token, fails the check. It never prints the token. The container runs `gh-token --check` once at every start; a failure is reported and never stops the container.

`gh-token` alone prints the token for a pipe or `$(gh-token)`, and refuses a terminal unless you add `--show`. `gh-token --header` prints `{"Authorization": "Bearer <token>"}` for an MCP client.

### Which token to give it

`gh auth token` on the host prints the OAuth token of your `gh` login. It does not expire and carries every scope you granted `gh`, often `repo` and `admin:org`, and every process in the container can read it. `gh-token --check` warns about such a token. Prefer a [fine-grained personal access token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#creating-a-fine-grained-personal-access-token) for the one owner you work in, with an expiry, set as `MCP_GITHUB_TOKEN`.

To pass the host's login in anyway, write it to an ignored env file on the host before the container starts (for example in an `initializeCommand` script):

```bash
mkdir -p .secrets
( umask 077; printf 'MCP_GITHUB_TOKEN=%s\nMCP_GITHUB_TOKEN_SOURCE=gh-login\n' "$(gh auth token)" > .secrets/github.env )
```

and read it in `devcontainer.json`. Docker reads the env file when it creates the container, so a new token there needs a rebuild, not a restart:

```json
{
  "runArgs": ["--env-file=${localWorkspaceFolder}/.secrets/github.env"],
  "remoteEnv": { "GH_TOKEN": "${containerEnv:MCP_GITHUB_TOKEN}" }
}
```

## AI declaration

With the `ai` option on (the default), the feature writes `/usr/local/share/duplocloud/ai.d/github.json`.

> Status: `ai-claude` 2.0, `ai-codex` 2.0 and `ai-gemini` 2.0 (Antigravity) consume this declaration through `duplo-ai sync`; `ai` 2.2 checks its `headersHelper`.

Agent features (`ai-claude`, `ai-codex`, and `ai-gemini` for Antigravity) read it through `duplo-ai sync` and register the [GitHub MCP server](https://github.com/github/github-mcp-server) hosted at `https://api.githubcopilot.com/mcp/`.

- **Claude Code** runs `gh-token --header` when it connects, so it uses the token `gh-token --check` reports. When `gh-token` fails, Claude sends the declaration's static `Authorization: Bearer ${MCP_GITHUB_TOKEN}` instead. `duplo-ai` registers the server at user scope, where Claude passes the helper your environment. In a project `.mcp.json` or a plugin, Claude removes variables whose names contain `TOKEN`, and `gh-token` would find only a `gh` login made in the container.
- **Codex** maps the static header to `bearer_token_env_var = "MCP_GITHUB_TOKEN"`. When your own `GH_TOKEN` differs from it, Codex still sends `MCP_GITHUB_TOKEN`; `gh-token --check` says so.
- **A `GH_TOKEN` that `gh-token` refuses** (a quote or space in it) makes `--header` fail, and Claude then sends the static header, `MCP_GITHUB_TOKEN`, which may be the host's broader login. The check at container start reports the bad token.
- **Antigravity skips this server.** It cannot expand environment variables in MCP headers.
- **Without any token** the server answers HTTP 400, "Authorization header is badly formatted". Run `gh-token --check`.
- **Why not `GITHUB_TOKEN` or `GH_TOKEN` in the declaration:** Claude Code blanks credential-named variables in MCP configuration, which breaks the official `github` plugin's header. `MCP_GITHUB_TOKEN` avoids that.
- **Connector overlap:** if you already use the claude.ai GitHub connector, this duplicates it. Set `"ai": false` to skip the declaration. `gh-token` is installed either way.

The feature does not depend on `ai` or any agent. Without an agent feature the file is unused.

## Upgrading from 2.0

Nothing to change. A token copied from the host's `gh` login is reported as set by you until you add `MCP_GITHUB_TOKEN_SOURCE=gh-login` beside it.

## Upgrading from 1.x

- The `skills` option and the `DUPLO_AI_SKILLS` variable are gone, along with Copilot skills from `duplocloud/ai-ops`.
- The feature no longer depends on `ai`.

## Links

- [GitHub CLI manual](https://cli.github.com/manual/)
- [GitHub MCP server](https://github.com/github/github-mcp-server)
- [Fine-grained personal access tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
- [Claude Code MCP headersHelper](https://code.claude.com/docs/en/mcp)
- [GitHub CLI releases](https://github.com/cli/cli/releases)
- [About GitHub Copilot CLI](https://docs.github.com/en/copilot/concepts/agents/about-copilot-cli)
- [GitHub Pull Requests extension](https://marketplace.visualstudio.com/items?itemName=GitHub.vscode-pull-request-github)


---

_Note: This file was auto-generated from the [devcontainer-feature.json](https://github.com/duplocloud/devcontainers/blob/main/src/github/devcontainer-feature.json).  Add additional notes to a `NOTES.md`._
