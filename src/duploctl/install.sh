#!/usr/bin/env bash
set -e

VERSION="${VERSION:-latest}"
BIN_DIR="/usr/local/bin"
BINARY_FALLBACK_VERSION="${BINARY_FALLBACK_VERSION:-v0.4.5}"
# Set by install_with_pip once duplocloud-mcp is installed next to the client.
MCP_READY=false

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

# Reject anything that is not latest or a release version before any download.
function validate_version() # $1=version
{
  if ! [[ "$1" =~ ^v?[0-9]+(\.[0-9]+){1,3}$ ]]; then
    echo "ERROR: invalid version '$1': use latest or a release version such as 1.2.3" >&2
    exit 1
  fi
}

# Record what was installed and how it was resolved, for tests and support.
function write_resolved() # $1=version $2=redirect|fallback|pin|pip
{
  mkdir -p /usr/local/etc
  cat <<CONF > /usr/local/etc/duploctl-feature.conf
RESOLVED_VERSION="${1#v}"
RESOLVED_FROM="$2"
CONF
  chmod 644 /usr/local/etc/duploctl-feature.conf
}

# Check if pip is available
has_pip() { command -v python3 >/dev/null && python3 -m pip --version >/dev/null 2>&1; }

# Detect architecture
get_arch() {
  case "$(uname -m)" in
    x86_64|amd64) echo "amd64" ;;
    aarch64|arm64) echo "arm64" ;;
    *) echo "Unsupported architecture: $(uname -m)" >&2; exit 1 ;;
  esac
}

# Detect OS
get_os() {
  case "$(uname -s | tr '[:upper:]' '[:lower:]')" in
    linux) echo "linux" ;;
    darwin) echo "darwin" ;;
    cygwin*|mingw*|msys*) echo "windows" ;;
    *) echo "Unsupported OS: $(uname -s)" >&2; exit 1 ;;
  esac
}

# True when the installed duplocloud-client is the pinned version ($1).
function client_matches_pin() # $1=version
{
  python3 - "$1" <<'PY' 2> /dev/null
import sys
from importlib.metadata import version
try:
    from packaging.version import Version
except ImportError:
    from pip._vendor.packaging.version import Version
sys.exit(0 if Version(version("duplocloud-client")) == Version(sys.argv[1]) else 1)
PY
}

# Record the pip install: the pin, or the installed client version for latest.
function record_pip_install() # $1=pin (empty for latest)
{
  if [ -n "$1" ]; then
    write_resolved "$1" pin
    return
  fi
  local installed
  installed="$(python3 -c 'from importlib.metadata import version; print(version("duplocloud-client"))')"
  write_resolved "${installed}" pip
}

# Install duplocloud-client (pinned unless VERSION is latest). With ai on,
# install duplocloud-mcp in the same resolver call so it can never move the
# client off the pinned version; when the two cannot be installed together
# the client is installed alone and MCP_READY stays false (no declaration).
function install_with_pip()
{
  local pkg="duplocloud-client"
  local pin=""
  if [[ "${VERSION}" != "latest" ]]; then
    pin="${VERSION#v}"
    pkg="duplocloud-client==${pin}"
  fi
  local pip_install=(python3 -m pip install --break-system-packages)

  if [ "${AI:-true}" != "true" ]; then
    echo "Installing ${pkg} globally via pip"
    "${pip_install[@]}" "${pkg}"
    record_pip_install "${pin}"
    return
  fi

  echo "Installing ${pkg} and duplocloud-mcp globally via pip"
  if ! "${pip_install[@]}" "${pkg}" duplocloud-mcp; then
    echo "WARNING: duplocloud-mcp cannot be installed alongside ${pkg} (it may need a newer duplocloud-client or Python). Installing ${pkg} alone; the duploctl MCP server is unavailable and no AI declaration is written." >&2
    "${pip_install[@]}" "${pkg}"
    record_pip_install "${pin}"
    return
  fi

  if [ -n "${pin}" ] && ! client_matches_pin "${pin}"; then
    echo "WARNING: installing duplocloud-mcp changed duplocloud-client from the pinned ${pin}. Removing duplocloud-mcp and reinstalling ${pkg}; the duploctl MCP server is unavailable and no AI declaration is written." >&2
    python3 -m pip uninstall --break-system-packages -y duplocloud-mcp
    "${pip_install[@]}" "${pkg}"
    record_pip_install "${pin}"
    return
  fi
  MCP_READY=true
  record_pip_install "${pin}"
}

install_binary() {
  local from=pin
  apt-get update
  apt-get install -y --no-install-recommends ca-certificates curl tar gzip
  apt-get clean
  rm -rf /var/lib/apt/lists/*

  if [[ "$VERSION" == "latest" ]]; then
    local tag
    if tag="$(resolve_latest_tag duplocloud/duploctl)"; then
      VERSION="${tag}"
      from=redirect
    else
      echo "Could not resolve the latest release. Falling back to ${BINARY_FALLBACK_VERSION} for binary install."
      VERSION="${BINARY_FALLBACK_VERSION}"
      from=fallback
    fi
  fi
  
  local ver="${VERSION#v}"
  local url="https://github.com/duplocloud/duploctl/releases/download/v${ver}/duploctl-${ver}-$(get_os)-$(get_arch).tar.gz"
  
  echo "Downloading duploctl $VERSION"
  mkdir -p "$BIN_DIR"
  curl -fsSL "$url" | tar -xz -C "$BIN_DIR" --strip-components=0
  chmod +x "$BIN_DIR/duploctl"
  write_resolved "${ver}" "${from}"
}

# Write the agent-neutral AI declaration read by `duplo-ai sync`.
function write_declaration()
{
  local dir="/usr/local/share/duplocloud/ai.d"
  mkdir -p "${dir}"
  chmod 755 "${dir}"
  cat <<'JSON' > "${dir}/duploctl.json"
{
  "feature": "duploctl",
  "mcp": {
    "duploctl": { "type": "stdio", "command": "duploctl", "args": ["mcp"] }
  }
}
JSON
  chmod 644 "${dir}/duploctl.json"
}

if [ "${VERSION}" != "latest" ]; then
  validate_version "${VERSION}"
fi

echo "Installing duploctl..."
if has_pip; then
  install_with_pip
  if [ "${MCP_READY}" = "true" ]; then
    write_declaration
  fi
else
  install_binary
  if [ "${AI:-true}" = "true" ]; then
    echo "NOTE: the duploctl MCP server requires the duplocloud-mcp Python package; install via pip to enable AI integration. No AI declaration written."
  fi
fi
echo "Done."
