#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

check "kubectl installed" kubectl version --client

v="$(kubectl version --client -o json | sed -n 's/.*"gitVersion": *"v\([0-9.]*\)".*/\1/p')"
echo "kubectl version: $v"
check "kubectl at least 1.33.0" test "$(printf '%s\n' 1.33.0 "$v" | sort -V | head -1)" = 1.33.0

home="$(mktemp -d)"
env HOME="$home" _REMOTE_USER_HOME="$home" bash /usr/local/share/kubernetes-on-create.sh && rc=0 || rc=$?
echo "on-create rc=$rc"
check "on-create exits 0 with the real PATH" test "$rc" -eq 0

_DONE=1; reportResults
