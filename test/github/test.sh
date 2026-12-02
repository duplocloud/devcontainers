#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Feature-specific tests
check "gh is installed" command -v gh
check "gh version" gh --version
check "gh newer than old pin" bash -c "set -o pipefail; v=\$(gh --version | head -1 | awk '{print \$3}'); [ \"\$(printf '%s\n' 2.106.0 \"\$v\" | sort -V | head -1)\" = 2.106.0 ]"

DECL=/usr/local/share/duplocloud/ai.d/github.json
# Node is not in the base image; with_ai.sh parses the JSON properly.
check "declaration exists" test -f "${DECL}"
check "declaration is world readable" bash -c "[ \"\$(stat -c %a ${DECL})\" = 644 ]"
check "ai.d is world readable" bash -c "[ \"\$(stat -c %a /usr/local/share/duplocloud/ai.d)\" = 755 ]"
check "declaration names the MCP url" grep -q '"url": "https://api.githubcopilot.com/mcp/"' "${DECL}"
check "token reference is literal" grep -qF '${MCP_GITHUB_TOKEN}' "${DECL}"

_DONE=1; reportResults
