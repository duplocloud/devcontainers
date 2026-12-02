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
check "config  file exists" test -f /usr/local/etc/onepassword-feature.conf

# Verify interactive is set to true in config
check "interactive is true" grep -q '^INTERACTIVE="true"$' /usr/local/etc/onepassword-feature.conf

# Note: We don't test actual authentication here because it would require credentials
# The on-create command will have tried to run but should have detected no auth method

_DONE=1; reportResults
