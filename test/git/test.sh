#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Feature-specific tests
check "git is installed" command -v git
check "git version" git --version

# Check git plugins are installed
check "git-bump is installed" command -v git-bump
check "git-setenv is installed" command -v git-setenv

# The on-create script must run cleanly
check "git on-create exits 0" bash /usr/local/share/git-on-create.sh

_DONE=1; reportResults
