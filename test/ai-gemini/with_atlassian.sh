#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Every CLI call gets < /dev/null so no CLI can read from the test's stdin.

check "atlassian declaration present" test -f /usr/local/share/duplocloud/ai.d/atlassian.json
check "duplo-ai sync antigravity succeeds" bash -c 'duplo-ai sync antigravity < /dev/null'
check "atlassian plugin installed" bash -c 'set -o pipefail; agy plugin list --json < /dev/null | grep "\"name\": \"atlassian\"" >/dev/null'
check "atlassian MCP server written (includesMcp false)" grep -q '"serverUrl": "https://mcp.atlassian.com/v2/mcp"' "${HOME}/.gemini/config/mcp_config.json"
check "second sync changes nothing" bash -c 'set -o pipefail; duplo-ai sync antigravity < /dev/null | grep -q "up to date"'

_DONE=1; reportResults
