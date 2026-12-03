#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Smoke test only. Without 'gh auth login', `gh extension install github/gh-copilot`
# cannot complete, and install-copilot.sh exits 0 in that case. Probed: no gh
# extension, no ~/.local/share/gh/extensions and no standalone copilot binary is
# left behind. So this verifies only that the feature builds with installCopilot=true
# and gh is still usable afterwards.
check "gh still works with installCopilot" gh --version

_DONE=1; reportResults
