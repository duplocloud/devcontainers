#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

DECL=/usr/local/share/duplocloud/ai.d/duploctl.json

check "declaration content" node -e "
  const d = JSON.parse(require('fs').readFileSync('${DECL}', 'utf8'));
  if (d.feature !== 'duploctl') process.exit(1);
  if (d.plugins) process.exit(1);
  const m = d.mcp.duploctl;
  if (m.type !== 'stdio' || m.command !== 'duploctl') process.exit(1);
  if (JSON.stringify(m.args) !== '[\"mcp\"]') process.exit(1);
"

check "duplocloud-mcp installed" bash -c "python3 -c 'import duplocloud.mcp' </dev/null"
check "duploctl mcp registered" bash -c "duploctl mcp --help </dev/null"
check "duplo-ai loads the duploctl declaration" bash -c 'set -o pipefail; duplo-ai list | grep -x "  duploctl" >/dev/null'

_DONE=1; reportResults
