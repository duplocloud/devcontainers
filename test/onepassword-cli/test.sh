#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# NOTE: Since this test runs with default options (interactive: false),  
# the onCreateCommand will not attempt interactive authentication.

# Feature-specific tests - just verify installation, not authentication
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

# Verify default config values
check "interactive defaults to false" grep -q '^INTERACTIVE="false"$' /usr/local/etc/onepassword-feature.conf

# The on-create script wires the ephemeral session file into every installed shell's rc file
# (bash -> .bashrc, zsh -> .zshrc) so op sessions load in new shells whichever shell launches.
check "session-env sourcing wired into bash rc" bash -c '
  HOME_DIR="${_REMOTE_USER_HOME:-$HOME}"
  grep -qF "/tmp/op-session.env" "$HOME_DIR/.bashrc"
'
if command -v zsh >/dev/null 2>&1; then
  check "session-env sourcing wired into zsh rc when zsh is installed" bash -c '
    HOME_DIR="${_REMOTE_USER_HOME:-$HOME}"
    grep -qF "/tmp/op-session.env" "$HOME_DIR/.zshrc"
  '
fi

_DONE=1; reportResults
