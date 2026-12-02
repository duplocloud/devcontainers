#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

check "gk installed" test -x /usr/local/bin/gk
check "no declaration written" test ! -e /usr/local/share/duplocloud/ai.d/gitkraken.json

_DONE=1; reportResults
