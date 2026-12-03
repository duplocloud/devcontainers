#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

DECL=/usr/local/share/duplocloud/ai.d/gitkraken.json

check "declaration content" node -e "
  const d = JSON.parse(require('fs').readFileSync('${DECL}', 'utf8'));
  if (d.feature !== 'gitkraken') process.exit(1);
  if (d.plugins.length !== 1) process.exit(1);
  const p = d.plugins[0];
  if (p.plugin !== 'gitkraken' || p.marketplace !== 'anthropics/claude-plugins-official') process.exit(1);
  if (p.agents.length !== 1 || p.agents[0] !== 'claude') process.exit(1);
  const m = d.mcp.gitkraken;
  if (m.type !== 'stdio' || m.command !== 'gk') process.exit(1);
  if (JSON.stringify(m.args) !== '[\"mcp\"]') process.exit(1);
"

check "duplo-ai loads the gitkraken declaration" bash -c 'set -o pipefail; duplo-ai list | grep -x "  gitkraken" >/dev/null'

_DONE=1; reportResults
