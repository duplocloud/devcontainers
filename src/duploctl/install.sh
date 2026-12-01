#!/usr/bin/env bash
set -e

VERSION="${VERSION:-latest}"
BIN_DIR="/usr/local/bin"
BINARY_FALLBACK_VERSION="${BINARY_FALLBACK_VERSION:-v0.4.5}"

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

install_with_pip() {
  local pkg="duplocloud-client"
  [[ "$VERSION" != "latest" ]] && pkg="duplocloud-client==${VERSION#v}"
  echo "Installing $pkg globally via pip"
  python3 -m pip install --break-system-packages "$pkg"
  if [ "${AI:-true}" = "true" ]; then
    echo "Installing duplocloud-mcp globally via pip"
    python3 -m pip install --break-system-packages duplocloud-mcp
  fi
}

install_binary() {
  apt-get update
  apt-get install -y --no-install-recommends ca-certificates curl tar gzip
  apt-get clean
  rm -rf /var/lib/apt/lists/*

  if [[ "$VERSION" == "latest" ]]; then
    local tag
    if tag="$(resolve_latest_tag duplocloud/duploctl)"; then
      VERSION="${tag}"
    else
      echo "Could not resolve the latest release. Falling back to ${BINARY_FALLBACK_VERSION} for binary install."
      VERSION="${BINARY_FALLBACK_VERSION}"
    fi
  fi
  
  local ver="${VERSION#v}"
  local url="https://github.com/duplocloud/duploctl/releases/download/v${ver}/duploctl-${ver}-$(get_os)-$(get_arch).tar.gz"
  
  echo "Downloading duploctl $VERSION"
  mkdir -p "$BIN_DIR"
  curl -fsSL "$url" | tar -xz -C "$BIN_DIR" --strip-components=0
  chmod +x "$BIN_DIR/duploctl"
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

echo "Installing duploctl..."
if has_pip; then
  install_with_pip
  if [ "${AI:-true}" = "true" ]; then
    write_declaration
  fi
else
  install_binary
  if [ "${AI:-true}" = "true" ]; then
    echo "NOTE: the duploctl MCP server requires the duplocloud-mcp Python package; install via pip to enable AI integration. No AI declaration written."
  fi
fi
echo "Done."
