#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

DECL=/usr/local/share/duplocloud/ai.d/atlassian.json

check "acli installed" command -v acli
check "acli version" bash -c "acli --version </dev/null"
check "declaration exists" test -f "${DECL}"
check "declaration is world readable" bash -c "[ \"\$(stat -c %a ${DECL})\" = 644 ]"
check "ai.d is world readable" bash -c "[ \"\$(stat -c %a /usr/local/share/duplocloud/ai.d)\" = 755 ]"
# Node is not in the base image; with_ai.sh parses the JSON properly.
check "declaration names the MCP url" grep -q '"url": "https://mcp.atlassian.com/v2/mcp"' "${DECL}"
check "antigravity plugin does not carry the MCP server" grep -q '"source": "https://github.com/atlassian/atlassian-mcp-server", "includesMcp": false' "${DECL}"

_DONE=1; reportResults
