## What it does

Installs the [Atlassian CLI](https://developer.atlassian.com/cloud/acli/) (`acli`) from Atlassian's signed apt repository, and the [Atlassian VS Code extension](https://marketplace.visualstudio.com/items?itemName=Atlassian.atlascode). The apt repository serves amd64 and arm64.

A specific `version` such as `1.3.41` installs `acli=1.3.41*`. Run `acli jira auth login` once inside the container to sign in.

## AI declaration

With the `ai` option on (the default), the feature writes `/usr/local/share/duplocloud/ai.d/atlassian.json`. Agent features (`ai-claude`, `ai-codex`, `ai-gemini`) read it through `duplo-ai sync`:

- Claude installs the `atlassian` plugin from the official `anthropics/claude-plugins-official` marketplace.
- Antigravity installs the plugin from `https://github.com/atlassian/atlassian-mcp-server`.
- Agents with no plugin entry (Codex) get the MCP server `https://mcp.atlassian.com/v2/mcp` registered directly.

The feature does not depend on `ai` or any agent. Without an agent feature the file is unused. Set `"ai": false` to skip it.
