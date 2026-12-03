#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

PINNED=1.134.0

# shellcheck disable=SC1091
source /usr/local/etc/gitlab-feature.conf
echo "resolved ${RESOLVED_VERSION} from ${RESOLVED_FROM}"
check "version is a pin" test "${RESOLVED_FROM}" = pin
check "resolved version is the pin" test "${RESOLVED_VERSION}" = "${PINNED}"
check "glab is the pinned version" bash -c 'set -o pipefail; v="$(glab --version </dev/null | head -1)"; echo "glab: ${v}"; [[ "${v}" == "glab $1 "* ]]' _ "${PINNED}"

_DONE=1; reportResults
