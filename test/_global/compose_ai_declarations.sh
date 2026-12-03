#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# The tool features declare their plugins and MCP servers in ai.d; `duplo-ai sync` applies
# them to each agent. No real agent is installed: fake claude, codex and agy stand in, and
# everything they and duplo-ai write lands under the sandbox $s.
CANARY="canary-leg8-7f3a"
s="$(mktemp -d)"
FAKE_BIN="$PWD/fakes/bin"
EXPECTED="$PWD/expected"

# Copy the installed declarations, so removing one does not touch the system.
mkdir -p "$s/root" "$s/home" "$s/claude" "$s/codex" "$s/agy"
cp -a /usr/local/share/duplocloud/. "$s/root/"
echo "declarations in the sandbox: $(find "$s/root/ai.d" -name '*.json' | sort | tr '\n' ' ')"

# Seed: a server the user added by hand (must survive), an empty codex state (no
# plugin is declared for it, so the fake never writes one), and a repo agy can clone.
echo '{"mcp":{"my-own":{"type":"stdio","command":"true"}}}' > "$s/claude/state.json"
echo '{}' > "$s/codex/state.json"
echo '{"repos":{"https://github.com/atlassian/atlassian-mcp-server":"atlassian"}}' > "$s/agy/state.json"

function run_sync() # sets OUT and RC
{
  OUT="$(env PATH="$FAKE_BIN:$PATH" HOME="$s/home" DUPLO_AI_ROOT="$s/root" \
    CLAUDE_CONFIG_DIR="$s/home/.claude" CODEX_HOME="$s/home/.codex" \
    FAKE_CLAUDE_HOME="$s/claude" FAKE_CODEX_HOME="$s/codex" FAKE_AGY_HOME="$s/agy" \
    duplo-ai sync 2>&1)" && RC=0 || RC=$?
  printf '%s\n' "$OUT"
}

# What each fake ended up with: sorted plugin ids and MCP server names.
function project() # $1=agent
{
  case "$1" in
    claude)
      jq -S '{plugins: ([.plugins[].id] | sort), mcp: (.mcp | keys | sort)}' "$s/claude/state.json" ;;
    codex)
      local mcp
      mcp="$(sed -n 's/^\[mcp_servers\.\([^].]*\)\]$/\1/p' "$s/home/.codex/config.toml" | sort -u | jq -R . | jq -s .)" || mcp='[]'
      jq -S --argjson mcp "$mcp" '{plugins: ([.plugins[]?.name] | sort), mcp: $mcp}' "$s/codex/state.json" ;;
    antigravity)
      jq -S --slurpfile cfg "$s/home/.gemini/config/mcp_config.json" \
        '{plugins: ([.plugins[].origin | sub("\\.git$"; "")] | sort), mcp: ($cfg[0].mcpServers | keys | sort)}' "$s/agy/state.json" ;;
  esac
}

function argv_lines() # $1=agent dir
{
  wc -l < "$s/$1/argv.log"
}

# The first-run checks need the fakes to be what the sync really talks to.
for pair in claude:claude codex:codex agy:antigravity; do
  bin="${pair%%:*}"
  resolved="$(env PATH="$FAKE_BIN:$PATH" bash -c "command -v $bin")"
  echo "$bin resolves to: $resolved"
  check "fake $bin is first on PATH" test "$resolved" = "$FAKE_BIN/$bin"
done
echo "MCP_GITHUB_TOKEN in the test environment: ${MCP_GITHUB_TOKEN:-<unset>}"
check "the canary is set as MCP_GITHUB_TOKEN" test "${MCP_GITHUB_TOKEN:-}" = "$CANARY"

# Print the projection, then compare it with the expected set.
function check_projection() # $1=agent $2=expected file name stem
{
  local agent="$1" stem="$2" got="$s/projection-$1-$2.json"
  project "$agent" > "$got" || echo "(projection of $agent failed)"
  echo "$agent $stem:"; cat "$got"
  check "$agent state matches expected/$stem.json" \
    bash -c 'set -o pipefail; diff <(jq -S . "$1") <(jq -S . "$2")' _ "$EXPECTED/$stem.json" "$got"
}

run_sync
check "first sync exits 0" test "$RC" -eq 0
for agent in claude codex antigravity; do
  check_projection "$agent" "$agent"
done

# The canary is the value of MCP_GITHUB_TOKEN here. It must never be written anywhere,
# while the placeholder duplo-ai passes through to Claude must be.
function scan_canary() # $1=label; grep rc 1 means no match, anything else is a finding or an error
{
  local rc=0
  LEAKS="$(grep -rlsF "$CANARY" "$s")" || rc=$?
  echo "$1: canary scan rc=$rc files: ${LEAKS:-none}"
  check "$1: the canary is on no file under the sandbox" test "$rc" -eq 1
}
scan_canary "after first sync"
echo "claude github server:"; jq -S .mcp.github "$s/claude/state.json" || echo "(no github server)"
check "claude github Authorization is the literal \${MCP_GITHUB_TOKEN} placeholder" \
  jq -e '.mcp.github.headers.Authorization == "Bearer ${MCP_GITHUB_TOKEN}"' "$s/claude/state.json"

# Removing a declaration removes what duplo-ai installed from it, and only that.
rm "$s/root/ai.d/gitlab.json"
run_sync
check "sync after removing gitlab.json exits 0" test "$RC" -eq 0
for agent in claude codex antigravity; do
  check_projection "$agent" "$agent.pruned"
done

# A third sync with nothing changed writes nothing.
function config_sums()
{
  sha256sum "$s/home/.gemini/config/mcp_config.json" "$s/home/.codex/config.toml"
}
SUMS_BEFORE="$(config_sums)"
BEFORE_CLAUDE="$(argv_lines claude)"; BEFORE_CODEX="$(argv_lines codex)"; BEFORE_AGY="$(argv_lines agy)"
run_sync
check "idempotent sync exits 0" test "$RC" -eq 0
WRITES=0
for pair in "claude:$BEFORE_CLAUDE" "codex:$BEFORE_CODEX" "agy:$BEFORE_AGY"; do
  dir="${pair%%:*}"; before="${pair##*:}"
  new="$(tail -n +"$((before + 1))" "$s/$dir/argv.log")"
  echo "$dir argv after the third sync:"; printf '%s\n' "$new"
  count=0
  while IFS= read -r line; do
    if [[ "$line" =~ \"(install|add|add-json|remove|rm|uninstall)\" ]]; then count=$((count + 1)); fi
  done <<< "$new"
  echo "$dir write calls: $count"
  WRITES=$((WRITES + count))
done
check "the third sync made no install, add or remove call" test "$WRITES" -eq 0
SUMS_AFTER="$(config_sums)"
echo "config checksums before:"; echo "$SUMS_BEFORE"; echo "after:"; echo "$SUMS_AFTER"
check "the third sync left mcp_config.json and config.toml byte-identical" test "$SUMS_BEFORE" = "$SUMS_AFTER"
scan_canary "after third sync"
for agent in claude codex antigravity; do
  check_projection "$agent" "$agent.pruned"
done

_DONE=1; reportResults
