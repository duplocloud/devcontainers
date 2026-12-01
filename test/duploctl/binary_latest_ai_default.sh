#!/usr/bin/env bash
set -e

# shellcheck disable=SC1091
source dev-container-features-test-lib

check "duploctl installed" test -x /usr/local/bin/duploctl
check "no declaration without pip" test ! -e /usr/local/share/duplocloud/ai.d/duploctl.json

reportResults
