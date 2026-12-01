#!/bin/bash
set -e

# Import test library
# shellcheck disable=SC1091
source dev-container-features-test-lib

# Test that base AI feature is installed (Node.js)
check "node installed" node --version

# Test that Gemini CLI is installed
check "gemini installed" command -v gemini

# Test that npm has gemini-cli package
check "gemini npm package" npm list -g @google/gemini-cli

# Report results
reportResults
