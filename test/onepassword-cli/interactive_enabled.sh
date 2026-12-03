#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

check "op is installed" command -v op
check "op version" op --version
check "jq is installed" command -v jq

check "on-create script exists" test -f /usr/local/share/onepassword-on-create.sh
check "interactive is true" grep -q '^INTERACTIVE="true"$' /usr/local/etc/onepassword-feature.conf

# With interactive on but no terminal, on-create must skip session sign-in, never hang, and exit 0.
ON_CREATE=/usr/local/share/onepassword-on-create.sh
resolved="$(PATH="$PWD/fakes/bin:$PATH" command -v op)"; echo "op resolves to: $resolved"
check "fake op is first on PATH" test "$resolved" = "$PWD/fakes/bin/op"
home="$(mktemp -d)"
export FAKE_LOG="$home/calls.jsonl"
OUT="$(env -u SSH_AUTH_SOCK -u OP_SERVICE_ACCOUNT_TOKEN -u OP_CONNECT_HOST -u OP_CONNECT_TOKEN \
  HOME="$home" _REMOTE_USER_HOME="$home" FAKE_LOG="$FAKE_LOG" PATH="$PWD/fakes/bin:$PATH" \
  timeout 20 bash "$ON_CREATE" 2>&1)" && RC=0 || RC=$?
echo "$OUT"; echo "rc=$RC"
check "interactive without a tty: rc 0" test "$RC" -eq 0
check "reports the non-interactive terminal" grep -qF "Non-interactive terminal detected" <<<"$OUT"
check "op was never called" test ! -s "$FAKE_LOG"

_DONE=1; reportResults
