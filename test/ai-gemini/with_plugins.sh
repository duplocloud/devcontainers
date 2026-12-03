#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

OPTIONS="/usr/local/share/duplocloud/ai-agents/antigravity.json"

check "plugins option written" node -e "
  const o = require('${OPTIONS}');
  if (JSON.stringify(o.plugins) !== JSON.stringify(['firebase@antigravity-plugins-official'])) process.exit(1);"
check "marketplaces option written" node -e "
  const o = require('${OPTIONS}');
  if (JSON.stringify(o.marketplaces) !== JSON.stringify(['antigravity-plugins-official'])) process.exit(1);"

_DONE=1; reportResults
