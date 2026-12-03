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
check "jit argv from feature options" test "$calls" = '[["jit","update_kubeconfig","--admin","--plan","p1","--tenant","t1"]]'
ls -ld "$home/.kube" 2>&1 || echo "no .kube dir"
check "kube dir created" test -d "$home/.kube"

fresh_home
OUT="$(env DUPLO_PLAN=envp DUPLO_TENANT=envt HOME="$home" _REMOTE_USER_HOME="$home" PATH="$PWD/fakes/bin:$PATH" bash "$ON_CREATE" 2>&1)" && RC=0 || RC=$?
echo "$OUT"; echo "rc=$RC"
calls="$(jit_argvs)"; echo "jit calls with env: $calls"
check "env overrides rc 0" test "$RC" -eq 0
check "env overrides win over options" test "$calls" = '[["jit","update_kubeconfig","--admin","--plan","envp","--tenant","envt"]]'

fresh_home
export FAKE_RESPONSES="$PWD/fakes/responses-fail"
run_hook
check "failing duploctl is non-fatal" test "$RC" -eq 0
check "failing duploctl warns with exit code" grep -qF "Warning: duploctl failed (exit code 1)" <<<"$OUT"

_DONE=1; reportResults
