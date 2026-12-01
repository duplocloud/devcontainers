#!/bin/bash
set -e

# Import test library
# shellcheck disable=SC1091
source dev-container-features-test-lib

# Test that base AI feature is installed (Node.js)
check "node installed" node --version

# Test that Codex CLI is installed
check "codex installed" command -v codex

# Report results
reportResults
