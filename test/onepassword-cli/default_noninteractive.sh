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

# Check on-create script exists
check "on-create script exists" test -f /usr/local/share/onepassword-on-create.sh

# Check post-start script exists
check "post-start script exists" test -f /usr/local/share/onepassword-post-start.sh

# Check op-session-reload is in PATH
check "op-session-reload is executable" test -x /usr/local/bin/op-session-reload

# Check config file exists
check "config file exists" test -f /usr/local/etc/onepassword-feature.conf

# Verify interactive is set to false in config
check "interactive is false" grep -q '^INTERACTIVE="false"$' /usr/local/etc/onepassword-feature.conf

# op-session-reload should exit 0 cleanly with no credentials (no account to sign in to)
check "op-session-reload exits 0 without auth" timeout 20 op-session-reload

# Behavior of on-create with the fake op first on PATH (the real op is never called).
ON_CREATE=/usr/local/share/onepassword-on-create.sh
resolved="$(PATH="$PWD/fakes/bin:$PATH" command -v op)"; echo "op resolves to: $resolved"
check "fake op is first on PATH" test "$resolved" = "$PWD/fakes/bin/op"

# Sets OUT and RC; extra env assignments are passed as arguments.
function run_hook() {
  home="$(mktemp -d)"
  FAKE_LOG="$home/calls.jsonl"
  OUT="$(env -u SSH_AUTH_SOCK -u OP_VAULT -u OP_VAULT_NAME -u OP_SERVICE_ACCOUNT_TOKEN -u OP_CONNECT_HOST -u OP_CONNECT_TOKEN "$@" \
    HOME="$home" _REMOTE_USER_HOME="$home" FAKE_LOG="$FAKE_LOG" PATH="$PWD/fakes/bin:$PATH" \
    timeout 20 bash "$ON_CREATE" 2>&1)" && RC=0 || RC=$?
  echo "$OUT"
  echo "rc=$RC"
}

run_hook OP_SERVICE_ACCOUNT_TOKEN=fake-not-a-secret
check "token without a vault: rc 0" test "$RC" -eq 0
check "token without a vault: warns about the vault" grep -qF "Warning: No vault configured!" <<<"$OUT"
check "token without a vault: finishes" grep -qF "1Password CLI configuration complete!" <<<"$OUT"

run_hook
calls="$(wc -c < "$FAKE_LOG" 2>&1 || echo missing)"; echo "fake op log bytes: $calls"
check "no credentials: rc 0" test "$RC" -eq 0
check "no credentials: says no authentication" grep -qF "No 1Password authentication available" <<<"$OUT"
check "no credentials: op was never called" test ! -s "$FAKE_LOG"

_DONE=1; reportResults
