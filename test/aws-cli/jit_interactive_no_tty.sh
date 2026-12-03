#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

ON_CREATE=/usr/local/share/aws-cli-on-create.sh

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
  export FAKE_LOG="$home/calls.jsonl"
}

fresh_home
unset AWS_PROFILE
run_hook
calls="$(jit_argvs)"; echo "jit calls: $calls"
check "on-create rc 0" test "$RC" -eq 0
check "no --interactive without a tty" test "$calls" = '[["jit","update_aws_config","default"]]'
check "warns that the terminal is not interactive" grep -qF "Interactive mode requested but terminal is not interactive" <<<"$OUT"
check "says it skips the flag" grep -qF "Skipping --interactive flag." <<<"$OUT"

# Positive case: under a pseudo-terminal the flag is passed through.
fresh_home
unset AWS_PROFILE
script_path="$(command -v script)"; echo "script: $script_path"
check "script(1) is available" test -n "$script_path"
cmd="env HOME=$home _REMOTE_USER_HOME=$home PATH=$PWD/fakes/bin:$PATH bash $ON_CREATE"
OUT="$(script -qec "$cmd" /dev/null 2>&1)" && RC=0 || RC=$?
echo "$OUT"; echo "rc=$RC"
calls="$(jit_argvs)"; echo "jit calls under a tty: $calls"
check "tty on-create rc 0" test "$RC" -eq 0
check "--interactive passed under a tty" test "$calls" = '[["jit","update_aws_config","default","--interactive"]]'

_DONE=1; reportResults
