#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

check "duploctl installed" test -x /usr/local/bin/duploctl
check "no declaration without pip" test ! -e /usr/local/share/duplocloud/ai.d/duploctl.json

_DONE=1; reportResults
