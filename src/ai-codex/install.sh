#!/usr/bin/env bash
set -e

echo "Installing OpenAI Codex..."

FEATURE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CODEX_PLUGINS="${PLUGINS:-}"
CODEX_MARKETPLACES="${MARKETPLACES:-}"
AGENTS_DIR="/usr/local/share/duplocloud/ai-agents"

# Print a comma-separated list as a JSON array of trimmed, non-empty strings.
function json_array() # $1=comma-separated list
{
  local items=()
  local item
  local out=""
  IFS=',' read -ra items <<< "$1"
  for item in "${items[@]}"; do
    item="${item#"${item%%[![:space:]]*}"}"
    item="${item%"${item##*[![:space:]]}"}"
    [ -n "${item}" ] || continue
    item="${item//\\/\\\\}"
    item="${item//\"/\\\"}"
    out+="${out:+, }\"${item}\""
  done
  echo "[${out}]"
}

# Write the agent options read by `duplo-ai sync codex`.
function write_agent_options()
{
  install -d -m 755 "${AGENTS_DIR}"
  cat <<JSON > "${AGENTS_DIR}/codex.json"
{
  "plugins": $(json_array "${CODEX_PLUGINS}"),
  "marketplaces": $(json_array "${CODEX_MARKETPLACES}")
}
JSON
  chmod 644 "${AGENTS_DIR}/codex.json"
}

# Codex stays on npm; the ai feature (a dependency) provides Node.js 22+.
npm install -g --fetch-retries 5 --fetch-retry-mintimeout 10000 --fetch-retry-maxtimeout 60000 @openai/codex
if ! command -v codex > /dev/null 2>&1; then
  echo "ERROR: codex is not on PATH after install" >&2
  exit 1
fi

write_agent_options

# The on-create hook runs `duplo-ai sync codex` as the remote user.
install -m 755 "${FEATURE_DIR}/on-create.sh" /usr/local/share/ai-codex-on-create.sh

echo "Codex $(codex --version) installed at $(command -v codex)"
