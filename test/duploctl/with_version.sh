#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# shellcheck disable=SC1091
source /usr/local/etc/duploctl-feature.conf
echo "resolved ${RESOLVED_VERSION} from ${RESOLVED_FROM}"
check "version is a pin" test "${RESOLVED_FROM}" = pin
check "resolved version is the pinned version" test "${RESOLVED_VERSION}" = 0.3.8
check "duploctl available" command -v duploctl
check "duploctl version" duploctl version

_DONE=1; reportResults
