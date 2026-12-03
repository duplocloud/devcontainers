#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Contract test against the REAL agy CLI: the declarations from atlassian and github
# are synced with the local ai feature. onCreate already ran `duplo-ai sync antigravity`, so
# the read commands below must show its result before this script syncs anything; each
# prints its full output before asserting, so a CI log shows what the CLI returned.
CANARY="canary-leg8-7f3a"

echo "MCP_GITHUB_TOKEN in the test environment: ${MCP_GITHUB_TOKEN:-<unset>}"
check "the canary is set as MCP_GITHUB_TOKEN" test "${MCP_GITHUB_TOKEN:-}" = "$CANARY"

# The local ai feature must be the one installed (a published ai:2 installed later would
# overwrite it). The installed package must match this checkout's source byte for byte.
# The CLI mounts the (copied) checkout under /workspaces.
REPO_AI="$(ls -d /workspaces/*/src/ai/scripts/duplo-ai 2>/dev/null | head -n 1)" || REPO_AI=""
REPO_AI="${REPO_AI:-(no checkout under /workspaces)}"
PKG_AI="$(npm root -g)/duplo-ai"
echo "duplo-ai on PATH: $(command -v duplo-ai || echo '(none)') -> $(readlink -f "$(command -v duplo-ai)" || echo '?')"
echo "installed package: $PKG_AI"; echo "checkout source: $REPO_AI"
echo "duplo-ai: $(duplo-ai --version || echo '(duplo-ai --version failed)')"
echo "expected: $(cat expected/duplo-ai.version || echo '(no expected version)')"
check "duplo-ai is the version this checkout ships" \
  test "$(duplo-ai --version)" = "$(tr -d '[:space:]' < expected/duplo-ai.version)"
for part in bin lib; do
  diff -r "$PKG_AI/$part" "$REPO_AI/$part" && echo "$part: identical" || echo "$part: DIFFERS"
  check "installed duplo-ai $part is this checkout's source, not a published copy" \
    diff -r "$PKG_AI/$part" "$REPO_AI/$part"
done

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

# One sync after the checks: onCreate left nothing to do.
SYNC="$(duplo-ai sync antigravity 2>&1)" && SYNC_RC=0 || SYNC_RC=$?
echo "sync rc=$SYNC_RC:"; printf '%s\n' "$SYNC"
check "sync exits 0" test "$SYNC_RC" -eq 0
# Antigravity reports the skipped github server on every sync, so "up to date" is never
# printed here; the sync must say nothing but that one line (no install, add or remove).
check "the sync changes nothing (only the github skip is reported)" \
  test "$SYNC" = "antigravity: skipped mcp github: it references an environment variable (\${...}) and antigravity cannot expand them, so it is not written"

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
