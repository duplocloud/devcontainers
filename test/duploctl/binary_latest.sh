#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# The pinned image has no python3, so install.sh must take the release binary path.
check "python3 absent (forces binary path)" bash -c "! command -v python3"
check "duploctl is an ELF binary" bash -c "set -o pipefail; head -c4 \$(command -v duploctl) | grep -q ELF"
check "duploctl runs" bash -c "set -o pipefail; duploctl version 2>/dev/null | grep -q '\"cli\"'"

# shellcheck disable=SC1091
source /usr/local/etc/duploctl-feature.conf
echo "resolved ${RESOLVED_VERSION} from ${RESOLVED_FROM}"
check "version resolved from the latest redirect" test "${RESOLVED_FROM}" = redirect
check "resolved version is x.y.z" bash -c '[[ "$1" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]' _ "${RESOLVED_VERSION}"

_DONE=1; reportResults
