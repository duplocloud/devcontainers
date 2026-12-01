
# Gemini CLI AI (ai-gemini)

Google's Gemini CLI with VS Code integration

## Example Usage

```json
"features": {
    "ghcr.io/duplocloud/devcontainers/ai-gemini:2": {}
}
```

## Customizations

### VS Code Extensions

- `Google.geminicodeassist`

## Gemini CLI AI Feature

This feature installs [Google's Gemini CLI](https://geminicli.com/docs/) and the Gemini Code Assist VS Code extension.

Gemini CLI is meant for teams on Gemini Code Assist Standard or Enterprise, and for paid GCP API keys. The same feature will also provide the Antigravity CLI, which is coming in this release.

### What's Included

- **Gemini CLI** - `@google/gemini-cli` npm package installed globally
- **VS Code Extension** - [Gemini Code Assist](https://marketplace.visualstudio.com/items?itemName=Google.geminicodeassist)
- **`duplo-ai`** - comes from the `ai` feature, which this feature depends on (`ai:2`)

### Usage in devcontainer.json

```json
{
  "features": {
    "ghcr.io/duplocloud/devcontainers/ai-gemini:2": {}
  }
}
```

## Upgrading from 1.x

- The `skills` option and the `DUPLO_AI_SKILLS` variable are gone, along with skills from `duplocloud/ai-ops`.
- The feature now depends on `ai:2`.

## Links

- [Gemini CLI repository](https://github.com/google-gemini/gemini-cli)
- [Gemini CLI documentation](https://geminicli.com/docs/)
- [Gemini Code Assist Standard and Enterprise](https://codeassist.google/products/standard)
- [Gemini Code Assist (VS Code Marketplace)](https://marketplace.visualstudio.com/items?itemName=Google.geminicodeassist)
