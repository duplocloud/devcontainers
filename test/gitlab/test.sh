#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

DECL=/usr/local/share/duplocloud/ai.d/gitlab.json

check "glab installed" command -v glab
# shellcheck disable=SC1091
source /usr/local/etc/gitlab-feature.conf
echo "resolved ${RESOLVED_VERSION} from ${RESOLVED_FROM}"
check "version resolved from the latest permalink" test "${RESOLVED_FROM}" = redirect
check "glab is the resolved version" bash -c 'set -o pipefail; v="$(glab --version </dev/null | head -1)"; echo "glab: ${v} resolved: $1"; [[ "${v}" == "glab $1 "* ]]' _ "${RESOLVED_VERSION}"
check "declaration exists" test -f "${DECL}"
check "declaration is world readable" bash -c "[ \"\$(stat -c %a ${DECL})\" = 644 ]"
check "ai.d is world readable" bash -c "[ \"\$(stat -c %a /usr/local/share/duplocloud/ai.d)\" = 755 ]"
# Node is not in the base image; with_ai.sh parses the JSON properly.
check "declaration names the gitlab.com MCP url" grep -q '"url": "https://gitlab.com/api/v4/mcp"' "${DECL}"
check "declaration has the plugin" grep -q '"plugin": "gitlab"' "${DECL}"
check "on-create script installed" test -x /usr/local/share/gitlab-on-create.sh

# normalize_host exits on invalid input, so rejections run in a subshell.
check "host is normalized" bash -c "source /usr/local/share/gitlab-host.sh && [ \"\$(normalize_host 'https://GitLab.Example.com/')\" = gitlab.example.com ]"
check "host with port accepted" bash -c "source /usr/local/share/gitlab-host.sh && [ \"\$(normalize_host 'gitlab.example.com:8443')\" = gitlab.example.com:8443 ]"
for bad in 'bad host' 'a"b' 'a$(x)' 'a/b' 'a`x`' 'a\b' ''; do
  check "host rejected: ${bad}" bash -c "source /usr/local/share/gitlab-host.sh && ! ( normalize_host \"\$1\" ) 2> /dev/null" _ "${bad}"
done

_DONE=1; reportResults
