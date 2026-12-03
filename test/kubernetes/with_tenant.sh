#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

ON_CREATE=/usr/local/share/kubernetes-on-create.sh

# Run the installed on-create hook with the fake duploctl first on PATH.
# Sets OUT and RC; the recorded calls land in $FAKE_LOG.
function run_hook() {
  OUT="$(env HOME="$home" _REMOTE_USER_HOME="$home" PATH="$PWD/fakes/bin:$PATH" bash "$ON_CREATE" 2>&1)" && RC=0 || RC=$?
  echo "$OUT"
  echo "rc=$RC"
}

function jit_argvs() {
  jq -c -s 'map(select(.cli=="duploctl" and .argv[0]=="jit") | .argv)' "$FAKE_LOG"
}

function fresh_home() {
  home="$(mktemp -d)"
  export FAKE_LOG="$home/calls.jsonl" FAKE_RESPONSES="$PWD/fakes/responses"
}

fresh_home
run_hook
calls="$(jit_argvs)"; echo "jit calls: $calls"
check "on-create rc 0" test "$RC" -eq 0
check "jit argv carries the tenant only" test "$calls" = '[["jit","update_kubeconfig","--tenant","test-tenant"]]'

# Without jitAdmin the plan is dropped, even when DUPLO_PLAN is set.
fresh_home
OUT="$(env DUPLO_PLAN=envp HOME="$home" _REMOTE_USER_HOME="$home" PATH="$PWD/fakes/bin:$PATH" bash "$ON_CREATE" 2>&1)" && RC=0 || RC=$?
echo "$OUT"; echo "rc=$RC"
calls="$(jit_argvs)"; echo "jit calls with DUPLO_PLAN: $calls"
check "plan env ignored rc 0" test "$RC" -eq 0
check "plan dropped without admin" test "$calls" = '[["jit","update_kubeconfig","--tenant","test-tenant"]]'

# Default PATH: this scenario installs no duploctl.
OUT="$(env HOME="$home" _REMOTE_USER_HOME="$home" bash "$ON_CREATE" 2>&1)" && RC=0 || RC=$?
echo "$OUT"; echo "rc=$RC"
check "missing duploctl is non-fatal" test "$RC" -eq 0
check "missing duploctl warns" grep -qF "Warning: duploctl not found" <<<"$OUT"

_DONE=1; reportResults
