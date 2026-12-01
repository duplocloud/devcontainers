#!/usr/bin/env bash
set -e

# shellcheck disable=SC1091
source dev-container-features-test-lib

DECL=/usr/local/share/duplocloud/ai.d/gitlab.json

check "glab installed" command -v glab
check "glab version" bash -c "glab --version </dev/null"
check "declaration exists" test -f "${DECL}"
check "declaration is world readable" bash -c "[ \"\$(stat -c %a ${DECL})\" = 644 ]"
check "ai.d is world readable" bash -c "[ \"\$(stat -c %a /usr/local/share/duplocloud/ai.d)\" = 755 ]"
# Node is not in the base image; with_ai.sh parses the JSON properly.
check "declaration names the gitlab.com MCP url" grep -q '"url": "https://gitlab.com/api/v4/mcp"' "${DECL}"
check "declaration has the plugin" grep -q '"plugin": "gitlab"' "${DECL}"
check "on-create script installed" test -x /usr/local/share/gitlab-on-create.sh

reportResults
