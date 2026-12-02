#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

DECL=/usr/local/share/duplocloud/ai.d/atlassian.json

check "declaration content" node -e "
  const d = JSON.parse(require('fs').readFileSync('${DECL}', 'utf8'));
  if (d.feature !== 'atlassian') process.exit(1);
  if (d.plugins.length !== 2) process.exit(1);
  const [claude, agy] = d.plugins;
  if (claude.agents.join() !== 'claude' || claude.includesMcp !== undefined) process.exit(1);
  if (agy.agents.join() !== 'antigravity' || agy.includesMcp !== false) process.exit(1);
  if (d.mcp.atlassian.url !== 'https://mcp.atlassian.com/v2/mcp') process.exit(1);
"
check "duplo-ai reads the declaration" bash -c "set -o pipefail; duplo-ai list | grep -qi atlassian || duplo-ai sync | grep -q 'no agents available'"

_DONE=1; reportResults
