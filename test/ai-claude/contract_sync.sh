#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Contract test against the REAL ai-claude CLI: the declarations from atlassian and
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
duplo-ai sync claude && SYNC_RC=0 || SYNC_RC=$?
echo "first sync rc=$SYNC_RC"
check "first duplo-ai sync claude exits 0" test "$SYNC_RC" -eq 0

echo "claude plugin list --json:"
PLUGINS="$(claude plugin list --json 2>&1)" && PL_RC=0 || PL_RC=$?
printf '%s\n' "$PLUGINS"
check "claude plugin list exits 0" test "$PL_RC" -eq 0
check "atlassian@claude-plugins-official is installed" \
  bash -c 'set -o pipefail; printf "%s" "$1" | jq -e "any(.. | strings; . == \"atlassian@claude-plugins-official\")"' _ "$PLUGINS"

echo "claude mcp get github:"
GH="$(claude mcp get github 2>&1)" && GH_RC=0 || GH_RC=$?
printf '%s\n' "$GH"
check "claude mcp get github exits 0" test "$GH_RC" -eq 0
check "the github server points at api.githubcopilot.com" bash -c 'set -o pipefail; printf "%s" "$1" | grep -qF api.githubcopilot.com' _ "$GH"

SECOND="$(duplo-ai sync claude 2>&1)" && SECOND_RC=0 || SECOND_RC=$?
echo "second sync rc=$SECOND_RC:"; printf '%s\n' "$SECOND"
check "second sync exits 0" test "$SECOND_RC" -eq 0
check "second sync prints up to date" bash -c 'set -o pipefail; printf "%s\n" "$1" | grep -q "up to date"' _ "$SECOND"

# grep exits 1 when nothing matches; 0 is a leak and 2 an error. Only existing
# paths are scanned, so a missing one cannot turn into rc 2.
SCAN=()
for path in "$HOME/.claude" "$HOME/.claude.json"; do
  if [ -e "$path" ]; then SCAN+=("$path"); fi
done
echo "scanning: ${SCAN[*]:-nothing}"
SCAN_RC=0
LEAKS="$(grep -rlsF "$CANARY" "${SCAN[@]}")" || SCAN_RC=$?
echo "canary scan rc=$SCAN_RC files: ${LEAKS:-none}"
check "something was scanned" test "${#SCAN[@]}" -gt 0
check "the canary is on no file under the agent's config" test "$SCAN_RC" -eq 1

_DONE=1; reportResults
