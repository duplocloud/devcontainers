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
run_hook
ls -l "$FAKE_LOG" 2>&1 || echo "no call log"
calls=0; [ ! -s "$FAKE_LOG" ] || calls="$(wc -l < "$FAKE_LOG")"
echo "recorded calls: $calls"
check "on-create rc 0" test "$RC" -eq 0
check "no duploctl calls recorded" test "$calls" -eq 0
fake_path="$(env PATH="$PWD/fakes/bin:$PATH" bash -c 'command -v duploctl')"; echo "duploctl resolves to: $fake_path"
check "fake duploctl first on PATH" test "$fake_path" = "$PWD/fakes/bin/duploctl"
count="$(grep -c 'aws-cli-helpers.sh' "$home/.bashrc")"; echo "helper lines in .bashrc: $count"
check "helpers still wired once" test "$count" = 1
check "aws still installed" aws --version

_DONE=1; reportResults
