#!/usr/bin/env bash
set -e

# shellcheck disable=SC1091
source dev-container-features-test-lib

# gemini (and other CLIs) read stdin, which may be this script: every CLI
# call below gets < /dev/null so it cannot swallow the remaining checks.

check "gemini still installed" bash -c 'gemini --version < /dev/null'
check "no agy on PATH" bash -c '! command -v agy'
check "no agy link" test ! -e /usr/local/bin/agy
check "no agy in the user's home" test ! -e "${HOME}/.local/bin/agy"
check "no antigravity agent options" test ! -e /usr/local/share/duplocloud/ai-agents/antigravity.json
check "on-create skips without agy and exits 0" bash -c 'bash /usr/local/share/ai-gemini-on-create.sh < /dev/null | grep -q "skipping duplo-ai sync antigravity"'

reportResults
