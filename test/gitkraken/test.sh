#!/bin/bash

# This test file will be executed against an auto-generated devcontainer.json that
# includes the 'gitkraken' Feature with no options.
#
# For more information, see: https://github.com/devcontainers/cli/blob/main/docs/features/test.md

set -e

# Import test library bundled with the devcontainer CLI
source dev-container-features-test-lib

# Feature-specific tests
check "gk command is executable" test -x /usr/local/bin/gk
check "gk command in PATH" bash -lc "command -v gk"

DECL=/usr/local/share/duplocloud/ai.d/gitkraken.json
# Node is not in the base image; with_ai.sh parses the JSON properly.
check "declaration exists" test -f "${DECL}"
check "declaration is world readable" bash -c "[ \"\$(stat -c %a ${DECL})\" = 644 ]"
check "ai.d is world readable" bash -c "[ \"\$(stat -c %a /usr/local/share/duplocloud/ai.d)\" = 755 ]"
check "declaration has the plugin" grep -q '"plugin": "gitkraken"' "${DECL}"
check "declaration has the gk mcp command" grep -q '"command": "gk"' "${DECL}"

check "gk command works" bash -lc "gk --version </dev/null"

# `gk --version` is passed through to git, so read the installer version from `gk version`
check "gk newer than old pin" bash -c "v=\$(gk version </dev/null 2>&1 | grep -E 'CLI Installer' | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1); [ \"\$(printf '%s\n' 3.1.77 \"\$v\" | sort -V | head -1)\" = 3.1.77 ]"

# Verify git feature dependency is satisfied
check "git is installed" bash -lc "command -v git"
check "git version" bash -lc "git --version"

# Report results

reportResults
