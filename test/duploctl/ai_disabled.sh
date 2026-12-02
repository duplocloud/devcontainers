#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

check "duploctl installed" bash -c "command -v duploctl || python3 -c 'import duplocloud'"
check "no declaration written" test ! -e /usr/local/share/duplocloud/ai.d/duploctl.json

_DONE=1; reportResults
