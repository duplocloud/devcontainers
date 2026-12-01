#!/usr/bin/env bash
set -e

# shellcheck disable=SC1091
source dev-container-features-test-lib

# gemini (and other CLIs) read stdin, which may be this script: every CLI
# call below gets < /dev/null so it cannot swallow the remaining checks.

check "atlassian declaration present" test -f /usr/local/share/duplocloud/ai.d/atlassian.json
check "duplo-ai sync antigravity succeeds" bash -c 'duplo-ai sync antigravity < /dev/null'
check "atlassian plugin installed" bash -c 'agy plugin list --json < /dev/null | grep -q "\"name\": \"atlassian\""'
check "second sync changes nothing" bash -c 'duplo-ai sync antigravity < /dev/null | grep -q "up to date"'

reportResults
