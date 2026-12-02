#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test ended before reportResults" >&2; exit 1; }' EXIT

home="$(mktemp -d)"

check "duploctl runs" bash -c 'duploctl version >/dev/null'
check "kubectl runs" kubectl version --client
check "aws runs" aws --version
check "kubernetes on-create exits 0 without credentials" \
  env HOME="$home" _REMOTE_USER_HOME="$home" bash /usr/local/share/kubernetes-on-create.sh
check "aws helpers wired once" test "$(grep -c 'Duplocloud AWS CLI Feature' "$HOME/.bashrc")" = 1

_DONE=1; reportResults
