#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Contract test against the REAL claude CLI: the declarations from atlassian and github
# are synced with the local ai feature. onCreate already ran `duplo-ai sync claude`, so
# the read commands below must show its result before this script syncs anything; each
# prints its full output before asserting, so a CI log shows what the CLI returned.
CANARY="canary-leg8-7f3a"

echo "MCP_GITHUB_TOKEN in the test environment: ${MCP_GITHUB_TOKEN:-<unset>}"
check "the canary is set as MCP_GITHUB_TOKEN" test "${MCP_GITHUB_TOKEN:-}" = "$CANARY"

# The local ai feature must be the one installed (a published ai:2 installed later would
# overwrite it). scripts/test writes the fingerprint of this checkout's duplo-ai (bin/ and
# lib/) into expected/; the installed package must have the same one. Without that file
# (a run that did not go through scripts/test) the check fails.
function duplo_ai_fingerprint() # $1=dir; keep identical to scripts/test
{
  (cd "$1" && find bin lib -type f | LC_ALL=C sort | xargs sha256sum) | sha256sum | cut -d' ' -f1
}
PKG_AI="$(npm root -g)/duplo-ai"
echo "duplo-ai on PATH: $(command -v duplo-ai || echo '(none)') -> $(readlink -f "$(command -v duplo-ai)" || echo '?')"
echo "installed package: $PKG_AI"
WANT_FP="$(cat expected/duplo-ai.fingerprint 2>/dev/null)" || WANT_FP=""
GOT_FP="$(duplo_ai_fingerprint "$PKG_AI")" || GOT_FP="(fingerprint failed)"
echo "fingerprint of this checkout's duplo-ai: ${WANT_FP:-<missing: run through scripts/test>}"
echo "fingerprint of the installed duplo-ai:   $GOT_FP"
check "expected/duplo-ai.fingerprint exists (written by scripts/test)" test -n "$WANT_FP"
check "installed duplo-ai is this checkout's source, not a published copy" test "$GOT_FP" = "$WANT_FP"
echo "duplo-ai: $(duplo-ai --version || echo '(duplo-ai --version failed)')"
echo "expected: $(cat expected/duplo-ai.version || echo '(no expected version)')"
check "duplo-ai is the version this checkout ships" \
  test "$(duplo-ai --version)" = "$(tr -d '[:space:]' < expected/duplo-ai.version)"

echo "claude plugin list --json:"
PLUGINS="$(claude plugin list --json 2>&1)" && PL_RC=0 || PL_RC=$?
printf '%s\n' "$PLUGINS"
check "claude plugin list exits 0" test "$PL_RC" -eq 0
check "atlassian@claude-plugins-official is installed and enabled" \
  bash -c 'set -o pipefail; printf "%s" "$1" | jq -e "any(.[]; .id == \"atlassian@claude-plugins-official\" and .enabled == true)"' _ "$PLUGINS"

echo "claude mcp get github:"
GH="$(claude mcp get github 2>&1)" && GH_RC=0 || GH_RC=$?
printf '%s\n' "$GH"
check "claude mcp get github exits 0" test "$GH_RC" -eq 0
check "the github server URL is the GitHub MCP endpoint" \
  bash -c 'set -o pipefail; printf "%s" "$1" | grep -qF "URL: https://api.githubcopilot.com/mcp/"' _ "$GH"

# Positive control for the canary scan: the config holds the placeholder, not a value.
echo "github entry in $HOME/.claude.json:"
jq '.mcpServers.github' "$HOME/.claude.json" || echo "(no github entry)"
check "the config stores the literal \${MCP_GITHUB_TOKEN} placeholder" \
  jq -e '.mcpServers.github.headers.Authorization == "Bearer ${MCP_GITHUB_TOKEN}"' "$HOME/.claude.json"

# One sync after the checks: onCreate left nothing to do.
SYNC="$(duplo-ai sync claude 2>&1)" && SYNC_RC=0 || SYNC_RC=$?
echo "sync rc=$SYNC_RC:"; printf '%s\n' "$SYNC"
check "sync exits 0" test "$SYNC_RC" -eq 0
check "the sync has nothing left to do" test "$SYNC" = "claude: up to date"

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
