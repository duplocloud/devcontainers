#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

check "node installed" node --version
check "codex runs" codex --version
check "codex npm package" npm list -g @openai/codex
check "agent options written" test -f /usr/local/share/duplocloud/ai-agents/codex.json
check "no skills artefacts" bash -c '! test -f /usr/local/etc/ai-codex-feature.conf'
check "duplo-ai installed" duplo-ai --version

_DONE=1; reportResults
