#!/usr/bin/env bash
set -e

# shellcheck disable=SC1091
source dev-container-features-test-lib

check "glab installed" bash -c "glab --version </dev/null"
check "no declaration written" test ! -e /usr/local/share/duplocloud/ai.d/gitlab.json

reportResults
