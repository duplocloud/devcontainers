#!/bin/bash

# This test file will be executed against an auto-generated devcontainer.json that
# includes the 'github' Feature with no options.
#
# For more information, see: https://github.com/devcontainers/cli/blob/main/docs/features/test.md

set -e

# Import test library bundled with the devcontainer CLI
source dev-container-features-test-lib

# Feature-specific tests
check "gh is installed" command -v gh
check "gh version" gh --version
check "gh newer than old pin" bash -c "v=\$(gh --version | head -1 | awk '{print \$3}'); [ \"\$(printf '%s\n' 2.106.0 \"\$v\" | sort -V | head -1)\" = 2.106.0 ]"

DECL=/usr/local/share/duplocloud/ai.d/github.json
# Node is not in the base image; with_ai.sh parses the JSON properly.
check "declaration exists" test -f "${DECL}"
check "declaration is world readable" bash -c "[ \"\$(stat -c %a ${DECL})\" = 644 ]"
check "ai.d is world readable" bash -c "[ \"\$(stat -c %a /usr/local/share/duplocloud/ai.d)\" = 755 ]"
check "declaration names the MCP url" grep -q '"url": "https://api.githubcopilot.com/mcp/"' "${DECL}"
check "token reference is literal" grep -qF '${MCP_GITHUB_TOKEN}' "${DECL}"
check "declaration names the header helper" grep -q '"headersHelper": "/usr/local/bin/gh-token --header"' "${DECL}"

check "gh-token is installed" test -x /usr/local/bin/gh-token
check "gh-token prints its usage" bash -c "gh-token --help | grep -q -- --check"
check "gh-token without a token exits 1" bash -c "env -u MCP_GITHUB_TOKEN -u GH_TOKEN -u GITHUB_TOKEN HOME=\$(mktemp -d) gh-token </dev/null >/dev/null 2>&1; [ \$? -eq 1 ]"
check "gh-token gives the token it was set" bash -c "[ \"\$(MCP_GITHUB_TOKEN=github_pat_test gh-token </dev/null)\" = github_pat_test ]"
check "gh-token --header is the helper's JSON" bash -c "[ \"\$(MCP_GITHUB_TOKEN=github_pat_test gh-token --header </dev/null)\" = '{\"Authorization\": \"Bearer github_pat_test\"}' ]"

# Report results
reportResults
