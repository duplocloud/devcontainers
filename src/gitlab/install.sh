#!/usr/bin/env bash
set -e

echo "Installing GitLab CLI (glab)..."

GLAB_VERSION="${VERSION:-latest}"
GITLAB_HOST="${HOST:-gitlab.com}"
GLAB_AI="${AI:-true}"
AI_DIR="/usr/local/share/duplocloud/ai.d"
FEATURE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
source "${FEATURE_DIR}/host.sh"
LATEST_URL="https://gitlab.com/api/v4/projects/gitlab-org%2Fcli/releases/permalink/latest"

# Reject anything that is not latest or a release version before any download.
function validate_version() # $1=version
{
  if ! [[ "$1" =~ ^v?[0-9]+(\.[0-9]+){1,3}$ ]]; then
    echo "ERROR: invalid version '$1': use latest or a release version such as 1.2.3" >&2
    exit 1
  fi
}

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

# Print the latest release tag, for example v1.134.0. The permalink redirects, so follow it.
function latest_tag()
{
  local tag
  tag="$(curl -fsSL --retry 3 --max-time 30 "${LATEST_URL}" | sed -n 's/.*"tag_name":"\([^"]*\)".*/\1/p')"
  if ! [[ "${tag}" =~ ^v?[0-9]+(\.[0-9]+){1,3}$ ]]; then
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
  chmod 755 "${workdir}"
  curl -fsSL --retry 3 --max-time 120 -o "${workdir}/${file}" \
    "https://gitlab.com/gitlab-org/cli/-/releases/v${version}/downloads/${file}"
  # The .deb depends on git; an earlier feature may have emptied the apt lists.
  apt-get update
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

GLAB_FROM=pin
if [ "${GLAB_VERSION}" != "latest" ]; then
  validate_version "${GLAB_VERSION}"
fi

ensure_packages ca-certificates curl
if [ "${GLAB_VERSION}" = "latest" ]; then
  GLAB_VERSION="$(latest_tag)"
  GLAB_FROM=redirect
fi
install_glab "${GLAB_VERSION}"
rm -rf /var/lib/apt/lists/*

if [ "${GLAB_AI}" = "true" ]; then
  write_declaration
fi

# Copy on-create script to shared location and persist the host for it.
cp "${FEATURE_DIR}/on-create.sh" /usr/local/share/gitlab-on-create.sh
cp "${FEATURE_DIR}/host.sh" /usr/local/share/gitlab-host.sh
chmod 644 /usr/local/share/gitlab-host.sh
chmod 755 /usr/local/share/gitlab-on-create.sh
mkdir -p /usr/local/etc
cat <<CONF > /usr/local/etc/gitlab-feature.conf
GITLAB_HOST="${GITLAB_HOST}"
RESOLVED_VERSION="${GLAB_VERSION#v}"
RESOLVED_FROM="${GLAB_FROM}"
CONF
chmod 644 /usr/local/etc/gitlab-feature.conf

if ! command -v glab &> /dev/null; then
  echo "ERROR: GitLab CLI installation failed"
  exit 1
fi
glab --version

echo "GitLab feature installed successfully!"
