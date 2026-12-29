#!/usr/bin/env bash
# Tests for gh-token with a stand-in gh on PATH: no network, no real token.
#   bash src/github/scripts/test/gh-token.test.sh
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GH_TOKEN_BIN="${HERE}/../gh-token"
WORK="$(mktemp -d)"
trap 'rm -rf "${WORK}"' EXIT
PASSED=0
FAILED=0

# The stand-in gh. `gh auth token` prints FAKE_LOGIN_TOKEN (fails when unset); `gh api -i` answers by the
# GH_TOKEN it is given and the path. Every argv is logged, to prove no token is ever passed as an argument.
mkdir -p "${WORK}/bin"
cat > "${WORK}/bin/gh" <<'GH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "${FAKE_LOG}"
if [ "$1" = "auth" ] && [ "$2" = "token" ]; then
  [ -n "${GH_TOKEN:-}" ] && { echo "fake gh: GH_TOKEN leaked into gh auth token" >&2; exit 9; }
  [ -n "${FAKE_LOGIN_TOKEN:-}" ] || exit 1
  printf '%s\n' "${FAKE_LOGIN_TOKEN}"
  exit 0
fi
path="${!#}"
[ -z "${FAKE_NOISY:-}" ] || echo "hint: a notice gh prints before the response" >&2
if [ -n "${FAKE_OFFLINE:-}" ]; then
  echo "error connecting to api.github.com" >&2
  exit 1
