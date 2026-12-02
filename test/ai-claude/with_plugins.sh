#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test ended before reportResults" >&2; exit 1; }' EXIT

OPTIONS="/usr/local/share/duplocloud/ai-agents/claude.json"

check "plugins option written" grep -q '"atlassian@anthropics/claude-plugins-official"' "${OPTIONS}"
check "marketplaces option written" grep -q '"anthropics/claude-plugins-official"' "${OPTIONS}"
check "duplo-ai sync claude succeeds" duplo-ai sync claude
check "atlassian plugin installed" bash -c 'set -o pipefail; claude plugin list | grep -q atlassian'

_DONE=1; reportResults
