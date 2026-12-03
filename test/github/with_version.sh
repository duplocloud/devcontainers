#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# shellcheck disable=SC1091
source /usr/local/etc/github-feature.conf
echo "resolved ${RESOLVED_VERSION} from ${RESOLVED_FROM}"
check "version is a pin" test "${RESOLVED_FROM}" = pin
check "resolved version is the pin" test "${RESOLVED_VERSION}" = 2.100.0
check "pinned gh version" bash -c "set -o pipefail; gh --version | head -1 | grep -q 'gh version 2.100.0 '"

_DONE=1; reportResults
