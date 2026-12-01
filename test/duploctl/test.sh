#!/bin/bash
set -e

source dev-container-features-test-lib

check "duploctl available" bash -c "command -v duploctl || python3 -c 'import duplocloud'"


DECL=/usr/local/share/duplocloud/ai.d/duploctl.json
# Node is not in the base image; with_ai.sh parses the JSON properly.
check "declaration exists" test -f "${DECL}"
check "declaration is world readable" bash -c "[ \"\$(stat -c %a ${DECL})\" = 644 ]"
check "ai.d is world readable" bash -c "[ \"\$(stat -c %a /usr/local/share/duplocloud/ai.d)\" = 755 ]"
check "declaration names the mcp command" grep -q '"args": \["mcp"\]' "${DECL}"

reportResults
