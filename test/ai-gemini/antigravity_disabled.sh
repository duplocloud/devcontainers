#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Every CLI call gets < /dev/null so no CLI can read from the test's stdin.

check "gemini still installed" bash -c 'gemini --version < /dev/null'
check "no agy on PATH" bash -c '! command -v agy'
check "no agy link" test ! -e /usr/local/bin/agy
check "no agy in the user's home" test ! -e "${HOME}/.local/bin/agy"
check "no antigravity agent options" test ! -e /usr/local/share/duplocloud/ai-agents/antigravity.json
check "on-create skips when antigravity is off and exits 0" bash -c 'set -o pipefail; bash /usr/local/share/ai-gemini-on-create.sh < /dev/null | grep -q "Antigravity is turned off"'

_DONE=1; reportResults
