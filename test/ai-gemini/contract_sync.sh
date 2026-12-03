#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Contract test against the REAL ai-gemini CLI: the declarations from atlassian and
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
duplo-ai sync antigravity && SYNC_RC=0 || SYNC_RC=$?
echo "first sync rc=$SYNC_RC"
check "first duplo-ai sync antigravity exits 0" test "$SYNC_RC" -eq 0

echo "agy plugin list --json:"
PLUGINS="$(agy plugin list --json 2>&1)" && PL_RC=0 || PL_RC=$?
printf '%s\n' "$PLUGINS"
check "agy plugin list exits 0" test "$PL_RC" -eq 0
check "the atlassian plugin is installed" \
  bash -c 'set -o pipefail; printf "%s" "$1" | jq -e "any(.. | objects; .name? == \"atlassian\")"' _ "$PLUGINS"

CFG="$HOME/.gemini/config/mcp_config.json"
echo "$CFG:"; cat "$CFG" || echo "(no mcp_config.json)"
check "the atlassian MCP server is written with its serverUrl" \
  jq -e '.mcpServers.atlassian.serverUrl == "https://mcp.atlassian.com/v2/mcp"' "$CFG"
check "the github server is not written (it references an env variable)" \
  jq -e '.mcpServers.github == null' "$CFG"

SECOND="$(duplo-ai sync antigravity 2>&1)" && SECOND_RC=0 || SECOND_RC=$?
echo "second sync rc=$SECOND_RC:"; printf '%s\n' "$SECOND"
check "second sync exits 0" test "$SECOND_RC" -eq 0
# Antigravity reports the skipped github server on every sync, so "up to date" is never
# printed here; the second sync must say nothing but that one line (no install, add or remove).
check "second sync changes nothing (only the github skip is reported)" \
  test "$SECOND" = "antigravity: skipped mcp github: it references an environment variable (\${...}) and antigravity cannot expand them, so it is not written"

# grep exits 1 when nothing matches; 0 is a leak and 2 an error. Only existing
# paths are scanned, so a missing one cannot turn into rc 2.
SCAN=()
path="$HOME/.gemini"
if [ -e "$path" ]; then SCAN+=("$path"); fi
echo "scanning: ${SCAN[*]:-nothing}"
SCAN_RC=0
LEAKS="$(grep -rlsF "$CANARY" "${SCAN[@]}")" || SCAN_RC=$?
echo "canary scan rc=$SCAN_RC files: ${LEAKS:-none}"
check "something was scanned" test "${#SCAN[@]}" -gt 0
check "the canary is on no file under the agent's config" test "$SCAN_RC" -eq 1

_DONE=1; reportResults
