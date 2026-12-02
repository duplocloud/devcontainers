#!/usr/bin/env bash
# Tests for scripts/ci/nightly-issue, driven by a recorder-backed fake gh.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
source "$ROOT/scripts/ci/test/lib.sh"
SCRIPT="$ROOT/scripts/ci/nightly-issue"
URL="https://github.com/o/r/actions/runs/1"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin" "$TMP/responses/gh"
ln -s "$ROOT/test/_fakes/recorder.sh" "$TMP/bin/gh"
export PATH="$TMP/bin:$PATH"
export FAKE_LOG="$TMP/log"
export FAKE_RESPONSES="$TMP/responses"
LIST_KEY="$("$TMP/bin/gh" --key issue list --label ci-nightly --state open --json number --jq '.[].number')"

# $1=open issue number (empty for none), $2=state, sets RC and resets the log
function nightly() {
  printf '%s' "$1" > "$TMP/responses/gh/$LIST_KEY.out"
  : > "$FAKE_LOG"
  RC=0
  "$SCRIPT" "$2" "$URL" >/dev/null 2>&1 || RC=$?
}

# argv of every gh call as space-joined lines
function calls() { jq -r 'select(.cli=="gh") | .argv | join(" ")' "$FAKE_LOG"; }
function has() { calls | grep -qF -- "$1"; }
function lacks() { ! has "$1"; }

nightly "" failure
assert_eq "fail/none rc" 0 "$RC"
assert_rc "fail/none label" 0 has "label create ci-nightly --color B60205 --description Nightly CI is failing --force"
assert_rc "fail/none create" 0 has "issue create --title Nightly CI failing --label ci-nightly --body Nightly run failed: $URL"
assert_rc "fail/none no comment" 0 lacks "issue comment"

nightly 12 failure
assert_eq "fail/open rc" 0 "$RC"
assert_rc "fail/open label" 0 has "label create ci-nightly"
assert_rc "fail/open comment" 0 has "issue comment 12 --body Still failing: $URL"
assert_rc "fail/open no create" 0 lacks "issue create"

nightly 12 success
assert_eq "ok/open rc" 0 "$RC"
assert_rc "ok/open close" 0 has "issue close 12 --comment Passing again: $URL"
assert_rc "ok/open no label" 0 lacks "label create"

nightly "" success
assert_eq "ok/none rc" 0 "$RC"
assert_eq "ok/none calls" 1 "$(calls | wc -l | tr -d ' ')"
assert_rc "ok/none list" 0 has "issue list --label ci-nightly"

nightly null success
assert_eq "null-as-none calls" 1 "$(calls | wc -l | tr -d ' ')"

nightly "$(printf '15\n12\n')" failure
assert_rc "dup fail comments oldest" 0 has "issue comment 12 --body"
assert_rc "dup fail no comment on newer" 0 lacks "issue comment 15"
assert_rc "dup fail no create" 0 lacks "issue create"

nightly "$(printf '15\n12\n')" success
assert_rc "dup ok closes newer" 0 has "issue close 15 --comment"
assert_rc "dup ok closes oldest" 0 has "issue close 12 --comment"

nightly "$(printf '12\n15\n')" failure
assert_rc "asc fail comments oldest" 0 has "issue comment 12 --body"
assert_rc "asc fail no comment on newer" 0 lacks "issue comment 15"

# a failing issue list must not be read as "no open issue"
printf '1' > "$TMP/responses/gh/$LIST_KEY.rc"
nightly "" failure
assert_eq "list failure rc" 1 "$RC"
assert_rc "list failure no create" 0 lacks "issue create"
assert_rc "list failure no comment" 0 lacks "issue comment"
rm "$TMP/responses/gh/$LIST_KEY.rc"

nightly "" bogus
assert_eq "bad state rc" 2 "$RC"
RC=0; "$SCRIPT" failure >/dev/null 2>&1 || RC=$?
assert_eq "missing url rc" 2 "$RC"

# a failing gh call must fail the script
printf '1' > "$TMP/responses/gh/label.rc"
nightly "" failure
assert_eq "gh failure rc" 1 "$RC"
rm "$TMP/responses/gh/label.rc"
finish
