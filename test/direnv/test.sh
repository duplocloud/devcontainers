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

# Idempotency: a second run must not duplicate the hook.
check "direnv on-create re-run exits 0" bash /usr/local/share/direnv-on-create.sh
check "bash hook appears exactly once after re-run" bash -c '
  n="$(grep -c "direnv hook bash" "${_REMOTE_USER_HOME:-$HOME}/.bashrc")"
  echo "count: ${n}"
  [ "${n}" = 1 ]
'
if command -v zsh >/dev/null 2>&1; then
  check "zsh hook appears exactly once after re-run" bash -c '
    n="$(grep -c "direnv hook zsh" "${_REMOTE_USER_HOME:-$HOME}/.zshrc")"
    echo "count: ${n}"
    [ "${n}" = 1 ]
  '
fi

_DONE=1; reportResults
