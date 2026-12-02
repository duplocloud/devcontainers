#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

USER_HOME="${_REMOTE_USER_HOME:-$HOME}"

check "direnv is installed" command -v direnv
check "direnvrc installed" test -f "${USER_HOME}/direnv/direnvrc"

# The on-create script must write the shell-appropriate direnv hook to the rc file of every
# installed shell (bash -> .bashrc + 'direnv hook bash', zsh -> .zshrc + 'direnv hook zsh'),
# so direnv activates regardless of which shell the terminal launches.
check "direnv hook configured for bash" bash -c '
  HOME_DIR="${_REMOTE_USER_HOME:-$HOME}"
  grep -q "direnv hook bash" "$HOME_DIR/.bashrc"
'

# zsh is not in every base image; only assert when it is installed.
if command -v zsh >/dev/null 2>&1; then
  check "direnv hook configured for zsh when zsh is installed" bash -c '
    HOME_DIR="${_REMOTE_USER_HOME:-$HOME}"
    grep -q "direnv hook zsh" "$HOME_DIR/.zshrc"
  '
fi

_DONE=1; reportResults
