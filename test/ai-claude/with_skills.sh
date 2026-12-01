#!/bin/bash
set -e

# Import test library
# shellcheck disable=SC1091
source dev-container-features-test-lib

# Test that base AI feature is installed (Node.js)
check "node installed" node --version

# Test that Claude Code CLI is installed
check "claude installed" command -v claude

# Report results
reportResults
