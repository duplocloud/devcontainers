#!/usr/bin/env bash
set -e

echo "Installing Atlassian CLI (acli)..."

ACLI_VERSION="${VERSION:-latest}"
ACLI_AI="${AI:-true}"
AI_DIR="/usr/local/share/duplocloud/ai.d"
KEYRING="/etc/apt/keyrings/acli-archive-keyring.gpg"

# Install any missing packages needed to set up the apt repository.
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
  fi
}

# Add Atlassian's signed apt repository.
function add_repo()
{
  mkdir -p -m 755 /etc/apt/keyrings
  curl -fsSL --retry 3 https://acli.atlassian.com/gpg/public-key.asc | gpg --dearmor --yes -o "${KEYRING}"
  chmod go+r "${KEYRING}"
  echo "deb [arch=$(dpkg --print-architecture) signed-by=${KEYRING}] https://acli.atlassian.com/linux/deb stable main" > /etc/apt/sources.list.d/acli.list
}

# Write the agent-neutral AI declaration read by `duplo-ai sync`.
function write_declaration()
{
  mkdir -p "${AI_DIR}"
  chmod 755 "${AI_DIR}"
  cat <<JSON > "${AI_DIR}/atlassian.json"
{
  "feature": "atlassian",
  "plugins": [
    { "agents": ["claude"], "plugin": "atlassian", "marketplace": "anthropics/claude-plugins-official" },
    { "agents": ["antigravity"], "source": "https://github.com/atlassian/atlassian-mcp-server", "includesMcp": false }
  ],
  "mcp": {
    "atlassian": { "type": "http", "url": "https://mcp.atlassian.com/v2/mcp" }
  }
}
JSON
  chmod 644 "${AI_DIR}/atlassian.json"
}

ensure_packages ca-certificates curl gnupg
add_repo
apt-get update

# Package versions look like 1.3.41~stable. Match "<version>~*" so 1.3.4 does not also match 1.3.41.
ACLI_PACKAGE="acli"
if [ "${ACLI_VERSION}" != "latest" ]; then
  ACLI_PACKAGE="acli=${ACLI_VERSION#v}~*"
fi
apt-get install -y --no-install-recommends "${ACLI_PACKAGE}"
rm -rf /var/lib/apt/lists/*

if [ "${ACLI_AI}" = "true" ]; then
  write_declaration
fi

if ! command -v acli &> /dev/null; then
  echo "ERROR: Atlassian CLI installation failed"
  exit 1
fi
acli --version

echo "Atlassian feature installed successfully!"
