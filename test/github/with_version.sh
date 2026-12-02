#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test ended before reportResults" >&2; exit 1; }' EXIT

check "pinned gh version" bash -c "set -o pipefail; gh --version | head -1 | grep -q 'gh version 2.100.0 '"

_DONE=1; reportResults
