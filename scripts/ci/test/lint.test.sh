#!/usr/bin/env bash
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
source "$ROOT/scripts/ci/test/lib.sh"
LINT="$ROOT/scripts/ci/lint"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

HEADER='#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '"'"'[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }'"'"' EXIT
'
SHA="3d3c42e5aac5ba805825da76410c181273ba90b1"
FAKE_IMAGE="debian:13"

# $1=path, rest=body lines after the header
function write_test() {
  local path="$1"
  shift
  mkdir -p "$(dirname "$path")"
  { printf '%s\n' "$HEADER"; printf '%s\n' "$@"; printf '\n_DONE=1; reportResults\n'; } > "$path"
}

# A tree that satisfies every rule.
function make_clean() {
  local dir="$1"
  mkdir -p "$dir/src/feat" "$dir/test/feat" "$dir/.github/workflows" "$dir/scripts/ci"
  echo '{"id":"feat","version":"1.0.0"}' > "$dir/src/feat/devcontainer-feature.json"
  write_test "$dir/test/feat/test.sh" 'check "ok" true'
  write_test "$dir/test/feat/other.sh" 'check "ok" true'
  echo "{\"other\":{\"image\":\"$FAKE_IMAGE\"}}" > "$dir/test/feat/scenarios.json"
  printf 'jobs:\n  a:\n    steps:\n    - uses: actions/checkout@%s # v7\n' "$SHA" > "$dir/.github/workflows/test.yml"
}

# $1=rule id, $2=fixture dir; runs the lint against it
function expect_violation() {
  local rule="$1" dir="$2" out rc=0
  out="$("$LINT" --root "$dir" 2>&1)" || rc=$?
  assert_eq "$rule rc" 1 "$rc"
  case "$out" in
    *"$rule: "*) ;;
    *) assert_eq "$rule reported" "a line starting $rule:" "$out" ;;
  esac
  case "$out" in
    *"lint: 1 violation(s)"*|*"lint: "[2-9]*"violation(s)"*) ;;
    *) assert_eq "$rule summary" "lint: <n> violation(s)" "$out" ;;
  esac
}

function fixture() {
  local dir="$TMP/$1"
  rm -rf "$dir"
  make_clean "$dir"
  echo "$dir"
}

# clean tree
dir="$(fixture clean)"
rc=0; out="$("$LINT" --root "$dir" 2>&1)" || rc=$?
assert_eq "clean rc" 0 "$rc"
assert_eq "clean out" "lint: ok" "$out"

# json
dir="$(fixture json)"; echo '{' > "$dir/test/feat/scenarios.json"
expect_violation json "$dir"

# the shellcheck rule: an error-level finding (unterminated if)
dir="$(fixture shellcheck)"; write_test "$dir/test/feat/test.sh" 'if true; then'
expect_violation shellcheck "$dir"

# test-header
dir="$(fixture test-header)"; sed -i '2s/.*/set -eu/' "$dir/test/feat/other.sh"
expect_violation test-header "$dir"

# test-tail
dir="$(fixture test-tail)"; sed -i '$d' "$dir/test/feat/other.sh"; sed -i '$d' "$dir/test/feat/other.sh"; echo reportResults >> "$dir/test/feat/other.sh"
expect_violation test-tail "$dir"

# swallowed-status
for pat in 'check "x" bash -c "false || true"' 'check "x" bash -c "false || exit 0"' 'check "x" bash -c "false; true"' 'check "x" bash -c "timeout 5 x || test $? -eq 124"'; do
  dir="$(fixture swallowed-status)"; write_test "$dir/test/feat/other.sh" "$pat"
  expect_violation swallowed-status "$dir"
done

# pipefail: pipe in a bash -c snippet without pipefail, also across lines
dir="$(fixture pipefail)"; write_test "$dir/test/feat/other.sh" "check \"x\" bash -c 'echo a | grep -q a'"
expect_violation pipefail "$dir"
dir="$(fixture pipefail-multi)"; write_test "$dir/test/feat/other.sh" "check \"x\" bash -c '" "  echo a |" "  grep -q a" "'"
expect_violation pipefail "$dir"
# with pipefail, or with only ||, the rule is quiet
dir="$(fixture pipefail-ok)"; write_test "$dir/test/feat/other.sh" "check \"x\" bash -c 'set -o pipefail; echo a | grep -q a'" "check \"y\" bash -lc \"true || false\""
assert_rc "pipefail ok" 0 "$LINT" --root "$dir"

