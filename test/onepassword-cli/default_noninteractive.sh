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

# Test that on-create runs without hanging (non-interactive mode); a scratch HOME keeps the real one untouched
home="$(mktemp -d)"
check "on-create exits 0 without auth" env HOME="$home" _REMOTE_USER_HOME="$home" timeout 20 bash /usr/local/share/onepassword-on-create.sh

# op-session-reload should exit 0 cleanly with no credentials (no account to sign in to)
check "op-session-reload exits 0 without auth" timeout 20 op-session-reload

_DONE=1; reportResults
