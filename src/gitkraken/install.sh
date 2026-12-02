#!/usr/bin/env bash
set -e

echo "Installing GitKraken CLI..."

# Ensure curl and unzip are available
if ! command -v curl &> /dev/null; then
  apt-get update && apt-get install -y curl
fi

if ! command -v unzip &> /dev/null; then
  apt-get update && apt-get install -y unzip
fi

# Print the latest release tag (e.g. v2.106.0) of a GitHub repo.
# Reads the /releases/latest redirect, which avoids the rate-limited API.
# Fails unless the result looks like a version tag.
function resolve_latest_tag() # $1=owner/repo
{
  local repo="$1"
  local url
  local tag
  url="$(curl -fsSLI --retry 3 --max-time 30 -o /dev/null -w '%{url_effective}' "https://github.com/${repo}/releases/latest")" || return 1
  tag="${url##*/}"
  [[ "${tag}" =~ ^v?[0-9]+\.[0-9]+ ]] || return 1
  printf '%s\n' "${tag}"
}

# GitKraken CLI version: "latest" or a specific version, with or without a leading v
GK_VERSION="${VERSION:-latest}"
if [ "${GK_VERSION}" = "latest" ]; then
  GK_TAG="$(resolve_latest_tag gitkraken/gk-cli)" || GK_TAG=""
  if [ -z "${GK_TAG}" ]; then
    echo "ERROR: could not resolve the latest GitKraken CLI release"
    exit 1
  fi
  GK_VERSION="${GK_TAG}"
fi
GK_VERSION="${GK_VERSION#v}"

# Detect OS and architecture
OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"

# Map architecture to GitKraken naming
case "${ARCH}" in
  x86_64)
    GK_ARCH="amd64"
    ;;
  aarch64|arm64)
    GK_ARCH="arm64"
    ;;
  i386|i686)
    GK_ARCH="386"
    ;;
  *)
    echo "Unsupported architecture: ${ARCH}"
    exit 1
    ;;
esac

# Map OS to GitKraken naming and set file extension
case "${OS}" in
  linux)
    GK_OS="linux"
    GK_FILE="gk_${GK_VERSION}_${GK_OS}_${GK_ARCH}.zip"
    ;;
  darwin)
    GK_OS="darwin"
    GK_FILE="gk_${GK_VERSION}_${GK_OS}_${GK_ARCH}.zip"
    ;;
  *)
    echo "Unsupported OS: ${OS}"
    exit 1
    ;;
esac

# Download URL
DOWNLOAD_URL="https://github.com/gitkraken/gk-cli/releases/download/v${GK_VERSION}/${GK_FILE}"

echo "Downloading GitKraken CLI v${GK_VERSION} for ${GK_OS}/${GK_ARCH}..."
echo "URL: ${DOWNLOAD_URL}"

# Create temporary directory
TMP_DIR="$(mktemp -d)"
cd "${TMP_DIR}"

# Download and extract
curl -fsSL "${DOWNLOAD_URL}" -o "${GK_FILE}"
unzip -q "${GK_FILE}"

# Install to /usr/local/bin
install -m 755 gk /usr/local/bin/gk

# Cleanup
cd /
rm -rf "${TMP_DIR}"

# Verify installation
if command -v gk &> /dev/null; then
  echo "GitKraken CLI installed successfully!"
  gk --version
else
  echo "ERROR: GitKraken CLI installation failed"
  exit 1
fi

# Write the agent-neutral AI declaration read by `duplo-ai sync`.
function write_declaration()
{
  local dir="/usr/local/share/duplocloud/ai.d"
  mkdir -p "${dir}"
  chmod 755 "${dir}"
  cat <<'JSON' > "${dir}/gitkraken.json"
{
  "feature": "gitkraken",
  "plugins": [
    { "agents": ["claude"], "plugin": "gitkraken", "marketplace": "anthropics/claude-plugins-official" }
  ],
  "mcp": {
    "gitkraken": { "type": "stdio", "command": "gk", "args": ["mcp"] }
  }
}
JSON
  chmod 644 "${dir}/gitkraken.json"
}

if [ "${AI:-true}" = "true" ]; then
  write_declaration
fi

echo "GitKraken feature installed successfully!"
