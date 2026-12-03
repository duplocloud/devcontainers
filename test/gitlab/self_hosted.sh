#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

DECL=/usr/local/share/duplocloud/ai.d/gitlab.json

check "glab installed" bash -c "glab --version </dev/null"
check "declaration content" node -e "
  const d = JSON.parse(require('fs').readFileSync('${DECL}', 'utf8'));
  if ('plugins' in d) process.exit(1);
  if (d.mcp.gitlab.type !== 'http') process.exit(1);
  if (d.mcp.gitlab.url !== 'https://gitlab.example.com/api/v4/mcp') process.exit(1);
"
host="$(glab config get host --global </dev/null 2>&1)" || echo "glab config get failed"
echo "glab host: $host"
check "up-time hook configured the host" test "$host" = gitlab.example.com

_DONE=1; reportResults
