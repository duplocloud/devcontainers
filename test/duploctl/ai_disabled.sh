#!/usr/bin/env bash
set -e

# shellcheck disable=SC1091
source dev-container-features-test-lib

check "duploctl installed" bash -c "command -v duploctl || python3 -c 'import duplocloud'"
check "no declaration written" test ! -e /usr/local/share/duplocloud/ai.d/duploctl.json

reportResults
