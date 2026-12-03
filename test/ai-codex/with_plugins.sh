#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

OPTIONS="/usr/local/share/duplocloud/ai-agents/codex.json"

check "plugins option written" grep -q '"atlassian@claude-plugins-official"' "${OPTIONS}"
check "marketplaces option written" grep -q '"anthropics/claude-plugins-official"' "${OPTIONS}"
check "duplo-ai sync codex succeeds" duplo-ai sync codex
check "atlassian plugin installed" bash -c 'set -o pipefail; codex plugin list --json | grep "atlassian@claude-plugins-official" >/dev/null'

_DONE=1; reportResults
