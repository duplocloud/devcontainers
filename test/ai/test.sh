#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

check "node >= 22" node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
check "npm installed" npm --version
check "duplo-ai version" duplo-ai --version
check "duplo-ai help" bash -c "set -o pipefail; duplo-ai --help | grep -q 'Usage: duplo-ai'"
check "ai.d exists" test -d /usr/local/share/duplocloud/ai.d
check "ai-agents exists" test -d /usr/local/share/duplocloud/ai-agents
check "ai.d is world readable" bash -c "[ \"\$(stat -c %a /usr/local/share/duplocloud/ai.d)\" = 755 ]"
check "duplo-ai sync with no agents exits 0" duplo-ai sync
check "duplo-ai sync says no agents available" bash -c "set -o pipefail; duplo-ai sync | grep -q 'no agents available'"
check "duplo-ai list exits 0" duplo-ai list
check "duplo-skills is gone" bash -c "! command -v duplo-skills"

_DONE=1; reportResults
