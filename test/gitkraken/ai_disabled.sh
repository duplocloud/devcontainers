#!/usr/bin/env bash
set -e

# shellcheck disable=SC1091
source dev-container-features-test-lib

check "gk installed" test -x /usr/local/bin/gk
check "no declaration written" test ! -e /usr/local/share/duplocloud/ai.d/gitkraken.json

reportResults
