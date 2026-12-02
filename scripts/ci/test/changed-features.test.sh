#!/usr/bin/env bash
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
source "$ROOT/scripts/ci/test/lib.sh"
CF="$ROOT/scripts/ci/changed-features"

FX="$(mktemp -d)"
trap 'rm -rf "$FX"' EXIT
GIT=(git -C "$FX" -c user.name=t -c user.email=t@t -c commit.gpgsign=false)
"${GIT[@]}" init -q
P=ghcr.io/duplocloud/devcontainers
for id in ai a b c d; do
  mkdir -p "$FX/src/$id" "$FX/test/$id"
  echo '{}' > "$FX/src/$id/devcontainer-feature.json"
  echo 'echo hi' > "$FX/src/$id/install.sh"
  echo 'echo hi' > "$FX/test/$id/test.sh"
done
echo "{\"dependsOn\":{\"$P/a:1\":{}}}" > "$FX/src/b/devcontainer-feature.json"
echo "{\"installsAfter\":[\"$P/b\"]}" > "$FX/src/c/devcontainer-feature.json"
echo '{}' > "$FX/test/a/scenarios.json"
echo '{}' > "$FX/test/c/scenarios.json"
"${GIT[@]}" add -A
"${GIT[@]}" commit -q -m base
BASE="$("${GIT[@]}" rev-parse HEAD)"

ALL='{"install":["a","ai","b","c","d"],"scenarios":["a","c"],"global":true,"unit":true}'
NONE='{"install":[],"scenarios":[],"global":false,"unit":false}'

function check() { # label expected [args...]
  local label="$1" expected="$2"
  shift 2
  assert_eq "$label" "$expected" "$("$CF" --root "$FX" --base "$BASE" "$@")"
  "${GIT[@]}" reset -q --hard
  "${GIT[@]}" clean -qfd
}

echo '# x' >> "$FX/src/a/install.sh"
check "src/a" '{"install":["a","b","c"],"scenarios":["a","c"],"global":true,"unit":false}'
echo x >> "$FX/src/d/README.md"; echo x >> "$FX/src/d/NOTES.md"
check "docs-only feature files" "$NONE"
echo '# x' >> "$FX/test/b/test.sh"
check "test/b" '{"install":["b","c"],"scenarios":["c"],"global":true,"unit":false}'
echo '# x' >> "$FX/src/ai/install.sh"
check "src/ai" '{"install":["ai"],"scenarios":[],"global":true,"unit":true}'
mkdir -p "$FX/scripts"; echo x > "$FX/scripts/x"
check "scripts untracked" "$ALL"
mkdir -p "$FX/docs"; echo x > "$FX/docs/x.md"
check "docs" "$NONE"
check "--all" "$ALL" --all

# bad base fails closed
rc=0; out="$("$CF" --root "$FX" --base nope 2>"$FX/err")" || rc=$?
assert_eq "bad base rc" 2 "$rc"
assert_eq "bad base stdout" "" "$out"
case "$(cat "$FX/err")" in *nope*) ;; *) assert_eq "bad base stderr" "mentions nope" "$(cat "$FX/err")" ;; esac

# relative invocation with infra change, from another directory
mkdir -p "$FX/scripts"; echo x > "$FX/scripts/x"
assert_eq "relative infra" "$ALL" "$(cd "$ROOT/scripts" && ci/changed-features --root "$FX" --base "$BASE")"
"${GIT[@]}" clean -qfd

# non-ASCII path is not quoted
mkdir -p "$FX/test/a"; echo x > "$FX/test/a/café.txt"
check "non-ascii" '{"install":["a","b","c"],"scenarios":["a","c"],"global":true,"unit":false}'
finish
