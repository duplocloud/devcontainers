#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Test that configuration file was created
check "config-file-exists" test -f /usr/local/etc/kubernetes-feature.conf

# Test that kubectl is available
check "kubectl-installed" kubectl version --client

# Test feature configuration values
source /usr/local/etc/kubernetes-feature.conf

check "jit-is-enabled" test "${JIT}" = "true"
check "jit-admin-is-enabled" test "${JIT_ADMIN}" = "true"

_DONE=1; reportResults
