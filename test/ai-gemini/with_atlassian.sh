#!/usr/bin/env bash
set -e

# shellcheck disable=SC1091
source dev-container-features-test-lib

# Every CLI call gets < /dev/null so no CLI can read from the test's stdin.

check "atlassian declaration present" test -f /usr/local/share/duplocloud/ai.d/atlassian.json
check "duplo-ai sync antigravity succeeds" bash -c 'duplo-ai sync antigravity < /dev/null'
check "atlassian plugin installed" bash -c 'agy plugin list --json < /dev/null | grep -q "\"name\": \"atlassian\""'
check "atlassian MCP server written (includesMcp false)" grep -q '"serverUrl": "https://mcp.atlassian.com/v2/mcp"' "${HOME}/.gemini/config/mcp_config.json"
check "second sync changes nothing" bash -c 'duplo-ai sync antigravity < /dev/null | grep -q "up to date"'

reportResults