# api-github
dir="$(fixture api-github)"; echo "url=https://api.""github.com/x" > "$dir/src/feat/note.txt"
expect_violation api-github "$dir"

# scenario-parity: key without script, and script without key
dir="$(fixture scenario-parity-a)"; rm "$dir/test/feat/other.sh"
expect_violation scenario-parity "$dir"
dir="$(fixture scenario-parity-b)"; write_test "$dir/test/feat/extra.sh" 'check "ok" true'
expect_violation scenario-parity "$dir"

# feature-test
dir="$(fixture feature-test)"; mkdir -p "$dir/src/second"; echo '{"id":"second"}' > "$dir/src/second/devcontainer-feature.json"
expect_violation feature-test "$dir"

# recorder-copy
dir="$(fixture recorder-copy)"; mkdir -p "$dir/test/_fakes" "$dir/test/feat/fakes"
echo 'canonical' > "$dir/test/_fakes/recorder.sh"; echo 'drifted' > "$dir/test/feat/fakes/recorder.sh"
expect_violation recorder-copy "$dir"

# agent-fake-copy
dir="$(fixture agent-fake-copy)"; mkdir -p "$dir/src/ai/scripts/duplo-ai/test" "$dir/test/_global/fakes"
echo 'a' > "$dir/src/ai/scripts/duplo-ai/test/fake-x.js"; echo 'b' > "$dir/test/_global/fakes/fake-x.js"
expect_violation agent-fake-copy "$dir"

# duplo-ai-version
dir="$(fixture duplo-ai-version)"; mkdir -p "$dir/src/ai/scripts/duplo-ai" "$dir/test/feat/expected"
echo '{"id":"ai","version":"2.0.0"}' > "$dir/src/ai/devcontainer-feature.json"
echo '{"version":"1.0.0"}' > "$dir/src/ai/scripts/duplo-ai/package.json"
echo '2.0.0' > "$dir/test/feat/expected/duplo-ai.version"
mkdir -p "$dir/test/ai"; write_test "$dir/test/ai/test.sh" 'check "ok" true'
expect_violation duplo-ai-version "$dir"

# scenario-image
dir="$(fixture scenario-image)"; echo '{"other":{"image":"ubuntu:latest"}}' > "$dir/test/feat/scenarios.json"
expect_violation scenario-image "$dir"

# action-pin
dir="$(fixture action-pin)"; sed -i "s/@$SHA/@v7/" "$dir/.github/workflows/test.yml"
expect_violation action-pin "$dir"

# continue-on-error
dir="$(fixture continue-on-error)"; printf '    continue-on-error: true\n' >> "$dir/.github/workflows/test.yml"
expect_violation continue-on-error "$dir"

# workflow-secrets: allowed in release.yml, not in test.yml / nightly.yml
dir="$(fixture workflow-secrets)"; printf '    env:\n      T: ${{ secrets.TOKEN }}\n' >> "$dir/.github/workflows/test.yml"
expect_violation workflow-secrets "$dir"
dir="$(fixture workflow-secrets-release)"
printf 'jobs:\n  r:\n    steps:\n    - uses: actions/checkout@%s # v7\n      env:\n        T: ${{ secrets.TOKEN }}\n' "$SHA" > "$dir/.github/workflows/release.yml"
assert_rc "release.yml may use secrets" 0 "$LINT" --root "$dir"

# missing shellcheck is reported clearly
dir="$(fixture no-shellcheck)"
mkdir -p "$TMP/nobin"
for tool in bash jq grep sed awk cmp find sort head tail tr cat dirname basename mktemp rm; do ln -sf "$(command -v "$tool")" "$TMP/nobin/$tool"; done
rc=0; out="$(PATH="$TMP/nobin" "$LINT" --root "$dir" 2>&1)" || rc=$?
assert_eq "no shellcheck rc" 1 "$rc"
assert_eq "no shellcheck out" "lint: shellcheck not found" "$out"

finish
