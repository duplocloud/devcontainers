#!/bin/bash
set -e

source dev-container-features-test-lib

check "duploctl available" bash -c "command -v duploctl || python3 -c 'import duplocloud'"

DECL=/usr/local/share/duplocloud/ai.d/duploctl.json

# The install path decides whether a declaration exists: the pip path installs
# duplocloud-mcp and writes it; the binary path (no python3) writes none.
if python3 -c 'import duplocloud.mcp' </dev/null > /dev/null 2>&1; then
  MODE=pip
else
  MODE=binary
fi
echo "Detected install path: ${MODE}"
check "install path detected is ${MODE}" test -n "${MODE}"

if [ "${MODE}" = pip ]; then
  # Node is not in the base image; with_ai.sh parses the JSON properly.
  check "declaration exists" test -f "${DECL}"
  check "declaration is world readable" bash -c "[ \"\$(stat -c %a ${DECL})\" = 644 ]"
  check "ai.d is world readable" bash -c "[ \"\$(stat -c %a /usr/local/share/duplocloud/ai.d)\" = 755 ]"
  check "declaration names the mcp command" grep -q '"args": \["mcp"\]' "${DECL}"
else
  check "binary path has no python3 duplocloud.mcp" bash -c "! python3 -c 'import duplocloud.mcp' </dev/null > /dev/null 2>&1"
  check "no declaration without pip" test ! -e "${DECL}"
fi

reportResults
