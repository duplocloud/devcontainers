#!/usr/bin/env bash
# Canonical fake CLI. Symlink it as fakes/bin/<cli>. Logs each call as JSON
# to $FAKE_LOG and replays canned output from $FAKE_RESPONSES/<cli>/<key>.{out,rc}.
exec </dev/null

function json_str() {
  local s="$1"
  s="${s//\\/\\\\}"; s="${s//\"/\\\"}"; s="${s//$'\n'/\\n}"
  s="${s//$'\r'/\\r}"; s="${s//$'\t'/\\t}"
  printf '"%s"' "$s"
}

# key for the first $1 of the remaining args
function make_key() {
  local n="$1" i part key=""
  shift
  [ "$n" -gt 0 ] || { echo "_default"; return; }
  for ((i = 1; i <= n; i++)); do
    part="${!i//[^A-Za-z0-9._=-]/-}"
    key="${key:+${key}_}${part}"
  done
  echo "$key"
}

if [ "${1:-}" = "--key" ]; then
  shift
  make_key "$#" "$@"
  exit 0
fi
[ -n "${FAKE_LOG:-}" ] || { echo "recorder: FAKE_LOG is not set" >&2; exit 97; }

CLI="$(basename "$0")"
ARGV="" ENVS=""
for arg in "$@"; do ARGV="${ARGV:+${ARGV},}$(json_str "$arg")"; done
for name in ${FAKE_ENV_KEYS:-}; do
  [ -n "${!name+x}" ] && ENVS="${ENVS:+${ENVS},}$(json_str "$name"):$(json_str "${!name}")"
done
printf '{"cli":%s,"argv":[%s],"env":{%s}}\n' "$(json_str "$CLI")" "$ARGV" "$ENVS" >> "$FAKE_LOG"

[ -n "${FAKE_RESPONSES:-}" ] || exit 0
for ((n = $#; n >= 0; n--)); do
  base="$FAKE_RESPONSES/$CLI/$(make_key "$n" "$@")"
  if [ -e "$base.out" ] || [ -e "$base.rc" ]; then
    [ ! -e "$base.out" ] || cat "$base.out"
    [ ! -e "$base.rc" ] || exit "$(cat "$base.rc")"
    exit 0
  fi
done
exit 0
