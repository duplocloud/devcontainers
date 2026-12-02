#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Feature-specific tests
check "gcloud sdk directory exists" test -d "${_REMOTE_USER_HOME:-$HOME}/google-cloud-sdk"
check "no python warning (python3 >= 3.12 on PR images)" test ! -e /usr/local/etc/gcloud-cli-python-warning
check "gcloud runs" bash -c 'set -o pipefail; "$HOME/google-cloud-sdk/bin/gcloud" --version | grep -q "Google Cloud SDK"'

# The on-create script must source the shell-appropriate gcloud include files from every installed
# shell's rc file (bash -> .bashrc + path.bash.inc, zsh -> .zshrc + path.zsh.inc).
check "gcloud path inc sourced in bash rc" bash -c '
  HOME_DIR="${_REMOTE_USER_HOME:-$HOME}"
  grep -q "google-cloud-sdk/path.bash.inc" "$HOME_DIR/.bashrc"
'
if command -v zsh >/dev/null 2>&1; then
  check "gcloud path inc sourced in zsh rc when zsh is installed" bash -c '
    HOME_DIR="${_REMOTE_USER_HOME:-$HOME}"
    grep -q "google-cloud-sdk/path.zsh.inc" "$HOME_DIR/.zshrc"
  '
fi

_DONE=1; reportResults
