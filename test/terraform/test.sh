#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Feature-specific tests
check "tf.sh helper exists" test -f /usr/local/share/duplocloud/tf.sh
check "tf.sh is readable" test -r /usr/local/share/duplocloud/tf.sh
check "tf command is executable" test -x /usr/local/bin/tf
check "tf command in PATH" bash -lc "command -v tf"
check "tf command works" bash -lc "tf --version"

_DONE=1; reportResults
