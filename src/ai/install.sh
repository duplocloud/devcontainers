#!/usr/bin/env bash
set -e

FEATURE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DUPLO_AI_SRC="${FEATURE_DIR}/scripts/duplo-ai"
SHARE_DIR="/usr/local/share/duplocloud"

echo "Installing AI base (Node.js and duplo-ai)..."

# Node.js >= 22, reusing an existing install when it is new enough
bash "${FEATURE_DIR}/scripts/install-nodejs.sh"

# Install duplo-ai globally from a packed tarball, so the global install is a
# real copy rather than a symlink into a temp dir that gets deleted.
function install_duplo_ai() {
  local work_dir
  local tarball
  work_dir="$(mktemp -d)"
  cp -r "${DUPLO_AI_SRC}/." "${work_dir}/"
  tarball="$(cd "${work_dir}" && npm pack --silent)"
  npm install -g "${work_dir}/${tarball}"
  rm -rf "${work_dir}"
}

install_duplo_ai

# Tool features drop declarations in ai.d and agent features drop their
# options in ai-agents. duplo-ai reads both as the remote user at create time.
install -d -m 755 "${SHARE_DIR}" "${SHARE_DIR}/ai.d" "${SHARE_DIR}/ai-agents"

if ! command -v duplo-ai > /dev/null 2>&1; then
  echo "ERROR: duplo-ai is not on PATH after install" >&2
  exit 1
fi
echo "duplo-ai $(duplo-ai --version) installed at $(command -v duplo-ai)"
echo "AI base installed."
