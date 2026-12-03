#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Contract test against the REAL ai-codex CLI: the declarations from atlassian and
# github are synced with the local ai feature. The CLI's read commands print
# their full output before each assertion, so a CI log shows what they returned.
CANARY="canary-leg8-7f3a"

echo "MCP_GITHUB_TOKEN in the test environment: ${MCP_GITHUB_TOKEN:-<unset>}"
check "the canary is set as MCP_GITHUB_TOKEN" test "${MCP_GITHUB_TOKEN:-}" = "$CANARY"

echo "duplo-ai: $(duplo-ai --version || echo '(duplo-ai --version failed)')"
echo "expected: $(cat expected/duplo-ai.version || echo '(no expected version)')"
check "duplo-ai is the version this checkout ships" \
  test "$(duplo-ai --version)" = "$(tr -d '[:space:]' < expected/duplo-ai.version)"

echo "first sync:"
duplo-ai sync codex && SYNC_RC=0 || SYNC_RC=$?
echo "first sync rc=$SYNC_RC"
check "first duplo-ai sync codex exits 0" test "$SYNC_RC" -eq 0

echo "codex mcp list --json:"
MCP="$(codex mcp list --json 2>&1)" && MCP_RC=0 || MCP_RC=$?
printf '%s\n' "$MCP"
check "codex mcp list exits 0" test "$MCP_RC" -eq 0
for name in atlassian github; do
  check "codex has the $name MCP server" \
    bash -c 'set -o pipefail; printf "%s" "$1" | jq -e --arg n "$2" "any(.. | objects; .name? == \$n)"' _ "$MCP" "$name"
done

SECOND="$(duplo-ai sync codex 2>&1)" && SECOND_RC=0 || SECOND_RC=$?
echo "second sync rc=$SECOND_RC:"; printf '%s\n' "$SECOND"
check "second sync exits 0" test "$SECOND_RC" -eq 0
check "second sync prints up to date" bash -c 'set -o pipefail; printf "%s\n" "$1" | grep -q "up to date"' _ "$SECOND"

# grep exits 1 when nothing matches; 0 is a leak and 2 an error. Only existing
# paths are scanned, so a missing one cannot turn into rc 2.
SCAN=()
path="$HOME/.codex"
if [ -e "$path" ]; then SCAN+=("$path"); fi
echo "scanning: ${SCAN[*]:-nothing}"
SCAN_RC=0
LEAKS="$(grep -rlsF "$CANARY" "${SCAN[@]}")" || SCAN_RC=$?
echo "canary scan rc=$SCAN_RC files: ${LEAKS:-none}"
check "something was scanned" test "${#SCAN[@]}" -gt 0
check "the canary is on no file under the agent's config" test "$SCAN_RC" -eq 1

_DONE=1; reportResults
