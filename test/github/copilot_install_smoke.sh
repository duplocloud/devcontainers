#!/bin/bash
set -e

source dev-container-features-test-lib

# Smoke test only. Without 'gh auth login', `gh extension install github/gh-copilot`
# cannot complete, and install-copilot.sh exits 0 in that case. Probed: no gh
# extension, no ~/.local/share/gh/extensions and no standalone copilot binary is
# left behind. So this verifies only that the feature builds with installCopilot=true
# and gh is still usable afterwards.
check "gh still works with installCopilot" gh --version

reportResults
