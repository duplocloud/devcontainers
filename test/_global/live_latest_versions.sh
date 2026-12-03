#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# The latest release as GitHub reports it right now, without a leading v.
function live_github_tag() # $1=owner/repo
{
  local url
  url="$(curl -fsSLI --retry 3 --max-time 30 -o /dev/null -w '%{url_effective}' "https://github.com/$1/releases/latest")"
  url="${url##*/}"
  printf '%s\n' "${url#v}"
}

# Assert a feature installed the release that is latest right now, from the redirect.
function check_latest() # $1=feature $2=live version
{
  local feature="$1"
  local live="$2"
  # shellcheck disable=SC1090
  source "/usr/local/etc/${feature}-feature.conf"
  [ -n "${live}" ] || echo "could not read the live tag for ${feature}" >&2
  echo "${feature}: live=${live} resolved=${RESOLVED_VERSION}"
  check "${feature} resolved the live latest version" test "${RESOLVED_VERSION}" = "${live}"
  check "${feature} resolved from the redirect" test "${RESOLVED_FROM}" = redirect
}

check_latest github "$(live_github_tag cli/cli)"
check_latest gitkraken "$(live_github_tag gitkraken/gk-cli)"
check_latest duploctl "$(live_github_tag duplocloud/duploctl)"

# debian:13 has no jq, so read the permalink JSON with sed like install.sh does.
GITLAB_TAG="$(curl -fsSL --retry 3 --max-time 30 'https://gitlab.com/api/v4/projects/gitlab-org%2Fcli/releases/permalink/latest' | sed -n 's/.*"tag_name":"\([^"]*\)".*/\1/p')"
check_latest gitlab "${GITLAB_TAG#v}"

_DONE=1; reportResults
