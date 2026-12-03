#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

ON_CREATE=/usr/local/share/onepassword-on-create.sh
OP_FAKE="$PWD/fakes/bin/op"

# Prove the fake op wins on PATH; the real op is never called.
resolved="$(PATH="$PWD/fakes/bin:$PATH" command -v op)"; echo "op resolves to: $resolved"
check "fake op is first on PATH" test "$resolved" = "$OP_FAKE"

# Build the response files for one vault name at test time. The key pair is generated here
# in a temp dir and never stored in the repo.
# Usage: write_responses <responses-dir> <vault> <private-key> <public-key-file>
function write_responses() {
  local dir="$1" vault="$2" priv="$3" pub="$4" key
  mkdir -p "$dir/op"
  key="$("$OP_FAKE" --key item list --tags ssh --format json)"
  echo '[{"title":"deploy-key"}]' > "$dir/op/$key.out"
  key="$("$OP_FAKE" --key read "op://${vault}/deploy-key/private key?ssh-format=openssh")"
  cp "$priv" "$dir/op/$key.out"
  key="$("$OP_FAKE" --key read "op://${vault}/deploy-key/public key")"
  cp "$pub" "$dir/op/$key.out"
  key="$("$OP_FAKE" --key item get deploy-key)"
  echo '{"fields":[{"label":"host","value":"git.example.com"},{"label":"username","value":"git"},{"label":"port","value":"2222"}]}' > "$dir/op/$key.out"
}

# Sets OUT and RC. Extra env assignments are passed as arguments.
function run_hook() {
  OUT="$(env -u SSH_AUTH_SOCK -u OP_VAULT -u OP_VAULT_NAME -u OP_CONNECT_HOST -u OP_CONNECT_TOKEN "$@" HOME="$home" _REMOTE_USER_HOME="$home" \
    OP_SERVICE_ACCOUNT_TOKEN=fake-not-a-secret FAKE_LOG="$FAKE_LOG" FAKE_RESPONSES="$FAKE_RESPONSES" \
    PATH="$PWD/fakes/bin:$PATH" timeout 60 bash "$ON_CREATE" 2>&1)" && RC=0 || RC=$?
  echo "$OUT"
  echo "rc=$RC"
}

function op_calls() {
  jq -c -s "map(select(.cli==\"op\" and .argv[0]==\"$1\") | .argv)" "$FAKE_LOG"
}

tmp="$(mktemp -d)"
ssh-keygen -q -t ed25519 -N '' -C ci -f "$tmp/k"
pubkey="$tmp/k.pub"
FAKE_RESPONSES="$tmp/responses"
write_responses "$FAKE_RESPONSES" ci-vault "$tmp/k" "$pubkey"
write_responses "$FAKE_RESPONSES" vault-id-1 "$tmp/k" "$pubkey"

# Run 1: vault name from the feature option.
home="$(mktemp -d)"; FAKE_LOG="$home/calls.jsonl"
run_hook
reads="$(op_calls read || echo missing)"; echo "read calls: $reads"
gets="$(op_calls item || echo missing)"; echo "item calls: $gets"
mode="$(stat -c %a "$home/.ssh/deploy-key" 2>&1 || echo missing)"
echo "private key mode: $mode"
check "on-create rc 0" test "$RC" -eq 0
check "private key mode is 600" test "$mode" = 600
priv_fp="$(ssh-keygen -y -f "$home/.ssh/deploy-key" 2>&1 | cut -d' ' -f1,2 || echo missing)"
pub_fp="$(cut -d' ' -f1,2 "$home/.ssh/deploy-key.pub" 2>&1 || echo missing)"
echo "derived public key: $priv_fp"; echo "stored public key:  $pub_fp"
check "private key matches the public key" test "$priv_fp" = "$pub_fp"
diff "$PWD/expected/ssh_config" "$home/.ssh/config" || echo "ssh config differs"
check "ssh config matches expected" diff "$PWD/expected/ssh_config" "$home/.ssh/config"
check "op read argv use the vault name" test "$reads" = '[["read","op://ci-vault/deploy-key/private key?ssh-format=openssh"],["read","op://ci-vault/deploy-key/public key"]]'
check "item get argv carry --vault ci-vault" jq -e -s 'map(select(.cli=="op" and .argv[0]=="item" and .argv[1]=="get")) | length > 0 and all(.[]; .argv | index("--vault") as $i | $i != null and .[$i+1] == "ci-vault")' "$FAKE_LOG"

# Run 2: same home again; keys already there, nothing is fetched and rc lines are not duplicated.
: > "$FAKE_LOG"
run_hook
reads="$(op_calls read || echo missing)"; echo "read calls on second run: $reads"
fmt_bash="$(grep -c '^export OP_FORMAT=' "$home/.bashrc" || echo missing)"; echo "OP_FORMAT lines in .bashrc: $fmt_bash"
check "second run rc 0" test "$RC" -eq 0
check "second run fetches no keys" test "$reads" = '[]'
check "OP_FORMAT persisted once in .bashrc" test "$fmt_bash" = 1
check "zsh is installed" command -v zsh
fmt_zsh="$(grep -c '^export OP_FORMAT=' "$home/.zshrc" || echo missing)"; echo "OP_FORMAT lines in .zshrc: $fmt_zsh"
check "OP_FORMAT persisted once in .zshrc" test "$fmt_zsh" = 1

# Precedence: OP_VAULT from the environment beats the vault name option.
home="$(mktemp -d)"; FAKE_LOG="$home/calls.jsonl"
run_hook OP_VAULT=vault-id-1
reads="$(op_calls read || echo missing)"; echo "read calls with OP_VAULT: $reads"
check "OP_VAULT run rc 0" test "$RC" -eq 0
check "op read argv use the vault id" test "$reads" = '[["read","op://vault-id-1/deploy-key/private key?ssh-format=openssh"],["read","op://vault-id-1/deploy-key/public key"]]'
check "item get argv carry --vault vault-id-1" jq -e -s 'map(select(.cli=="op" and .argv[0]=="item" and .argv[1]=="get")) | length > 0 and all(.[]; .argv | index("--vault") as $i | $i != null and .[$i+1] == "vault-id-1")' "$FAKE_LOG"

_DONE=1; reportResults
