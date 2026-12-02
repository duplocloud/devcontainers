#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Node comes from the devcontainers node feature (nvm); the ai feature reuses it.
check "node installed" command -v node
check "nvm available" bash -c '[[ -s "$HOME/.nvm/nvm.sh" ]] || [[ -s "/usr/local/share/nvm/nvm.sh" ]]'
check "node >= 22" node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
check "node is from nvm" bash -c 'set -o pipefail; case "$(command -v node)" in */nvm/*|*/.nvm/*) true ;; *) false ;; esac'
check "duplo-ai version" duplo-ai --version
check "duplo-ai sync with no agents exits 0" duplo-ai sync
check "ai.d exists" test -d /usr/local/share/duplocloud/ai.d

_DONE=1; reportResults
