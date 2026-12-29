#!/usr/bin/env bash
set -e

# shellcheck disable=SC1091
source dev-container-features-test-lib

check "gh installed" bash -c "gh --version </dev/null"
check "no declaration written" test ! -e /usr/local/share/duplocloud/ai.d/github.json
check "gh-token is installed without the declaration" test -x /usr/local/bin/gh-token

reportResults
