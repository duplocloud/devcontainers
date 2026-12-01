#!/bin/bash
set -e

source dev-container-features-test-lib
source /usr/local/etc/github-feature.conf

# Check that skills were configured
check "skills configured" test "${SKILLS}" = "tf-module"

# Check that gh CLI is installed
check "gh cli installed" command -v gh

# Verify that Copilot is NOT enabled
check "copilot not enabled" test "${INSTALLCOPILOT}" != "true"

reportResults
