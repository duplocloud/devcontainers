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

function jit_calls() {
  jq -c -s 'map(select(.cli=="duploctl" and .argv[0]=="jit"))' "$FAKE_LOG"
}

function jit_argvs() {
  jq -c -s 'map(select(.cli=="duploctl" and .argv[0]=="jit") | .argv)' "$FAKE_LOG"
}

function fresh_home() {
  home="$(mktemp -d)"
  export FAKE_LOG="$home/calls.jsonl" FAKE_RESPONSES="$PWD/fakes/responses"
}

fresh_home
export AWS_PROFILE=ci-profile AWS_CONFIG_FILE="$home/aws-config" FAKE_ENV_KEYS=AWS_CONFIG_FILE
run_hook
calls="$(jit_argvs)"; echo "jit calls: $calls"
check "on-create rc 0" test "$RC" -eq 0
check "jit argv honors jitAdmin and AWS_PROFILE" test "$calls" = '[["jit","update_aws_config","ci-profile","--admin"]]'
cfg="$(jit_calls | jq -r '.[0].env.AWS_CONFIG_FILE')"; echo "AWS_CONFIG_FILE seen by duploctl: $cfg"
check "duploctl sees AWS_CONFIG_FILE" test "$cfg" = "$home/aws-config"

fresh_home
unset AWS_PROFILE
run_hook
calls="$(jit_argvs)"; echo "jit calls without AWS_PROFILE: $calls"
check "default profile rc 0" test "$RC" -eq 0
check "profile defaults to default" test "$calls" = '[["jit","update_aws_config","default","--admin"]]'

fresh_home
export FAKE_RESPONSES="$PWD/fakes/responses-fail"
run_hook
calls="$(jit_argvs)"; echo "jit calls with failing duploctl: $calls"
check "failing duploctl is non-fatal" test "$RC" -eq 0
check "failing duploctl prints the sign-in hint" grep -qF "Sign in later with: duploctl jit update_aws_config" <<<"$OUT"

fresh_home
nofake="$(env bash -c 'command -v duploctl' 2>&1)" && nofake_rc=0 || nofake_rc=$?
echo "duploctl on default PATH: rc=$nofake_rc ($nofake)"
check "duploctl is absent from the default PATH" test "$nofake_rc" -ne 0
OUT="$(env HOME="$home" _REMOTE_USER_HOME="$home" bash "$ON_CREATE" 2>&1)" && RC=0 || RC=$?
echo "$OUT"; echo "rc=$RC"
check "missing duploctl is non-fatal" test "$RC" -eq 0
check "missing duploctl warns" grep -qF "Warning: duploctl not found" <<<"$OUT"
check "missing duploctl prints the install hint" grep -qF "Install the duploctl feature, then run: duploctl jit update_aws_config" <<<"$OUT"

fresh_home
run_hook
run_hook
count="$(grep -c 'Duplocloud AWS CLI Feature' "$home/.bashrc")"; echo "helper blocks in .bashrc: $count"
check "on-create twice wires helpers once" test "$count" = 1

_DONE=1; reportResults
