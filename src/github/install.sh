#!/usr/bin/env bash
set -e

echo "Installing GitHub CLI..."

# Use devcontainer environment variables with fallbacks
USER_HOME="${_REMOTE_USER_HOME:-/root}"
USER_NAME="${_REMOTE_USER:-root}"
FEATURE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Reject anything that is not latest or a release version before any download.
function validate_version() # $1=version
{
  if ! [[ "$1" =~ ^v?[0-9]+(\.[0-9]+){1,3}$ ]]; then
    echo "ERROR: invalid version '$1': use latest or a release version such as 1.2.3" >&2
    exit 1
  fi
}

# GitHub CLI version: "latest" or a specific version, with or without a leading v
GH_VERSION="${VERSION:-latest}"
if [ "${GH_VERSION}" != "latest" ]; then
  validate_version "${GH_VERSION}"
  GH_FROM=pin
else
  GH_FROM=redirect
fi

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
  [[ "${tag}" =~ ^v?[0-9]+(\.[0-9]+){1,3}$ ]] || return 1
  printf '%s\n' "${tag}"
}

if [ "${GH_VERSION}" = "latest" ]; then
  GH_TAG="$(resolve_latest_tag cli/cli)" || GH_TAG=""
  if [ -z "${GH_TAG}" ]; then
    echo "ERROR: could not resolve the latest GitHub CLI release" >&2
    exit 1
  fi
  GH_VERSION="${GH_TAG}"
fi
GH_VERSION="${GH_VERSION#v}"

# Detect OS and architecture
OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"

# Map architecture to GitHub CLI naming
case "${ARCH}" in
  x86_64)
    GH_ARCH="amd64"
    ;;
  aarch64|arm64)
    GH_ARCH="arm64"
    ;;
  i386|i686)
    GH_ARCH="386"
    ;;
  *)
    echo "Unsupported architecture: ${ARCH}"
    exit 1
    ;;
esac

# Map OS to GitHub CLI naming
case "${OS}" in
  linux)
    GH_OS="linux"
    GH_FILE="gh_${GH_VERSION}_${GH_OS}_${GH_ARCH}.tar.gz"
    ;;
  darwin)
    GH_OS="macOS"
    GH_FILE="gh_${GH_VERSION}_${GH_OS}_${GH_ARCH}.zip"
    ;;
  *)
    echo "Unsupported OS: ${OS}"
    exit 1
    ;;
esac

# Download URL
DOWNLOAD_URL="https://github.com/cli/cli/releases/download/v${GH_VERSION}/${GH_FILE}"

echo "Downloading GitHub CLI v${GH_VERSION} for ${OS}/${ARCH}..."
echo "URL: ${DOWNLOAD_URL}"

# Create temporary directory
TMP_DIR="$(mktemp -d)"
cd "${TMP_DIR}"

# Download and extract
curl -fsSL "${DOWNLOAD_URL}" -o "${GH_FILE}"

if [[ "${GH_FILE}" == *.tar.gz ]]; then
  tar -xzf "${GH_FILE}"
  GH_DIR="gh_${GH_VERSION}_${GH_OS}_${GH_ARCH}"
else
  unzip -q "${GH_FILE}"
  GH_DIR="gh_${GH_VERSION}_${GH_OS}_${GH_ARCH}"
fi

# Install to /usr/local
cp -r "${GH_DIR}/bin/gh" /usr/local/bin/gh
chmod 755 /usr/local/bin/gh

# Install man pages if available
if [ -d "${GH_DIR}/share/man" ]; then
  mkdir -p /usr/local/share/man
  cp -r "${GH_DIR}/share/man/"* /usr/local/share/man/ || true
fi

# Cleanup
cd /
rm -rf "${TMP_DIR}"

# Verify installation
if command -v gh &> /dev/null; then
  echo "✓ GitHub CLI installed successfully!"
  gh --version
  # Record what was installed and how it was resolved, for tests and support.
  mkdir -p /usr/local/etc
  cat <<CONF > /usr/local/etc/github-feature.conf
RESOLVED_VERSION="${GH_VERSION}"
RESOLVED_FROM="${GH_FROM}"
CONF
  chmod 644 /usr/local/etc/github-feature.conf
else
  echo "ERROR: GitHub CLI installation failed"
  exit 1
fi

# Write the agent-neutral AI declaration read by `duplo-ai sync`.
function write_declaration()
{
  local dir="/usr/local/share/duplocloud/ai.d"
  mkdir -p "${dir}"
  chmod 755 "${dir}"
  # Quoted delimiter: ${MCP_GITHUB_TOKEN} must stay literal for the agent to expand at runtime.
  cat <<'JSON' > "${dir}/github.json"
{
  "feature": "github",
  "mcp": {
    "github": {
      "type": "http",
      "url": "https://api.githubcopilot.com/mcp/",
      "headers": { "Authorization": "Bearer ${MCP_GITHUB_TOKEN}" }
    }
  }
}
JSON
  chmod 644 "${dir}/github.json"
}

if [ "${AI:-true}" = "true" ]; then
  write_declaration
fi

# Install GitHub Copilot CLI if option is enabled
if [ "${INSTALLCOPILOT}" = "true" ]; then
  bash "${FEATURE_DIR}/install-copilot.sh"
fi

echo "GitHub CLI feature installed successfully!"
