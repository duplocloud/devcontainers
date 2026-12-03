#!/usr/bin/env bash
set -e

echo "Installing Gemini CLI and Antigravity CLI..."

FEATURE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
USER_NAME="${_REMOTE_USER:-root}"
USER_HOME="${_REMOTE_USER_HOME:-$(getent passwd "${USER_NAME}" | cut -d: -f6)}"
INSTALL_ANTIGRAVITY="${ANTIGRAVITY:-true}"
AGY_PLUGINS="${PLUGINS:-}"
AGY_MARKETPLACES="${MARKETPLACES:-}"
AGENTS_DIR="/usr/local/share/duplocloud/ai-agents"
AGY_INSTALLER_URL="https://antigravity.google/cli/install.sh"

# Install any missing packages the Antigravity installer and agy need.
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

# Gemini CLI from npm; the ai feature (a dependency) provides Node.js 22+.
function install_gemini()
{
  npm install -g --fetch-retries 5 --fetch-retry-mintimeout 10000 --fetch-retry-maxtimeout 60000 @google/gemini-cli
  if command -v gemini > /dev/null 2>&1; then
    echo "Gemini CLI $(gemini --version 2>&1 || echo "(version check failed)") installed at $(command -v gemini)"
  else
    echo "WARNING: gemini is not on PATH after install" >&2
  fi
}

# Run Google's installer as the remote user (it installs into that user's
# ~/.local/bin and updates itself there) and link the binary onto everyone's
# PATH.
function install_agy()
{
  local agy_bin="${USER_HOME}/.local/bin/agy"
  # Download to a file first: `curl | bash` exits 0 when curl fails, so a retry
  # could never trigger.
  retry 3 su "${USER_NAME}" -c "cd ~ && curl -fsSL --retry 3 --max-time 120 -o ~/.agy-install.sh ${AGY_INSTALLER_URL} && bash ~/.agy-install.sh; rc=\$?; rm -f ~/.agy-install.sh; exit \$rc"
  if [ ! -x "${agy_bin}" ]; then
    echo "ERROR: the Antigravity installer did not create ${agy_bin}" >&2
    exit 1
  fi
  ln -sf "${agy_bin}" /usr/local/bin/agy
  echo "Antigravity CLI $(su "${USER_NAME}" -c "agy --version") installed at ${agy_bin}"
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

# Write the agent options read by `duplo-ai sync antigravity`.
function write_agent_options()
{
  install -d -m 755 "${AGENTS_DIR}"
  cat <<JSON > "${AGENTS_DIR}/antigravity.json"
{
  "plugins": $(json_array "${AGY_PLUGINS}"),
  "marketplaces": $(json_array "${AGY_MARKETPLACES}")
}
JSON
  chmod 644 "${AGENTS_DIR}/antigravity.json"
}

install_gemini

if [ "${INSTALL_ANTIGRAVITY}" = "true" ]; then
  AGY_PACKAGES=(ca-certificates curl tar)
  # `agy plugin install <url>` clones the plugin with the system git; add it
  # only when no git is on PATH (base images often build their own).
  command -v git > /dev/null 2>&1 || AGY_PACKAGES+=(git)
  ensure_packages "${AGY_PACKAGES[@]}"
  install_agy
  write_agent_options
else
  echo "Skipping the Antigravity CLI (antigravity=false)"
fi

# The on-create hook runs `duplo-ai sync antigravity` as the remote user (and
# does nothing without agy).
install -m 755 "${FEATURE_DIR}/on-create.sh" /usr/local/share/ai-gemini-on-create.sh
