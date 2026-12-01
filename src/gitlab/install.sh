#!/usr/bin/env bash
set -e

echo "Installing GitLab CLI (glab)..."

GLAB_VERSION="${VERSION:-latest}"
GITLAB_HOST="${HOST:-gitlab.com}"
GLAB_AI="${AI:-true}"
AI_DIR="/usr/local/share/duplocloud/ai.d"
FEATURE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LATEST_URL="https://gitlab.com/api/v4/projects/gitlab-org%2Fcli/releases/permalink/latest"

# Install any missing packages.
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

# Strip the scheme and trailing slashes, then reject anything that is not a bare host.
function normalize_host() # $1=host
{
  local host="$1"
  host="${host#https://}"
  host="${host#http://}"
  while [ "${host%/}" != "${host}" ]; do
    host="${host%/}"
  done
  if [ -z "${host}" ] || [[ "${host}" =~ [[:space:]/] ]]; then
    echo "ERROR: invalid host '$1'. Use a bare host name such as gitlab.example.com" >&2
    exit 1
  fi
  echo "${host}"
}

# Print the latest release tag, for example v1.134.0. The permalink redirects, so follow it.
function latest_tag()
{
  local tag
  tag="$(curl -fsSL --retry 3 --max-time 30 "${LATEST_URL}" | sed -n 's/.*"tag_name":"\([^"]*\)".*/\1/p')"
  if ! [[ "${tag}" =~ ^v?[0-9]+\.[0-9]+ ]]; then
    echo "ERROR: could not resolve the latest glab release from ${LATEST_URL} (got '${tag}')" >&2
    exit 1
  fi
  echo "${tag}"
}

# Install glab from the release .deb, which covers amd64 and arm64 and registers with dpkg.
function install_glab() # $1=version
{
  local version="${1#v}"
  local arch
  arch="$(dpkg --print-architecture)"
  local file="glab_${version}_linux_${arch}.deb"
  local workdir
  workdir="$(mktemp -d)"
  curl -fsSL --retry 3 --max-time 120 -o "${workdir}/${file}" \
    "https://gitlab.com/gitlab-org/cli/-/releases/v${version}/downloads/${file}"
  apt-get install -y --no-install-recommends "${workdir}/${file}"
  rm -rf "${workdir}"
}

# Write the agent-neutral AI declaration read by `duplo-ai sync`.
function write_declaration()
{
  local plugins=""
  if [ "${GITLAB_HOST}" = "gitlab.com" ]; then
    plugins='  "plugins": [
    { "agents": ["claude"], "plugin": "gitlab", "marketplace": "anthropics/claude-plugins-official" }
  ],
'
  fi
  mkdir -p "${AI_DIR}"
  chmod 755 "${AI_DIR}"
  cat <<JSON > "${AI_DIR}/gitlab.json"
{
  "feature": "gitlab",
${plugins}  "mcp": {
    "gitlab": { "type": "http", "url": "https://${GITLAB_HOST}/api/v4/mcp" }
  }
}
JSON
  chmod 644 "${AI_DIR}/gitlab.json"
}

GITLAB_HOST="$(normalize_host "${GITLAB_HOST}")"

ensure_packages ca-certificates curl
if [ "${GLAB_VERSION}" = "latest" ]; then
  GLAB_VERSION="$(latest_tag)"
fi
install_glab "${GLAB_VERSION}"
rm -rf /var/lib/apt/lists/*

if [ "${GLAB_AI}" = "true" ]; then
  write_declaration
fi

# Copy on-create script to shared location and persist the host for it.
cp "${FEATURE_DIR}/on-create.sh" /usr/local/share/gitlab-on-create.sh
chmod 755 /usr/local/share/gitlab-on-create.sh
mkdir -p /usr/local/etc
cat <<CONF > /usr/local/etc/gitlab-feature.conf
GITLAB_HOST="${GITLAB_HOST}"
CONF
chmod 644 /usr/local/etc/gitlab-feature.conf

if ! command -v glab &> /dev/null; then
  echo "ERROR: GitLab CLI installation failed"
  exit 1
fi
glab --version

echo "GitLab feature installed successfully!"
