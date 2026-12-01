#!/usr/bin/env bash
set -e

# shellcheck disable=SC1091
source dev-container-features-test-lib

check "acli installed" bash -c "acli --version </dev/null"
check "no declaration written" test ! -e /usr/local/share/duplocloud/ai.d/atlassian.json

reportResults
