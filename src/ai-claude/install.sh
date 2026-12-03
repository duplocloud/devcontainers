#!/usr/bin/env bash
set -e

echo "Installing Claude Code..."

FEATURE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
USER_NAME="${_REMOTE_USER:-root}"
USER_HOME="${_REMOTE_USER_HOME:-$(getent passwd "${USER_NAME}" | cut -d: -f6)}"
CLAUDE_PLUGINS="${PLUGINS:-}"
CLAUDE_MARKETPLACES="${MARKETPLACES:-}"
AGENTS_DIR="/usr/local/share/duplocloud/ai-agents"
INSTALLER_URL="https://claude.ai/install.sh"

# Install any missing packages the native installer needs.
function ensure_packages() # $@=packages
{
  local missing=()
  local pkg
  for pkg in "$@"; do
    dpkg -s "${pkg}" &> /dev/null || missing+=("${pkg}")
  done
  if [ "${#missing[@]}" -gt 0 ]; then
    apt-get update
    apt-get install -y --no-install-recommends "${missing[@]}"
    rm -rf /var/lib/apt/lists/*
  fi
}

# Run a command up to N times, sleeping 3s, 6s, ... between failures. Returns
# the last exit code.
function retry() # $1=attempts, rest=command
{
  local attempts="$1" attempt=1 rc=0
  shift
  while true; do
    "$@" && return 0
    rc=$?
    [ "${attempt}" -lt "${attempts}" ] || return "${rc}"
    echo "WARNING: attempt ${attempt}/${attempts} failed (exit ${rc}); retrying in $((3 * attempt))s" >&2
    sleep "$((3 * attempt))"
    attempt=$((attempt + 1))
  done
}

# Run the official native installer as the remote user (it refuses to run
# under sudo) and link the binary onto everyone's PATH.
function install_claude()
{
  local claude_bin="${USER_HOME}/.local/bin/claude"
  # Download to a file first: `curl | bash` exits 0 when curl fails, so a retry
  # could never trigger.
  retry 3 su "${USER_NAME}" -c "cd ~ && curl -fsSL --retry 3 --max-time 120 -o ~/.claude-install.sh ${INSTALLER_URL} && bash ~/.claude-install.sh; rc=\$?; rm -f ~/.claude-install.sh; exit \$rc"
  if [ ! -x "${claude_bin}" ]; then
    echo "ERROR: the installer did not create ${claude_bin}" >&2
    exit 1
  fi
  ln -sf "${claude_bin}" /usr/local/bin/claude
}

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

# Write the agent options read by `duplo-ai sync claude`.
function write_agent_options()
{
  install -d -m 755 "${AGENTS_DIR}"
  cat <<JSON > "${AGENTS_DIR}/claude.json"
{
  "plugins": $(json_array "${CLAUDE_PLUGINS}"),
  "marketplaces": $(json_array "${CLAUDE_MARKETPLACES}")
}
JSON
  chmod 644 "${AGENTS_DIR}/claude.json"
}

ensure_packages ca-certificates curl
install_claude
write_agent_options

# The on-create hook runs `duplo-ai sync claude` as the remote user.
install -m 755 "${FEATURE_DIR}/on-create.sh" /usr/local/share/ai-claude-on-create.sh

echo "Claude Code $(claude --version) installed at $(readlink -f /usr/local/bin/claude)"