fi
case "${GH_TOKEN}:${path}" in
  ghs_*:user)
    printf 'HTTP/2.0 403 Forbidden\r\n\r\n{"message":"Resource not accessible by integration"}\n'
    echo "gh: Resource not accessible by integration (HTTP 403)" >&2
    exit 1
    ;;
  ghs_*good*:installation/repositories*)
    printf 'HTTP/2.0 200 OK\r\n%s\r\n\r\n{"total_count":1}\n' \
      "$([ -n "${FAKE_NO_EXPIRY:-}" ] && echo 'X-Fake: no expiry header' || echo 'GitHub-Authentication-Token-Expiration: 2026-12-29 04:00:00 UTC')"
    ;;
  *_good*:user)
    printf 'HTTP/2.0 200 OK\r\nX-Oauth-Scopes: %s\r\n%s\r\n\r\n{"login":"octo","id":1}\n' \
      "${FAKE_SCOPES:-}" "${FAKE_EXPIRY:+GitHub-Authentication-Token-Expiration: ${FAKE_EXPIRY}}"
    ;;
  *_good*:repos/acme/ok) printf 'HTTP/2.0 200 OK\r\n\r\n{"full_name":"acme/ok"}\n' ;;
  *_good*:repos/acme/sso)
    printf 'HTTP/2.0 403 Forbidden\r\nX-Github-Sso: required; url=https://github.com/orgs/acme/sso?authorization_request=x\r\n\r\n{}\n'
    echo "gh: Resource protected by organization SAML enforcement (HTTP 403)" >&2
    exit 1
    ;;
  *_good*:repos/*)
    printf 'HTTP/2.0 404 Not Found\r\n\r\n{"message":"Not Found"}\n'
    echo "gh: Not Found (HTTP 404)" >&2
    exit 1
    ;;
  *)
    printf 'HTTP/2.0 401 Unauthorized\r\n\r\n{"message":"Bad credentials"}\n'
    echo "gh: Bad credentials (HTTP 401)" >&2
    exit 1
    ;;
esac
GH
chmod +x "${WORK}/bin/gh"
export FAKE_LOG="${WORK}/argv.log"

# run NAME [VAR=value ...] -- ARGS: runs gh-token in a clean environment, stdout and stderr in OUT, code in RC.
function run()
{
  local -a vars=()
  while [ $# -gt 0 ] && [ "$1" != "--" ]; do
    vars+=("$1")
    shift
  done
  shift
  OUT="$(env -i PATH="${WORK}/bin:/usr/bin:/bin" HOME="${WORK}" FAKE_LOG="${FAKE_LOG}" "${vars[@]}" \
    bash "${GH_TOKEN_BIN}" "$@" 2>&1 < /dev/null)"
  RC=$?
}

function expect() # $1=name, $2=condition (a command)
{
  local name="$1"
  shift
  if "$@"; then
    PASSED=$((PASSED + 1))
  else
    FAILED=$((FAILED + 1))
    printf 'FAIL  %s\n      rc=%s output:\n%s\n' "${name}" "${RC}" "${OUT}" | sed '3,$s/^/      /'
  fi
}

function has() { [[ "${OUT}" == *"$1"* ]]; }
function lacks() { [[ "${OUT}" != *"$1"* ]]; }
function rc_is() { [ "${RC}" = "$1" ]; }

MINE="github_pat_good_mine"
HOSTS="gho_good_host"
OTHER="ghp_good_other"
INSIDE="gho_good_inside"
BAD="ghp_bad_mine"

# Choosing the source
run -- ; expect "no token: exit 1" rc_is 1
expect "no token: says how to get one" has "gh auth login"

run MCP_GITHUB_TOKEN="${MINE}" -- ; expect "MCP_GITHUB_TOKEN without a marker is printed" has "${MINE}"
run MCP_GITHUB_TOKEN="${MINE}" -- --check
expect "no marker counts as set by you" has "MCP_GITHUB_TOKEN, set by you"

run MCP_GITHUB_TOKEN="${MINE}" MCP_GITHUB_TOKEN_SOURCE=1password -- --check
expect "another marker is still yours, and named" has "set by you (1password)"

run MCP_GITHUB_TOKEN="${HOSTS}" MCP_GITHUB_TOKEN_SOURCE=gh-login GH_TOKEN="${HOSTS}" -- --check
expect "GH_TOKEN equal to MCP_GITHUB_TOKEN takes its source" has "from the host's gh login"
expect "an equal GH_TOKEN is not called yours" lacks "GH_TOKEN, set by you"

run MCP_GITHUB_TOKEN="${HOSTS}" MCP_GITHUB_TOKEN_SOURCE=gh-login GH_TOKEN="${OTHER}" -- --check
expect "a different GH_TOKEN is yours and wins over the host's login" has "GH_TOKEN, set by you"
run MCP_GITHUB_TOKEN="${HOSTS}" MCP_GITHUB_TOKEN_SOURCE=gh-login GH_TOKEN="${OTHER}" --
expect "a different GH_TOKEN is the one printed" has "${OTHER}"

run MCP_GITHUB_TOKEN="${MINE}" GH_TOKEN="${OTHER}" -- --check
expect "your MCP_GITHUB_TOKEN wins over your GH_TOKEN" has "MCP_GITHUB_TOKEN, set by you"
expect "and the other one is named as gh's" has "GH_TOKEN holds a different token"

run FAKE_LOGIN_TOKEN="${INSIDE}" -- ; expect "gh login in the container is the last source" has "${INSIDE}"
run FAKE_LOGIN_TOKEN="${INSIDE}" -- --check
expect "and it is named" has "gh auth login in this container"
run MCP_GITHUB_TOKEN="${HOSTS}" MCP_GITHUB_TOKEN_SOURCE=gh-login FAKE_LOGIN_TOKEN="${INSIDE}" --
expect "the host's login wins over the container's" has "${HOSTS}"

# A refused token never falls through
run MCP_GITHUB_TOKEN="${BAD}" FAKE_LOGIN_TOKEN="${INSIDE}" -- --check
expect "a refused token fails the check" rc_is 1
expect "it says GitHub refused it" has "HTTP 401"
expect "it says no other source is tried" has "no other source is tried"
expect "the container's login is not used instead" lacks "in this container"
run GH_TOKEN="${BAD}" FAKE_LOGIN_TOKEN="${INSIDE}" --
expect "printing gives the refused token too, not the next source" has "${BAD}"

# The check
run MCP_GITHUB_TOKEN="${HOSTS}" MCP_GITHUB_TOKEN_SOURCE=gh-login FAKE_SCOPES="admin:org, gist, repo" -- --check
expect "check passes" rc_is 0
expect "check names the kind" has "OAuth token (gh auth login)"
expect "check names the account" has "account: octo"
expect "an OAuth token never expires" has "expires: never"
expect "broad scopes are warned about" has "prefer a fine-grained token"

run MCP_GITHUB_TOKEN="${MINE}" FAKE_EXPIRY="2027-01-31 00:00:00 UTC" -- --check
expect "a fine-grained token shows its expiry" has "expires: 2027-01-31"
expect "a fine-grained token gets no scope warning" lacks "prefer a fine-grained"

run MCP_GITHUB_TOKEN="${MINE}" -- --check acme/ok; expect "a readable repo passes" rc_is 0
expect "and says so" has "ok: acme/ok is readable"
run MCP_GITHUB_TOKEN="${MINE}" -- --check acme/missing; expect "404 fails" rc_is 1
expect "404 is explained" has "not found, or this token cannot see it"
run MCP_GITHUB_TOKEN="${MINE}" -- --check acme/sso; expect "SSO fails" rc_is 1
expect "SSO is explained with its link" has "not authorized for it (required; url=https://github.com/orgs/acme/sso"
run MCP_GITHUB_TOKEN="${MINE}" -- --check 'acme/x;rm' ; expect "a bad OWNER/REPO is a usage error" rc_is 2

# Token formats, noise and the network
APP="ghs_123_good.eyJhbGciOi-J9.sig-nature_x"
run MCP_GITHUB_TOKEN="${APP}" -- ; expect "an App installation token with dots and dashes is printed" has "${APP}"
run MCP_GITHUB_TOKEN="${APP}" -- --header
expect "and given as a header" [ "${OUT}" = "{\"Authorization\": \"Bearer ${APP}\"}" ]
run MCP_GITHUB_TOKEN="${APP}" -- --check acme/ok
expect "an installation token passes the check without /user" rc_is 0
expect "it is named as an app installation" has "account: an app installation"
expect "with its expiry" has "expires: 2026-12-29 04:00:00 UTC"
expect "and the repository test still runs" has "ok: acme/ok is readable"

run MCP_GITHUB_TOKEN="${MINE}" FAKE_NOISY=1 -- --check acme/ok
expect "a line gh prints on stderr first does not fail a good token" rc_is 0
expect "the account is still read" has "account: octo"

run MCP_GITHUB_TOKEN="${MINE}" FAKE_OFFLINE=1 -- --check
expect "no answer from the network fails the check" rc_is 1
expect "and says what gh said" has "could not reach github.com: error connecting to api.github.com"

run FAKE_LOGIN_TOKEN="${INSIDE}" -- --header
expect "--header with only a login in the container" [ "${OUT}" = "{\"Authorization\": \"Bearer ${INSIDE}\"}" ]

run MCP_GITHUB_TOKEN="${HOSTS}" MCP_GITHUB_TOKEN_SOURCE=gh-login GH_TOKEN="${OTHER}" -- --check
expect "your GH_TOKEN over the host's login: Codex's token is named" has "MCP_GITHUB_TOKEN holds a different token"

run MCP_GITHUB_TOKEN="github_pat_a b" -- ; expect "a token with a space is refused" rc_is 1
run MCP_GITHUB_TOKEN='github_pat_a\b' -- ; expect "a token with a backslash is refused" rc_is 1
run MCP_GITHUB_TOKEN='github_pat_a"b' -- --header ; expect "a token with a quote is refused for the header" rc_is 1
run MCP_GITHUB_TOKEN="ghs_9_good.no-expiry" FAKE_NO_EXPIRY=1 -- --check
expect "an installation token without an expiry header is not called never-expiring" has "not reported (an installation token lasts at most an hour)"

# Output and safety
run MCP_GITHUB_TOKEN="${MINE}" -- --header
expect "--header prints the JSON header" [ "${OUT}" = "{\"Authorization\": \"Bearer ${MINE}\"}" ]
run MCP_GITHUB_TOKEN='"github_pat_x"' -- --header
expect "a token with a quote is refused" rc_is 1
expect "and not printed" lacks "github_pat_x"

: > "${FAKE_LOG}"
for env in "MCP_GITHUB_TOKEN=${MINE}" "MCP_GITHUB_TOKEN=${HOSTS} MCP_GITHUB_TOKEN_SOURCE=gh-login" \
           "GH_TOKEN=${OTHER}" "FAKE_LOGIN_TOKEN=${INSIDE}" "MCP_GITHUB_TOKEN=${BAD}"; do
  # shellcheck disable=SC2086
  run ${env} FAKE_SCOPES=repo -- --check acme/ok
  expect "--check never prints the token (${env%%=*})" bash -c '! grep -qE "(github_pat|gh[pous])_[a-z]+_" <<< "$1"' _ "${OUT}"
done
expect "no token is ever an argument to gh" bash -c '! grep -qE "(github_pat|gh[pous])_" "$1"' _ "${FAKE_LOG}"

if command -v script > /dev/null && script -qec true /dev/null > /dev/null 2>&1; then
  OUT="$(MCP_GITHUB_TOKEN="${MINE}" script -qec "bash ${GH_TOKEN_BIN}" /dev/null 2>&1)"
  RC=$?
  expect "a terminal gets no token" lacks "${MINE}"
  OUT="$(MCP_GITHUB_TOKEN="${MINE}" script -qec "bash ${GH_TOKEN_BIN} --show" /dev/null 2>&1)"
  expect "--show prints it to a terminal" has "${MINE}"
else
  echo "skip  terminal tests: no util-linux script here"
fi

printf '%s passed, %s failed\n' "${PASSED}" "${FAILED}"
[ "${FAILED}" -eq 0 ]
