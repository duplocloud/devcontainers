#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

DECL=/usr/local/share/duplocloud/ai.d/github.json

check "declaration content" node -e "
  const d = JSON.parse(require('fs').readFileSync('${DECL}', 'utf8'));
  if (d.feature !== 'github') process.exit(1);
  if (d.plugins) process.exit(1);
  const m = d.mcp.github;
  if (m.type !== 'http') process.exit(1);
  if (m.url !== 'https://api.githubcopilot.com/mcp/') process.exit(1);
  if (m.headers.Authorization !== 'Bearer \${MCP_GITHUB_TOKEN}') process.exit(1);
"

check "duplo-ai loads the github declaration" bash -c 'set -o pipefail; duplo-ai list | grep -x "  github" >/dev/null'

_DONE=1; reportResults
