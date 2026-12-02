#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Feature-specific tests
check "aws alias file exists" test -f "${_REMOTE_USER_HOME:-$HOME}/.aws/cli/alias"
check "alias file is readable" cat "${_REMOTE_USER_HOME:-$HOME}/.aws/cli/alias"
check "configure-aws-jit.sh script exists" test -f "/usr/local/share/aws-cli-configure-jit.sh"
check "configure-aws-jit.sh is executable" test -x "/usr/local/share/aws-cli-configure-jit.sh"

# The on-create script must source the helpers from every installed shell's rc file
# (bash -> .bashrc, zsh -> .zshrc) so they load regardless of which shell the terminal launches.
check "aws helpers sourced in bash rc" bash -c '
  HOME_DIR="${_REMOTE_USER_HOME:-$HOME}"
  grep -q "aws-cli-helpers.sh" "$HOME_DIR/.bashrc"
'
if command -v zsh >/dev/null 2>&1; then
  check "aws helpers sourced in zsh rc when zsh is installed" bash -c '
    HOME_DIR="${_REMOTE_USER_HOME:-$HOME}"
    grep -q "aws-cli-helpers.sh" "$HOME_DIR/.zshrc"
  '
fi

_DONE=1; reportResults
