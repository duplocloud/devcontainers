# Test & CI Strategy (Leg 8) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use skill://superpowers/subagent-driven-development/SKILL.md (recommended) or skill://superpowers/executing-plans/SKILL.md to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the no-op required check with a single `ci` aggregator that fails whenever a feature a PR touches is broken, and back it with fakes-based behavior tests, strict assertions and one local entry point.
**Architecture:** Repo scripts (`scripts/ci/*`, `scripts/test`) do change detection, linting, running the devcontainer CLI and aggregating results, so CI and laptops run the same code. `test.yml` (PRs, `main` pushes, dispatch) runs lint, unit, install (L2), scenarios (L3/L5) and global compositions (L4) for changed features on 2 pinned images and gates Release; `nightly.yml` runs the wide tier (floating tags, arm64, live `latest` checks) and opens a `ci-nightly` issue on failure. Credentialed CLIs are replaced by a byte-identical bash recorder copied into each `test/<id>/fakes/`.
**Tech Stack:** bash, jq, git, shellcheck, Node.js `node:test`, `@devcontainers/cli` 0.91.0 (`devcontainer features test`), GitHub Actions, `gh` CLI.
**Spec:** docs/superpowers/specs/2026-12-01-test-strategy-design.md

## Global Constraints

- Branch `leg8/test-strategy` is checked out; commit there. Never push, never open PRs, never change repo settings: the controller does those.
- Commits are signed automatically; every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never edit `src/*/README.md` (generated).
- Bash follows `.github/instructions/bash.instructions.md`: `#!/usr/bin/env bash`, 2-space indent, `function` keyword, `UPPER_CASE` globals, `local lower_case`, argument arrays.
- YAML follows `.github/instructions/yaml.instructions.md`: list items aligned with the parent key, block lists only (no `[a, b]`), no quotes unless needed.
- Version bumps: every feature whose `src/<id>/` code changes gets exactly one patch bump in this PR (the version given in "Delivery"); `NOTES.md`-only and `test/`-only changes do not bump.
- Docker is Docker-outside-of-Docker here: `export TMPDIR="$LOCAL_WORKSPACE_FOLDER/.devc-tmp"` before any direct `devcontainer` CLI run (once Task 2 lands, `scripts/test` sets `TMPDIR` itself).
- The CLI is at `~/.local/bin/devcontainer` (0.91.0). Put the target before `-f`: `devcontainer features test . -f <id> ...`.
- Local DooD runs can truncate output and falsely print "Passed": count the checks that actually executed. GitHub Actions is the arbiter; steps marked **CI-only (controller)** are done by the controller on the PR's Actions run.
- Unit tests: `node --test 'src/ai/scripts/duplo-ai/test/*.test.js'`. Host tests (from Task 1): `scripts/ci/test/run`.
- `shellcheck` is not installed in this devcontainer: `sudo apt-get update && sudo apt-get install -y shellcheck` before Task 5.
- PR image set, exact strings: `debian:13` and `mcr.microsoft.com/devcontainers/base:ubuntu-24.04`. Scenario image allowlist: those two plus `mcr.microsoft.com/devcontainers/python:3-3.13`. Wide (nightly) set: `ubuntu:latest`, `debian:latest`, `mcr.microsoft.com/devcontainers/python:3`. Runners: `ubuntu-24.04` and `ubuntu-24.04-arm`.
- Every new or rewritten test script starts with exactly these 7 lines and ends with the line `_DONE=1; reportResults`:
  ```bash
  #!/usr/bin/env bash
  set -e
  # shellcheck disable=SC1091
  source dev-container-features-test-lib
  set -o pipefail
  exec </dev/null
  trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT
  ```
- Assertion rules: no `|| true`, `|| exit 0`, `; true` or `|| test $? -eq 124` in test scripts; every `bash -c`/`bash -lc` snippet containing a pipe sets `set -o pipefail;`; behavior over existence; exact values over floors; version comparisons with `sort -V`; generated config compared to `test/<id>/expected/*` with `diff` or `jq -S`; disabled scenarios assert absence of the effect and presence of the rest; checks that can fail for several reasons print the actual value first; no `api.github.com` in `src/`, `test/` or `scripts/`.
- Red-then-green: every new or rewritten check is seen failing once (against the unfixed code, or against a one-line mutation of the expected value) before it passes; the commit body lists one line per check family, e.g. `red: with_admin argv (expected --plan p2)`.
- No secrets in `test.yml` or `nightly.yml`, no `continue-on-error`, no whole-test retries (retries only on single network fetches). Third-party actions are pinned to a 40-hex commit SHA with a `# vX.Y.Z` comment.
- No test-only hooks in shipped feature code. Tests may set only existing env overrides: `HOME`, `_REMOTE_USER_HOME`, `PATH`, `DUPLO_AI_ROOT`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, and the feature's documented env vars.
- Missing credentials at on-create: warn with a sign-in hint and exit 0 (owner decision 4).
- Canary string for secret-leak tests: `canary-leg8-7f3a`.

## Review Focus

1. `ci` reports success although a needed job failed, was cancelled, or `changes` itself failed and every downstream job was skipped. Pinned by `scripts/ci/test/needs-ok.test.sh` (Task 1).
2. A CLI run that executes zero tests exits 0 (a `--filter` matching nothing, a missing `scenarios.json`, an empty `_global`), which is exactly how `test-global` passed for a year. Pinned by the zero-result case in `scripts/ci/test/scripts-test.test.sh` (Task 2).
3. A change to a dependency only (`src/ai`, `src/git`) does not select the features that depend on it through `ghcr.io/duplocloud/devcontainers/<id>:N`, so agent features go untested when `ai` changes. Pinned by the dependency-closure case in `scripts/ci/test/changed-features.test.sh` (Task 1).
4. Release publishes a commit whose `test.yml` push run on `main` is missing, still running or red. Pinned by `scripts/ci/test/release-gate.test.sh` (Task 14).
5. A test script that stops early (a CLI eating stdin, a stray `exit 0`) is reported "Passed". Pinned by `scripts/ci/test/header.test.sh` (Task 5).

---

### Task 1: CI helper scripts (host test runner, recorder, needs-ok, changed-features)

**Files:**
- Create: `scripts/ci/test/run`, `scripts/ci/test/lib.sh`, `test/_fakes/recorder.sh`, `scripts/ci/needs-ok`, `scripts/ci/changed-features`
- Test: `scripts/ci/test/recorder.test.sh`, `scripts/ci/test/needs-ok.test.sh`, `scripts/ci/test/changed-features.test.sh`

**Interfaces:**
- Produces `scripts/ci/test/run`: runs every `scripts/ci/test/*.test.sh` with bash, prints `ok <file>` or `FAIL <file>` per file, exits 1 if any failed or if no test file was found.
- Produces `scripts/ci/test/lib.sh` (sourced): `function assert_eq() # $1=label $2=expected $3=actual` and `function assert_rc() # $1=label $2=expected_rc, rest=command`; both print `FAIL: <label>: expected <e>, got <a>` and set a global `FAILURES` counter; `function finish()` exits 1 when `FAILURES` > 0.
- Produces `test/_fakes/recorder.sh` (canonical fake CLI, used through symlinks `fakes/bin/<cli> -> ../recorder.sh`):
  - Env: `FAKE_LOG` (required; unset → stderr `recorder: FAKE_LOG is not set`, exit 97), `FAKE_RESPONSES` (optional dir), `FAKE_ENV_KEYS` (optional, space-separated env names to record).
  - Appends one line per call to `$FAKE_LOG`: `{"cli":"<basename $0>","argv":[...],"env":{...}}` with `env` holding only the `FAKE_ENV_KEYS` names that are set (`{}` otherwise). String escaping: `\`→`\\`, `"`→`\"`, newline→`\n`, CR→`\r`, tab→`\t`.
  - Response key for args 1..n = each arg with every character outside `A-Za-z0-9._=-` replaced by `-`, joined with `_`; n=0 gives `_default`. Lookup tries n = argc down to 0; the first key with `$FAKE_RESPONSES/<cli>/<key>.out` or `<key>.rc` wins: print `.out` if present, exit with the integer in `.rc` if present else 0. No match: no output, exit 0.
  - `recorder.sh --key <args...>` prints the key for those args and exits 0.
  - Never reads stdin (`exec </dev/null` first).
- Produces `scripts/ci/needs-ok`: reads a GitHub `needs` JSON object on stdin; prints `<job>: <result>` for each job whose `result` is not `success` or `skipped`; exits 1 if any, or prints `needs-ok: no jobs` and exits 1 for `{}`; otherwise prints `needs-ok: all <n> jobs ok` and exits 0.
- Produces `scripts/ci/changed-features [--all] [--base <rev>] [--root <dir>]` (default base `origin/main`, default root = git toplevel): prints one compact JSON line `{"install":[...],"scenarios":[...],"global":<bool>,"unit":<bool>}` with sorted arrays.
  - Features = directories `src/*/` containing `devcontainer-feature.json`. `scenarios` lists only changed features that have `test/<id>/scenarios.json`.
  - Changed paths = `git diff --name-only $(git merge-base <base> HEAD)` (working tree) plus untracked files (`git ls-files --others --exclude-standard`).
  - Any changed path under `.github/workflows/`, `scripts/`, `test/_fakes/`, `test/_global/`, or equal to `package.json`/`package-lock.json` → same output as `--all`.
  - Feature `<id>` changed if a path is under `test/<id>/`, or under `src/<id>/` and not `src/<id>/README.md` or `src/<id>/NOTES.md`. Then repeat to a fixpoint: a feature is also changed if a key of its `dependsOn` or an entry of its `installsAfter` is `ghcr.io/duplocloud/devcontainers/<x>` (with or without `:<tag>`) for a changed `<x>`.
  - `global` = any feature changed. `unit` = any changed path under `src/ai/`. `--all` → every feature, every feature with scenarios, `true`, `true`.

- [ ] Write `scripts/ci/test/lib.sh` and `scripts/ci/test/run`; run `scripts/ci/test/run` with no test files → exit 1, prints `no test files`.
- [ ] Write `recorder.test.sh` (fails: no recorder). Cases, each via a symlink `bin/duploctl -> <repo>/test/_fakes/recorder.sh` in `mktemp -d`:
  - `duploctl jit update_kubeconfig --tenant "t 1"` → last log line exactly `{"cli":"duploctl","argv":["jit","update_kubeconfig","--tenant","t 1"],"env":{}}`.
  - args `a"b`, `c\d`, `$'e\nf'` → `jq -c .argv` equals `["a\"b","c\\d","e\nf"]`.
  - `FAKE_ENV_KEYS="AWS_PROFILE MISSING" AWS_PROFILE=p` → `.env == {"AWS_PROFILE":"p"}`.
  - `responses/duploctl/jit.out` = `hello`, `jit.rc` = `3` → `duploctl jit update_kubeconfig` prints `hello`, rc 3; adding `jit_update_kubeconfig.out` = `specific` → prints `specific`, rc 0.
  - `responses/duploctl/_default.out` = `dflt` → `duploctl whatever` prints `dflt`.
  - `recorder.sh --key read "op://v/n/private key?ssh-format=openssh"` prints `read_op---v-n-private-key-ssh-format=openssh`.
  - `FAKE_LOG` unset → rc 97, stderr `recorder: FAKE_LOG is not set`.
  - `yes | timeout 5 bin/duploctl x` → rc 0.
- [ ] Run `scripts/ci/test/run` → `FAIL scripts/ci/test/recorder.test.sh`. Implement `test/_fakes/recorder.sh` (≤ 50 lines, bash only, no jq). Run → `ok scripts/ci/test/recorder.test.sh`.
- [ ] Write `needs-ok.test.sh`: `{"a":{"result":"success"},"b":{"result":"skipped"}}` → rc 0; `{"changes":{"result":"failure"},"install":{"result":"skipped"}}` → rc 1, stdout contains `changes: failure`; `{"global":{"result":"cancelled"}}` → rc 1; `{}` → rc 1, stdout `needs-ok: no jobs`. Run → FAIL; implement `scripts/ci/needs-ok` (bash + jq); run → ok.
- [ ] Write `changed-features.test.sh`: build a fixture git repo in `mktemp -d` with `src/{ai,a,b,c,d}/devcontainer-feature.json` (`b` `dependsOn` `{"ghcr.io/duplocloud/devcontainers/a:1":{}}`; `c` `installsAfter` `["ghcr.io/duplocloud/devcontainers/b"]`), `test/<id>/test.sh` for all, `test/a/scenarios.json`, `test/c/scenarios.json`; commit as base, then per case modify, run `scripts/ci/changed-features --root <fixture> --base <base-sha>`, reset. Exact outputs:
  - edit `src/a/install.sh` → `{"install":["a","b","c"],"scenarios":["a","c"],"global":true,"unit":false}`
  - edit `src/d/README.md` and `src/d/NOTES.md` → `{"install":[],"scenarios":[],"global":false,"unit":false}`
  - edit `test/b/test.sh` → `{"install":["b","c"],"scenarios":["c"],"global":true,"unit":false}`
  - edit `src/ai/install.sh` → `{"install":["ai"],"scenarios":[],"global":true,"unit":true}`
  - new untracked `scripts/x` → `{"install":["a","ai","b","c","d"],"scenarios":["a","c"],"global":true,"unit":true}`
  - edit `docs/x.md` → `{"install":[],"scenarios":[],"global":false,"unit":false}`
  - `--all` (no edits) → same as the `scripts/x` case.
- [ ] Run → FAIL; implement `scripts/ci/changed-features` (bash + jq + git); run `scripts/ci/test/run` → three `ok` lines, rc 0. Run `scripts/ci/changed-features --all` in the repo → 17 features in `install`, 12 in `scenarios` (every `test/*/scenarios.json` that exists today).
- [ ] Commit: `ci: add change detection, needs aggregator and fake CLI recorder`

### Task 2: Pinned CLI and the `scripts/test` entry point

**Files:**
- Create: `package.json`, `package-lock.json`, `scripts/test`
- Modify: `.gitignore` (add `.devc-tmp/`), `.github/dependabot.yml` (add `npm` for `/`), `.devcontainer/devcontainer.json` (add `"mounts": ["source=${localWorkspaceFolder},target=${localWorkspaceFolder},type=bind"]`)
- Test: `scripts/ci/test/scripts-test.test.sh`

**Interfaces:**
- Consumes: `scripts/ci/changed-features`, `test/_fakes/recorder.sh`, `scripts/ci/test/run`.
- Produces `package.json`: `{"name":"duplocloud-devcontainers","private":true,"scripts":{"test":"scripts/test","test:feature":"scripts/test"},"devDependencies":{"@devcontainers/cli":"0.91.0"}}` plus its lockfile.
- Produces `scripts/test [flags] [<id>...]`:
  - CLI resolution: `$DEVCONTAINER` if set, else `<repo>/node_modules/.bin/devcontainer`, else `devcontainer` on PATH; when the PATH CLI's `--version` differs from the `package.json` pin, print `WARNING: devcontainer CLI <v> differs from pinned 0.91.0; run npm ci` and continue.
  - `<id>...` with no mode flag: L2 for each id on both PR images (`features test . -f <id> --skip-scenarios -i <image>`), then L3 (`features test . -f <id> --skip-autogenerated --skip-duplicated`) when `test/<id>/scenarios.json` exists.
  - `--install-only` (L2 only), `--image <img>` (repeatable; replaces the PR images), `--fast` (L3 only), `--scenario <s>` (adds `--filter <s>`), `--keep` (adds `--preserve-test-containers`, then prints one `docker exec -it <container> bash` line per container labelled `devcontainer.is_test_run=true`).
  - `--global`: `features test . --global-scenarios-only --filter compose_` (`--scenario <s>` replaces `compose_`).
  - `--lint`: runs `scripts/ci/test/run` (Task 5 prepends `scripts/ci/lint`). `--unit`: `node --test 'src/ai/scripts/duplo-ai/test/*.test.js'`. `-h|--help`: usage, rc 0. Unknown flag: usage on stderr, rc 2.
  - No ids and no mode flag: runs `scripts/ci/changed-features --base origin/main`, prints the JSON, then lint, unit if `unit`, L2+L3 per changed feature as above, and `--global` if `global`.
  - Every CLI run is tee'd to a log; when the CLI exits 0 but the log has no line matching `(Passed|Failed): +'`, print `ERROR: no tests executed` and exit 1. The script exits non-zero if any run failed.
  - DooD: when `LOCAL_WORKSPACE_FOLDER` is set, `rel` = repo path minus the `WORKSPACE_FOLDER` prefix (`WORKSPACE_FOLDER` defaults to the repo path); require `"$LOCAL_WORKSPACE_FOLDER$rel/scripts/test" -ef "<repo>/scripts/test"`, else print `ERROR: Docker-outside-of-Docker: $LOCAL_WORKSPACE_FOLDER$rel is not visible in this container. Add "mounts": ["source=${localWorkspaceFolder},target=${localWorkspaceFolder},type=bind"] to .devcontainer/devcontainer.json and rebuild.` and exit 1; otherwise `export TMPDIR="$LOCAL_WORKSPACE_FOLDER$rel/.devc-tmp"` and `mkdir -p` it.

- [ ] Write `scripts-test.test.sh` using a recorder-backed fake CLI (`DEVCONTAINER=<tmp>/bin/devcontainer`, a symlink to the recorder; `FAKE_RESPONSES/devcontainer/_default.out` holds `✅ Passed:      'x'`). Run with `LOCAL_WORKSPACE_FOLDER` unset. Expected recorded argv:
  - `scripts/test --install-only --image debian:13 kubernetes` → one call `["features","test",".","-f","kubernetes","--skip-scenarios","-i","debian:13"]`
  - `scripts/test --fast kubernetes --scenario with_admin` → `["features","test",".","-f","kubernetes","--skip-autogenerated","--skip-duplicated","--filter","with_admin"]`
  - `scripts/test --global` → `["features","test",".","--global-scenarios-only","--filter","compose_"]`
  - `scripts/test --keep --fast kubernetes` → argv contains `--preserve-test-containers`
  - `scripts/test kubernetes` → 3 calls: `-i debian:13`, `-i mcr.microsoft.com/devcontainers/base:ubuntu-24.04`, then the scenarios call
  - `scripts/test --bogus` → rc 2, no calls
  - zero-result guard: with `_default.out` = `TEST REPORT` only → `scripts/test --fast kubernetes` rc 1, output contains `ERROR: no tests executed`
  - fake `_default.rc` = `1` → rc 1
  - DooD: `LOCAL_WORKSPACE_FOLDER=/nonexistent` → rc 1, output contains `is not visible in this container`; `LOCAL_WORKSPACE_FOLDER=<tmp>/host` (symlink to the repo), `WORKSPACE_FOLDER=<repo>`, `FAKE_ENV_KEYS=TMPDIR` → recorded `env.TMPDIR` = `<tmp>/host/.devc-tmp`
- [ ] Run `scripts/ci/test/run` → `FAIL scripts/ci/test/scripts-test.test.sh`. Implement `scripts/test`; add `package.json`, run `npm install --package-lock-only` to create the lockfile, `npm ci`; edit `.gitignore`, `dependabot.yml` (block: `package-ecosystem: npm`, `directory: /`, weekly, group `npm` pattern `*`), `.devcontainer/devcontainer.json`. Run → all `ok`.
- [ ] Verify locally: `scripts/test --fast openvpn --scenario disabled` → CLI report shows `Passed:      'disabled'`, rc 0 (DooD truncation possible; count executed checks).
- [ ] Commit: `test: add scripts/test entry point and pin the devcontainer CLI`

### Task 3: `test.yml` with the `ci` aggregator; first global composition

**Files:**
- Modify: `.github/workflows/test.yml` (rewrite)
- Delete: `.github/workflows/validate.yml`
- Create: `test/_global/scenarios.json`, `test/_global/compose_jit_offline.sh`

**Interfaces:**
- Consumes: `scripts/test`, `scripts/ci/changed-features`, `scripts/ci/needs-ok`, `package.json`.
- Produces job names other tasks and the ruleset rely on: `changes`, `lint`, `unit`, `install`, `scenarios`, `global`, `ci`. Required check context: `ci`.
- Produces `changes` outputs: `install`, `scenarios` (JSON arrays), `global`, `unit` (`true`/`false`).

- [ ] Write `test/_global/scenarios.json` with `compose_jit_offline`: image `mcr.microsoft.com/devcontainers/base:ubuntu-24.04`, features `"duploctl": {}`, `"kubernetes": {}`, `"aws-cli": {"jit": false}`. Write `compose_jit_offline.sh` (header/tail per Global Constraints) with checks: `duploctl runs` (`bash -c 'duploctl version >/dev/null'`), `kubectl runs` (`kubectl version --client`), `aws runs` (`aws --version`), `kubernetes on-create exits 0 without credentials` (`env HOME="$home" _REMOTE_USER_HOME="$home" bash /usr/local/share/kubernetes-on-create.sh`, `home` from `mktemp -d`), `aws helpers wired once` (`test "$(grep -c 'Duplocloud AWS CLI Feature' "$HOME/.bashrc")" = 1`).
- [ ] Rewrite `test.yml`:
  - `on`: `push` (branches `main`), `pull_request`, `workflow_dispatch`. Top-level `permissions: contents: read`.
  - `concurrency`: `group: ${{ github.workflow }}-${{ github.event_name == 'push' && github.sha || github.event.pull_request.number || github.ref }}`, `cancel-in-progress: ${{ github.event_name == 'pull_request' }}` (every `main` push gets its own group, so none is dropped; no `queue:` key).
  - All jobs `runs-on: ubuntu-24.04`; actions SHA-pinned (`actions/checkout`, `actions/setup-node`, `devcontainers/action`); node 22 via setup-node and `npm ci` in jobs that run the CLI.
  - `changes` (timeout 5): checkout with `fetch-depth: 0`; with `EVENT`/`REF` passed through `env`, run `scripts/ci/changed-features --all` when `EVENT` is `push` or `REF` is `refs/heads/main`, else `--base origin/main`; write the four outputs with `jq -c`.
  - `lint` (timeout 10, no `needs`): `devcontainers/action` with `validate-only: true`, `base-path-to-features: ./src`; `shellcheck --version`; `scripts/test --lint`.
  - `unit` (timeout 10): `if: needs.changes.outputs.unit == 'true'`; matrix `node: 22, 24`; `scripts/test --unit`.
  - `install` (timeout 20): `if: needs.changes.outputs.install != '[]'`; `fail-fast: false`; matrix `feature: ${{ fromJSON(needs.changes.outputs.install) }}` × `image: debian:13, mcr.microsoft.com/devcontainers/base:ubuntu-24.04`; `scripts/test --install-only --image "$IMAGE" "$FEATURE"` (values via `env`).
  - `scenarios` (timeout 30): `if: needs.changes.outputs.scenarios != '[]'`; matrix from `scenarios`; `scripts/test --fast "$FEATURE"`.
  - `global` (timeout 30): `if: needs.changes.outputs.global == 'true'`; `scripts/test --global`.
  - `ci` (timeout 5): `if: always()`, `needs: [changes, lint, unit, install, scenarios, global]`; `env: NEEDS: ${{ toJSON(needs) }}`; `scripts/ci/needs-ok <<<"$NEEDS"`.
  - No `env: GITHUB_TOKEN`, no `secrets.`, no `continue-on-error`, no workflow-level `paths:`.
- [ ] Delete `validate.yml`. Verify syntax: `docker run --rm -v "$LOCAL_WORKSPACE_FOLDER/devcontainers:/repo" -w /repo rhysd/actionlint:1.7.7` → no output, rc 0.
- [ ] Commit: `ci: single ci aggregator, derived matrices, pinned PR images`
- [ ] **Controller:** push `leg8/test-strategy` and open a draft PR to `main`.
- [ ] **CI-only (controller):** on the PR run, `changes` selects all 17 features (scripts and workflows changed); `install` shows 34 jobs named `install (<id>, <image>)`; `global` log shows `Passed:      'compose_jit_offline'`; the `ci` check is reported. Red cells are findings for later tasks, not reasons to weaken checks.

### Task 4: `nightly.yml` wide tier with issue-on-failure

**Files:**
- Create: `.github/workflows/nightly.yml`, `scripts/ci/nightly-issue`
- Test: `scripts/ci/test/nightly-issue.test.sh`

**Interfaces:**
- Consumes: `scripts/ci/changed-features --all`, `scripts/test`, `scripts/ci/needs-ok`.
- Produces `scripts/ci/nightly-issue <success|failure> <run-url>` (uses `gh`, `GH_TOKEN` from env): on `failure` runs `gh label create ci-nightly --color B60205 --description "Nightly CI is failing" --force`, then finds the first open issue with `gh issue list --label ci-nightly --state open --json number --jq '.[0].number'`; comments `Still failing: <url>` on it, or creates one with `--title "Nightly CI failing" --label ci-nightly --body "Nightly run failed: <url>"`. On `success`, closes the open issue with `--comment "Passing again: <url>"`, or does nothing.
- Produces `nightly.yml` jobs: `features`, `wide`, `arm64-install`, `arm64-scenarios`, `report` (Task 7 adds `latest`). Label: `ci-nightly`.

- [ ] Write `nightly-issue.test.sh` with the recorder as `gh` (responses keyed by `--key`): failure + no open issue (`issue_list.out` empty) → log contains a `label create ci-nightly` call and an `issue create` call with `--label ci-nightly`, no `issue comment`; failure + open `12` → `issue comment 12`, no `issue create`; success + open `12` → `issue close 12`; success + none → only the `issue list` call. Run → FAIL; implement; run → `ok`.
- [ ] Write `nightly.yml`: `on`: `schedule` (cron `17 6 * * *`), `push` (branches `main`), `workflow_dispatch`; `permissions: contents: read`; `concurrency: group: ${{ github.workflow }}-${{ github.sha }}`, `cancel-in-progress: false`.
  - `features` (ubuntu-24.04): outputs `install`, `scenarios` from `scripts/ci/changed-features --all`.
  - `wide` (ubuntu-24.04, timeout 20, fail-fast false): features × `ubuntu:latest, debian:latest, mcr.microsoft.com/devcontainers/python:3`; `scripts/test --install-only --image "$IMAGE" "$FEATURE"`.
  - `arm64-install` (ubuntu-24.04-arm, timeout 20): features × the two PR images.
  - `arm64-scenarios` (ubuntu-24.04-arm, timeout 30): scenario features; `scripts/test --fast "$FEATURE"`.
  - `report` (ubuntu-24.04, `if: always()`, needs all jobs above, `permissions: issues: write, contents: read`): `if scripts/ci/needs-ok <<<"$NEEDS"; then result=success; else result=failure; fi`, then `scripts/ci/nightly-issue "$result" "$RUN_URL"` (`RUN_URL=${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}`, `GH_TOKEN: ${{ github.token }}`), then `exit 1` when `result=failure`.
- [ ] Verify: actionlint command from Task 3 → rc 0; `scripts/ci/test/run` → all `ok`.
- [ ] Commit: `ci: nightly wide tier (floating tags, arm64) with ci-nightly issue`
- [ ] **CI-only (controller):** after push, `gh workflow run nightly.yml --ref leg8/test-strategy`; confirm `report` ran and, if anything failed, that one `ci-nightly` issue exists. Close that test issue by hand if it was caused by a known later-task gap and note it in the PR.

### Task 5: Test lint and the header/tail rule on every test

**Files:**
- Create: `scripts/ci/lint`
- Modify: `scripts/test` (`--lint` runs `scripts/ci/lint` then `scripts/ci/test/run`); every `test/*/*.sh` (header/tail and lint-flagged fixes); every `test/*/scenarios.json` (image pins); `.github/workflows/release.yml` (SHA pins only)
- Test: `scripts/ci/test/lint.test.sh`, `scripts/ci/test/header.test.sh`

**Interfaces:**
- Produces `scripts/ci/lint [--root <dir>]`: prints one line per violation as `<rule>: <path>[:<line>]: <message>`, then `lint: <n> violation(s)` and rc 1, or `lint: ok` and rc 0. Missing `shellcheck` → `lint: shellcheck not found` rc 1. Rules (ids exact):
  - `json`: `src/*/devcontainer-feature.json`, `test/**/scenarios.json`, `test/**/expected/*.json` parse with `jq`.
  - `shellcheck`: `shellcheck --severity=error` on `src/**/*.sh`, `test/**/*.sh`, `scripts/test`, and files under `scripts/ci/` with a bash shebang.
  - `test-header`: the first 7 lines of every `test/<dir>/*.sh` (including `test/_global/`, excluding `fakes/`) equal the Global Constraints header. `test-tail`: the last non-blank line is `_DONE=1; reportResults`.
  - `swallowed-status`: a test script line matches `\|\| *true\b`, `\|\| *exit 0`, `; *true\b` or `\|\| *test \$\? -eq 124`.
  - `pipefail`: a `bash -c`/`bash -lc` snippet (from its opening line to the line with its closing quote) contains a pipe (a `|` that is not part of `||`) but its opening line lacks `pipefail`.
  - `api-github`: `api.github.com` appears under `src/`, `test/` or `scripts/`.
  - `scenario-parity`: every `scenarios.json` key has `<key>.sh` next to it, and every `test/<id>/*.sh` other than `test.sh`/`duplicate.sh` is a key.
  - `feature-test`: every `src/<id>/` has `test/<id>/test.sh`.
  - `recorder-copy`: every `test/*/fakes/recorder.sh` is byte-identical to `test/_fakes/recorder.sh`.
  - `agent-fake-copy`: every `test/_global/fakes/fake-*.js` is byte-identical to `src/ai/scripts/duplo-ai/test/fake-*.js` of the same name.
  - `duplo-ai-version`: `src/ai/scripts/duplo-ai/package.json` `.version` and every `test/*/expected/duplo-ai.version` equal `src/ai/devcontainer-feature.json` `.version`.
  - `scenario-image`: every scenario `image` is in the Global Constraints allowlist.
  - `action-pin`: every `uses:` in `.github/workflows/*.yml` ends in `@<40 hex>`.
  - `continue-on-error`: the key appears in a workflow. `workflow-secrets`: `secrets.` appears in `test.yml` or `nightly.yml`.

- [ ] Write `lint.test.sh`: a clean fixture tree (one feature, one compliant test, one compliant scenario, one pinned workflow) → rc 0 and `lint: ok`; then one fixture per rule id, each breaking only that rule → rc 1 and output contains `<rule>:`. Run → FAIL; implement `scripts/ci/lint`; run → `ok`.
- [ ] Write `header.test.sh` (Review Focus 5): in `mktemp -d`, a stub `dev-container-features-test-lib` on `PATH` defining `check` (runs its command, records failures) and `reportResults` (exit 1 on failures else 0). Fixture A = header + `check ok true` + `exit 0` (no tail) → `bash A` rc 1, stderr contains `test stopped before reportResults (see the failing check above)`. Fixture B = header + `check ok true` + tail → rc 0. Fixture C = header + `cat` + tail, run as `yes | timeout 5 bash C` → rc 0. Run → `ok`.
- [ ] Run `scripts/ci/lint` on the repo and fix every violation without weakening any check:
  - Header/tail on all ~60 test scripts (keep existing checks; drop the old `source`/shebang lines the header replaces).
  - `test/onepassword-cli/default_noninteractive.sh`: `check "on-create exits 0 without auth" env HOME="$home" _REMOTE_USER_HOME="$home" timeout 20 bash /usr/local/share/onepassword-on-create.sh` and `check "op-session-reload exits 0 without auth" timeout 20 op-session-reload`.
  - `test/gcloud-cli/test.sh`: `check "no python warning (python3 >= 3.12 on PR images)" test ! -e /usr/local/etc/gcloud-cli-python-warning`; `check "gcloud runs" bash -c 'set -o pipefail; "$HOME/google-cloud-sdk/bin/gcloud" --version | grep -q "Google Cloud SDK"'` (no skip branches).
  - Add `set -o pipefail;` to every flagged `bash -c` snippet.
  - Scenario images: `mcr.microsoft.com/devcontainers/base:ubuntu` → `mcr.microsoft.com/devcontainers/base:ubuntu-24.04`, `mcr.microsoft.com/devcontainers/python:3` → `mcr.microsoft.com/devcontainers/python:3-3.13` (first verify `docker manifest inspect mcr.microsoft.com/devcontainers/python:3-3.13 >/dev/null` rc 0).
  - SHA-pin `release.yml` actions.
  - A shellcheck error in `src/` is fixed and that feature gets the patch bump listed in Delivery (or 1 patch if not listed; add it to Delivery in the commit body).
- [ ] Verify: `scripts/test --lint` → `lint: ok` and all host tests `ok`.
- [ ] Commit: `test: lint test scripts and close stdin, catch early exits in every test`
- [ ] **CI-only (controller):** `lint` job green; any newly red `install`/`scenarios` cell (e.g. a check that used to be swallowed) is recorded for Tasks 6–11.

### Task 6: Assertion fixes that lint cannot see

**Files:**
- Modify: `test/gitkraken/test.sh`, `test/atlassian/with_ai.sh`, `test/github/with_ai.sh`, `test/gitlab/with_ai.sh`, `test/gitkraken/with_ai.sh`, `test/duploctl/with_ai.sh`, `test/ai-claude/test.sh`, `test/duploctl/test.sh`, `test/duploctl/ai_disabled.sh`, `test/gitlab/test.sh`, `test/direnv/test.sh`, `test/gcloud-cli/test.sh`, `test/git/test.sh`

**Interfaces:** none new.

- [ ] gitkraken: delete `check "gk command works" bash -lc "gk --version </dev/null"` (git passthrough; the version check is rewritten in Task 7).
- [ ] Tool `with_ai.sh` (atlassian, github, gitlab, gitkraken, duploctl): replace any `duplo-ai list | grep ... || ...` with `check "duplo-ai loads the <id> declaration" bash -c 'set -o pipefail; duplo-ai list | grep -qx "  <id>"'` (exits 1 on any invalid declaration, so the loader validates it).
- [ ] `test/ai-claude/test.sh`: add `check "npm present" command -v npm` before `claude is not an npm install` and make that check `bash -c 'set -o pipefail; ! npm list -g @anthropic-ai/claude-code'`.
- [ ] duploctl `test.sh` line 8 and `ai_disabled.sh`: replace `command -v duploctl || python3 -c 'import duplocloud'` with `check "duploctl runs" bash -c 'duploctl version >/dev/null'`.
- [ ] `test/gitlab/test.sh`: the backslash case becomes `'a\b'` (one backslash).
- [ ] Idempotency (rule 7): `test/direnv/test.sh` re-runs `bash /usr/local/share/direnv-on-create.sh` and asserts `grep -c "direnv hook bash" "$HOME/.bashrc"` = `1` (and zsh's when zsh exists); `test/gcloud-cli/test.sh` same for `google-cloud-sdk/path.bash.inc`. In those files drop the "script exists" checks that the re-run now covers.
- [ ] `test/git/test.sh`: replace `on-create script exists` with `check "git on-create exits 0" bash /usr/local/share/git-on-create.sh`.
- [ ] Red-then-green: for each rewritten check, run it once against a mutated expectation (e.g. `grep -qx "  atlassianX"`) and record the failure line in the commit body.
- [ ] Verify: `scripts/test --lint` → `lint: ok`; locally `scripts/test --fast atlassian` → report lists `with_ai` and `ai_disabled`.
- [ ] Commit: `test: replace vacuous and pass-for-the-wrong-reason checks`
- [ ] **CI-only (controller):** `install` and `scenarios` for the touched features green.

### Task 7: `RESOLVED_VERSION`/`RESOLVED_FROM`, version validation, live `latest` check

**Files:**
- Modify: `src/github/install.sh`, `src/gitkraken/install.sh`, `src/gitlab/install.sh`, `src/duploctl/install.sh`, their `devcontainer-feature.json` (versions per Delivery); `test/github/test.sh`, `test/github/with_version.sh`, `test/gitkraken/test.sh`, `test/gitlab/test.sh`, `test/gitlab/scenarios.json`, `test/duploctl/test.sh`, `test/duploctl/binary_latest.sh`, `test/duploctl/with_version.sh`, `test/_global/scenarios.json`, `.github/workflows/nightly.yml`
- Create: `test/gitlab/with_version.sh`, `test/_global/live_latest_versions.sh`
- Test: `scripts/ci/test/install-version.test.sh`

**Interfaces:**
- Produces conf lines in `/usr/local/etc/<id>-feature.conf` (mode 644; created for `gitkraken` and `duploctl`, rewritten for `github`, extended for `gitlab`): `RESOLVED_VERSION="<x.y.z, no leading v>"` and `RESOLVED_FROM="<redirect|fallback|pin|pip>"` (`redirect` = resolved from `/releases/latest` or GitLab's permalink; `fallback` = duploctl's `BINARY_FALLBACK_VERSION`; `pin` = user-set version; `pip` = duploctl pip path with `latest`, version read from `importlib.metadata.version("duplocloud-client")`).
- Produces in each of the 4 install scripts: `function validate_version() # $1=version` accepting `^v?[0-9]+(\.[0-9]+){1,3}$`, else stderr `ERROR: invalid version '<v>': use latest or a release version such as 1.2.3` and exit 1; called before any `apt-get`/`curl`/`pip`. `resolve_latest_tag` (and gitlab `latest_tag`) use the same anchored regex.
- Produces global scenario `live_latest_versions` and nightly job `latest` (`scripts/test --global --scenario live_`, timeout 30, added to `report.needs`).

- [ ] Write `install-version.test.sh`: for `github gitkraken gitlab duploctl`, run `VERSION='1.2.x' bash src/<id>/install.sh` with recorder fakes for `curl apt-get dpkg python3` first on `PATH` → rc 1, stderr contains `ERROR: invalid version '1.2.x'`, and the fake log has no `curl`/`apt-get`/`python3` call. Run → FAIL ×4.
- [ ] Implement `validate_version` and the anchored regex in all 4 scripts; send gitkraken's two `ERROR:` lines to stderr; in gitlab `install_glab`, `chmod 755 "${workdir}"` after `mktemp -d` (removes the apt `_apt` sandbox warning). Run → `ok`.
- [ ] Rewrite version tests (red first: run each against the current image where the conf lines don't exist yet):
  - github `test.sh`: drop the 2.106.0 floor; source the conf; `RESOLVED_FROM` = `redirect`; `gh --version | head -1` contains `gh version ${RESOLVED_VERSION} ` (print both on failure). `with_version.sh`: `RESOLVED_FROM` = `pin`, `RESOLVED_VERSION` = `2.100.0`.
  - gitkraken `test.sh`: drop the 3.1.77 floor; `RESOLVED_FROM` = `redirect`; the `CLI Installer` version from `gk version` equals `RESOLVED_VERSION`.
  - gitlab `test.sh`: `RESOLVED_FROM` = `redirect`; `glab --version | head -1` contains `RESOLVED_VERSION`. New scenario `with_version` (base:ubuntu-24.04, `"gitlab": {"version": "<V>"}` where `<V>` = `curl -fsSL 'https://gitlab.com/api/v4/projects/gitlab-org%2Fcli/releases' | jq -r '.[1].tag_name'` without the `v`, read once now): `RESOLVED_FROM` = `pin`, `RESOLVED_VERSION` = `<V>`, `glab --version` contains `<V>`.
  - duploctl `binary_latest.sh`: delete the second download; `RESOLVED_FROM` = `redirect`; `RESOLVED_VERSION` matches `^[0-9]+\.[0-9]+\.[0-9]+$`. `test.sh`: `RESOLVED_FROM` = `pip` when MODE=pip, `redirect` when MODE=binary; on pip, `importlib.metadata` version equals `RESOLVED_VERSION`. `with_version.sh`: `RESOLVED_FROM` = `pin` and `RESOLVED_VERSION` equals the scenario's pinned version.
- [ ] Implement the conf writes in the 4 install scripts. Bump versions per Delivery.
- [ ] Add `live_latest_versions` to `test/_global/scenarios.json`: image `debian:13`, features `"github": {}`, `"gitkraken": {}`, `"gitlab": {}`, `"duploctl": {}`. Script: for each of `github:cli/cli`, `gitkraken:gitkraken/gk-cli`, `duploctl:duplocloud/duploctl`, the live tag from `curl -fsSLI --retry 3 --max-time 30 -o /dev/null -w '%{url_effective}' https://github.com/<repo>/releases/latest` (minus leading `v`) equals that conf's `RESOLVED_VERSION` and `RESOLVED_FROM` = `redirect`; gitlab's live tag from the permalink URL used in `src/gitlab/install.sh` parsed with `sed` (no jq on debian:13). Print `live=<x> resolved=<y>` before each comparison.
- [ ] Add nightly job `latest` and list it in `report.needs`.
- [ ] Verify: `scripts/test --lint` → ok; `scripts/test --global --scenario live_` locally → `Passed:      'live_latest_versions'`.
- [ ] Commit: `feat: record resolved tool versions; validate pinned versions`
- [ ] **CI-only (controller):** `install` cells for github/gitkraken/gitlab/duploctl green on both images; `scenarios (gitlab)` shows `with_version`; dispatch `nightly.yml` and confirm `latest` green.

### Task 8: Kubernetes behavior tests with a fake `duploctl`

**Files:**
- Create: `test/kubernetes/fakes/recorder.sh` (copy of `test/_fakes/recorder.sh`), symlink `test/kubernetes/fakes/bin/duploctl -> ../recorder.sh`, `test/kubernetes/fakes/responses-fail/duploctl/jit.rc` (content `1`), `test/kubernetes/interactive_no_tty.sh`
- Modify: `test/kubernetes/scenarios.json`, `test/kubernetes/test.sh`, `test/kubernetes/with_admin.sh`, `test/kubernetes/with_tenant.sh`, `test/kubernetes/jit_disabled.sh`

**Interfaces:**
- Consumes: recorder contract (Task 1). Pattern every fake-based test uses: `home="$(mktemp -d)"`; `export FAKE_LOG="$home/calls.jsonl" FAKE_RESPONSES="$PWD/fakes/responses"`; run the installed hook with `env HOME="$home" _REMOTE_USER_HOME="$home" PATH="$PWD/fakes/bin:$PATH"`; select calls with `jq -c -s 'map(select(.cli=="duploctl" and .argv[0]=="jit"))'`.

- [ ] Scenarios (all image `mcr.microsoft.com/devcontainers/base:ubuntu-24.04`): `jit_disabled` `{"jit": false}`; `with_admin` `{"jitAdmin": true, "plan": "p1", "tenant": "t1"}`; `with_tenant` `{"tenant": "test-tenant"}`; `interactive_no_tty` `{"jitInteractive": true}`.
- [ ] Tests (write, run red against a mutated expectation, then green):
  - `with_admin`: on-create rc 0; jit calls = `[["jit","update_kubeconfig","--admin","--plan","p1","--tenant","t1"]]`; with `DUPLO_PLAN=envp DUPLO_TENANT=envt` → `[["jit","update_kubeconfig","--admin","--plan","envp","--tenant","envt"]]`; with `FAKE_RESPONSES="$PWD/fakes/responses-fail"` → rc 0 and output contains `Warning: duploctl failed (exit code 1)`; `$home/.kube` is a directory.
  - `with_tenant`: jit calls = `[["jit","update_kubeconfig","--tenant","test-tenant"]]`; on-create with the default `PATH` (no duploctl in this scenario) → rc 0, output contains `Warning: duploctl not found`.
  - `interactive_no_tty`: jit calls = `[["jit","update_kubeconfig"]]`; output contains `Interactive mode requested but terminal is not interactive`.
  - `jit_disabled`: `$FAKE_LOG` absent or empty after on-create; output contains `JIT authentication disabled`; `kubectl version --client` rc 0.
  - `test.sh` (L2, both images, no jq): drop the conf-echo and script-exists checks; keep `kubectl version --client`; replace the `3[3-9]` regex with a `sort -V` floor: `v` from `kubectl version --client -o json` via `sed -n 's/.*"gitVersion": *"v\([0-9.]*\)".*/\1/p'`, print it, assert `printf '%s\n' 1.33.0 "$v" | sort -V | head -1` = `1.33.0`; on-create rc 0 with real PATH.
- [ ] If any test exposes a defect in `src/kubernetes/`, fix it and bump kubernetes to `1.0.4`; otherwise no bump.
- [ ] Verify: `scripts/test --lint` → ok (recorder-copy passes); `scripts/test --fast kubernetes` locally → 4 scenarios reported.
- [ ] Commit: `test(kubernetes): assert duploctl JIT arguments with a fake duploctl`
- [ ] **CI-only (controller):** `scenarios (kubernetes)` green with 4 scenarios; `install (kubernetes, *)` green.

### Task 9: aws-cli warns and continues; JIT behavior tests

**Files:**
- Modify: `src/aws-cli/scripts/configure-aws-jit.sh`, `src/aws-cli/devcontainer-feature.json` (`1.0.14`), `src/aws-cli/NOTES.md` (missing-credentials behavior), `test/aws-cli/test.sh`, `test/_global/scenarios.json` (`compose_jit_offline` aws-cli → `{"jit": true}`), `test/_global/compose_jit_offline.sh`
- Create: `test/aws-cli/scenarios.json`, `test/aws-cli/jit_admin.sh`, `test/aws-cli/jit_interactive_no_tty.sh`, `test/aws-cli/jit_disabled.sh`, `test/aws-cli/fakes/recorder.sh`, `test/aws-cli/fakes/bin/duploctl -> ../recorder.sh`, `test/aws-cli/fakes/responses-fail/duploctl/jit.rc` (`1`)

**Interfaces:**
- Produces `configure-aws-jit.sh` behavior: sources `/usr/local/etc/aws-cli-feature.conf` itself when present (today `JITADMIN`/`JITINTERACTIVE` are sourced but not exported by on-create, so they never reach this child script); profile `${AWS_PROFILE:-default}`; argv `jit update_aws_config <profile> [--admin] [--interactive]`, where `--interactive` is added only when `[ -t 0 ] && [ -t 1 ]`, else prints `Warning: Interactive mode requested but terminal is not interactive.` and `Skipping --interactive flag.`; duploctl missing → `Warning: duploctl not found; skipping AWS JIT configuration.` + `Install the duploctl feature, then run: duploctl jit update_aws_config <profile>` and exit 0; duploctl failing → `Warning: duploctl jit update_aws_config failed (exit code <n>); skipping.` + `Sign in later with: duploctl jit update_aws_config <profile>` and exit 0.

- [ ] Scenarios (base:ubuntu-24.04): `jit_admin` `{"jit": true, "jitAdmin": true}`; `jit_interactive_no_tty` `{"jit": true, "jitInteractive": true}`; `jit_disabled` `{"jit": false}`. (Creation itself proves "no duploctl installed" no longer fails `up`.)
- [ ] Write tests first (red today: argv lacks `--admin`, missing duploctl exits 1 → creation of `jit_admin` fails):
  - `jit_admin`: with `AWS_PROFILE=ci-profile AWS_CONFIG_FILE="$home/aws-config" FAKE_ENV_KEYS=AWS_CONFIG_FILE` → on-create rc 0; jit calls = `[["jit","update_aws_config","ci-profile","--admin"]]`; that call's `.env.AWS_CONFIG_FILE` = `$home/aws-config`; without `AWS_PROFILE` → argv[2] = `default`; with `responses-fail` → rc 0, output contains `Sign in later with: duploctl jit update_aws_config`; default PATH → rc 0, output contains `Warning: duploctl not found`; run on-create twice → `grep -c 'Duplocloud AWS CLI Feature' "$home/.bashrc"` = `1`.
  - `jit_interactive_no_tty`: jit calls = `[["jit","update_aws_config","default"]]`; output contains `Interactive mode requested but terminal is not interactive`.
  - `jit_disabled`: no jit calls; `$home/.bashrc` contains `aws-cli-helpers.sh` exactly once.
  - `test.sh`: drop the existence checks the scenarios now cover; keep alias file, helpers-in-rc checks.
- [ ] Implement the fix; bump to `1.0.14`; NOTES.md gets a short "Without credentials" paragraph (warns, prints the sign-in command, never fails creation).
- [ ] Flip `compose_jit_offline` to aws-cli `{"jit": true}` and add `check "aws-cli on-create exits 0 without credentials" env HOME="$home" _REMOTE_USER_HOME="$home" bash /usr/local/share/aws-cli-on-create.sh`.
- [ ] Verify: `scripts/test --lint` → ok; `scripts/test --fast aws-cli` locally → 3 scenarios reported.
- [ ] Commit: `fix(aws-cli): JIT warns and continues without credentials; honor jitAdmin`
- [ ] **CI-only (controller):** `scenarios (aws-cli)`, `install (aws-cli, *)`, `global` green.

### Task 10: onepassword-cli behavior tests with a fake `op`

**Files:**
- Modify: `src/onepassword-cli/on-create.sh`, `src/onepassword-cli/devcontainer-feature.json` (`1.1.6`), `test/onepassword-cli/scenarios.json`, `test/onepassword-cli/default_noninteractive.sh`, `test/onepassword-cli/interactive_enabled.sh`, `test/onepassword-cli/disabled.sh`, `test/onepassword-cli/test.sh`
- Create: `test/onepassword-cli/ssh_service_account.sh`, `test/onepassword-cli/expected/ssh_config`, `test/onepassword-cli/fakes/recorder.sh`, `test/onepassword-cli/fakes/bin/op -> ../recorder.sh`

**Interfaces:**
- Consumes: recorder `--key` to name response files built at test time in `mktemp -d` (never commit key material; keys come from `ssh-keygen -q -t ed25519 -N '' -C ci -f "$tmp/k"`).
- Produces `test/onepassword-cli/expected/ssh_config` (exact, leading blank line):
  ```text

  Host git.example.com
      HostName git.example.com
      Port 2222
      User git
      IdentityFile ~/.ssh/deploy-key
      IdentitiesOnly yes
  ```

- [ ] New scenario `ssh_service_account` (base:ubuntu-24.04, `{"autoSsh": true, "vault": "ci-vault"}`). Responses for `op`: `item list --tags ssh --format json` → `[{"title":"deploy-key"}]`; `read "op://ci-vault/deploy-key/private key?ssh-format=openssh"` → private key; `read "op://ci-vault/deploy-key/public key"` → public key; `item get deploy-key` → `{"fields":[{"label":"host","value":"git.example.com"},{"label":"username","value":"git"},{"label":"port","value":"2222"}]}`; the same two reads under `op://vault-id-1/...`.
- [ ] Tests (run with `env -u SSH_AUTH_SOCK`, `OP_SERVICE_ACCOUNT_TOKEN=fake-not-a-secret`, sandbox home, fakes first on PATH):
  - rc 0; `stat -c %a "$home/.ssh/deploy-key"` = `600`; `ssh-keygen -y -f "$home/.ssh/deploy-key" | cut -d' ' -f1,2` equals `cut -d' ' -f1,2 "$home/.ssh/deploy-key.pub"`; `diff test/onepassword-cli/expected/ssh_config "$home/.ssh/config"` empty; the `op read` argv use `op://ci-vault/`; the `item get` argv contain `--vault ci-vault`.
  - Precedence: with `OP_VAULT=vault-id-1` (fresh home) → reads use `op://vault-id-1/` and `--vault vault-id-1`.
  - Second run in the same home: no `read` calls; `grep -c '^export OP_FORMAT=' "$home/.bashrc"` = `1` (same for `.zshrc`).
  - `default_noninteractive` (no vault): with the token set → rc 0 and output contains `Warning: No vault configured!` (red today: `configure_vault` returns 1 under `set -e`); without the token → rc 0, output contains `No 1Password authentication available`, fake log empty.
  - `interactive_enabled`: `timeout 20` on-create rc 0; output contains `Non-interactive terminal detected`; fake log empty. Drop its config-echo checks.
  - `disabled`: add `check "zsh rc untouched when disabled" test ! -e "$home/.zshrc"` next to the `.bashrc` check.
- [ ] Fix `src/onepassword-cli/on-create.sh`: the main block calls `configure_vault || true` and `configure_auto_ssh || echo "Warning: SSH key setup incomplete; re-run bash /usr/local/share/onepassword-on-create.sh after fixing the 1Password settings."`; re-indent the `OP_ENABLED` block (lines 16–19) to 2 spaces. Bump to `1.1.6`.
- [ ] Verify: `scripts/test --lint` → ok; `scripts/test --fast onepassword-cli` → 4 scenarios reported.
- [ ] Commit: `fix(onepassword-cli): never fail creation on missing vault; test SSH key setup with a fake op`
- [ ] **CI-only (controller):** `scenarios (onepassword-cli)` green (first green since 2026-05-11).

### Task 11: openvpn and gitlab behavior tests

**Files:**
- Create: `test/openvpn/autoconnect.sh`, `test/openvpn/fakes/recorder.sh`, `test/openvpn/fakes/bin/openvpn -> ../recorder.sh`, `test/gitlab/fakes/recorder.sh`, `test/gitlab/fakes/bin/glab -> ../recorder.sh`
- Modify: `test/openvpn/scenarios.json`, `test/openvpn/install-only.sh`, `test/gitlab/test.sh`, `test/gitlab/self_hosted.sh`

**Interfaces:** consumes the recorder; no new producers.

- [ ] openvpn scenario `autoconnect` (base:ubuntu-24.04, `{}`): on-create with `OPENVPN_CONFIG=$'client\nremote vpn.example.com 1194' OPENVPN_AUTH=$'ci-user\nci-pass' XDG_CONFIG_HOME=` and sandbox home → `$home/.config/openvpn/vpnconfig.ovpn` and `auth.txt` content equal the inputs; post-start via `sudo env PATH="$PWD/fakes/bin:$PATH" FAKE_LOG="$FAKE_LOG" HOME="$home" XDG_CONFIG_HOME= bash /usr/local/share/openvpn-post-start.sh` (root, so no inner sudo resets PATH); poll up to 10 s for a log line; argv = `["--config","vpnconfig.ovpn","--log","openvpn.log","--auth-user-pass","auth.txt"]`.
- [ ] openvpn `install-only`: post-start with fakes → fake log empty, output contains `autoConnect is disabled`.
- [ ] gitlab `test.sh` (L2, no jq): on-create with fakes on PATH → rc 0, output contains `nothing to configure`, fake log absent or empty.
- [ ] gitlab `self_hosted.sh`: stop re-running on-create; assert the up-time hook's effect: `glab config get host --global` = `gitlab.example.com` (print the actual value).
- [ ] No `src/` change expected; if a defect appears, fix it with the bump in Delivery's conditional row.
- [ ] Verify: `scripts/test --lint` → ok; `scripts/test --fast openvpn` → 3 scenarios.
- [ ] Commit: `test(openvpn, gitlab): assert hook behavior with fake CLIs`
- [ ] **CI-only (controller):** `scenarios (openvpn)`, `scenarios (gitlab)`, `install (gitlab, *)` green.

### Task 12: AI composition (L4) with the canary rule

**Files:**
- Create: `test/_global/compose_ai_declarations.sh`, `test/_global/fakes/fake-claude.js`, `test/_global/fakes/fake-codex.js`, `test/_global/fakes/fake-agy.js` (byte copies from `src/ai/scripts/duplo-ai/test/`), `test/_global/fakes/bin/claude`, `test/_global/fakes/bin/codex`, `test/_global/fakes/bin/agy`, `test/_global/expected/claude.json`, `test/_global/expected/codex.json`, `test/_global/expected/antigravity.json`, `test/_global/expected/claude.pruned.json`, `test/_global/expected/codex.pruned.json`, `test/_global/expected/antigravity.pruned.json`
- Modify: `test/_global/scenarios.json`

**Interfaces:**
- Consumes: `DUPLO_AI_ROOT`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `HOME`; fake env `FAKE_CLAUDE_HOME`, `FAKE_CODEX_HOME`, `FAKE_AGY_HOME` (each holding `state.json` and `argv.log`).
- Produces `fakes/bin/<agent>`: `#!/usr/bin/env bash` + `exec node "$(dirname "$0")/../fake-<agent>.js" "$@"`.
- Produces `expected/<agent>.json` = `{"plugins":[sorted ids],"mcp":[sorted names]}`, compared with `jq -S` to a projection of each fake's state (projection written per fake after reading its header comment).

- [ ] Scenario `compose_ai_declarations`: image `mcr.microsoft.com/devcontainers/python:3-3.13` (pip path, so duploctl declares), features `"ai": {}`, `"atlassian": {}`, `"gitlab": {"host": "gitlab.example.com"}`, `"github": {}`, `"duploctl": {}`, `"gitkraken": {}` and no agent feature; `"remoteEnv": {"MCP_GITHUB_TOKEN": "canary-leg8-7f3a"}`.
- [ ] Expected sets, derived from the rule in `src/ai/NOTES.md` ("Rule, per agent"). If the first green run disagrees, stop and report the diff; do not edit expectations to match output.

  | Agent | plugins | mcp (first sync) | mcp after removing `gitlab.json` |
  |---|---|---|---|
  | claude | atlassian, gitkraken (marketplace `anthropics/claude-plugins-official`) | duploctl, github, gitlab, my-own | duploctl, github, my-own |
  | codex | none | atlassian, duploctl, github, gitkraken, gitlab | atlassian, duploctl, github, gitkraken |
  | antigravity | `https://github.com/atlassian/atlassian-mcp-server` | atlassian, duploctl, gitkraken, gitlab (github skipped: no `${VAR}` expansion) | atlassian, duploctl, gitkraken |

- [ ] Test script: copy `/usr/local/share/duplocloud/.` to `$s/root`; seed the claude fake state with a hand-added MCP server `my-own`; run `duplo-ai sync` with `DUPLO_AI_ROOT="$s/root" HOME="$s/home" CLAUDE_CONFIG_DIR="$s/home/.claude" CODEX_HOME="$s/home/.codex"` and fakes first on PATH. Checks:
  - (a) sync rc 0; per agent, projection equals `expected/<agent>.json`.
  - (b) canary: `! grep -rqs canary-leg8-7f3a "$s"`; `grep -rqsF '${MCP_GITHUB_TOKEN}' "$s/claude"` succeeds.
  - (c) delete `$s/root/ai.d/gitlab.json`, sync again rc 0; projections equal `expected/<agent>.pruned.json` (`my-own` survives).
  - (d) idempotency: a third sync records no new install/add/remove argv in any fake's `argv.log`.
- [ ] Red-then-green: run once with `expected/claude.json` missing `gitlab` → fails; restore.
- [ ] Verify: `scripts/test --lint` → ok (`agent-fake-copy` passes); `scripts/test --global --scenario compose_ai` locally → `Passed:      'compose_ai_declarations'`.
- [ ] Commit: `test: compose AI declarations end to end with fake agents and a secret canary`
- [ ] **CI-only (controller):** `global` green with both `compose_` scenarios.

### Task 13: L5 contract scenarios and in-installer retries

**Files:**
- Modify: `src/ai-claude/install.sh`, `src/ai-gemini/install.sh`, `src/ai-codex/install.sh`, their `devcontainer-feature.json` (versions per Delivery); `test/ai-claude/scenarios.json`, `test/ai-codex/scenarios.json`, `test/ai-gemini/scenarios.json`
- Create: `test/ai-claude/contract_sync.sh`, `test/ai-codex/contract_sync.sh`, `test/ai-gemini/contract_sync.sh` (replaces `with_atlassian.sh`, which is deleted), `test/ai-claude/expected/duplo-ai.version`, `test/ai-codex/expected/duplo-ai.version`, `test/ai-gemini/expected/duplo-ai.version` (each `2.1.0`)
- Test: `scripts/ci/test/retry.test.sh`

**Interfaces:**
- Produces in `ai-claude` and `ai-gemini` `install.sh` (identical text): `function retry() # $1=attempts, rest=command` — runs the command up to N times, sleeping `3*attempt` seconds after each failure, printing `WARNING: attempt <i>/<n> failed (exit <rc>); retrying in <s>s` to stderr; returns the last exit code.
- Installers download to a file as the remote user, then run it, inside one `retry 3`: `su "${USER_NAME}" -c "cd ~ && curl -fsSL --retry 3 --max-time 120 -o ~/.<name>-install.sh <url> && bash ~/.<name>-install.sh; rc=\$?; rm -f ~/.<name>-install.sh; exit \$rc"` (today `curl | bash` exits 0 when curl fails, so a retry could never trigger).
- npm installs (`@openai/codex`, `@google/gemini-cli`): `npm install -g --fetch-retries 5 --fetch-retry-mintimeout 10000 --fetch-retry-maxtimeout 60000 <pkg>`.

- [ ] Write `retry.test.sh`: extract `retry` from both install scripts with `sed -n '/^function retry()/,/^}/p'`; the two extracts are identical; a command that fails twice then succeeds → rc 0 and 3 attempts; an always-failing command exiting 7 → rc 7, 3 attempts, stderr contains `attempt 1/3 failed` and `attempt 2/3 failed`. Run → FAIL; implement; run → `ok`. Bump the three agent features.
- [ ] Contract scenarios (base:ubuntu-24.04, `"remoteEnv": {"MCP_GITHUB_TOKEN": "canary-leg8-7f3a"}`), each listing local `"ai": {}`, `"atlassian": {}`, `"github": {}` plus the agent feature:
  - all: `duplo-ai --version` equals `cat expected/duplo-ai.version` (print both); a second `duplo-ai sync <agent>` prints `up to date`.
  - `ai-claude/contract_sync`: `claude plugin list --json` contains id `atlassian@claude-plugins-official`; `claude mcp get github` rc 0 and output contains `api.githubcopilot.com`; `! grep -rqs canary-leg8-7f3a "$HOME/.claude" "$HOME/.claude.json"`.
  - `ai-codex/contract_sync`: `codex mcp list --json` contains `atlassian` and `github`; `! grep -rqs canary-leg8-7f3a "$HOME/.codex"`.
  - `ai-gemini/contract_sync`: `agy plugin list --json` contains an entry named `atlassian`; `jq -e '.mcpServers.atlassian.serverUrl == "https://mcp.atlassian.com/v2/mcp"' "$HOME/.gemini/config/mcp_config.json"`; `jq -e '.mcpServers.github == null'` on the same file; canary absent from `$HOME/.gemini`.
  - Confirm each read command against the installed CLI's `--help` in the CI log before relying on it; if a command differs, use the CLI's actual read command and say so in the commit body.
- [ ] Verify: `scripts/test --lint` → ok (`duplo-ai-version` passes).
- [ ] Commit: `feat(ai-*): retry vendor installers; add agent contract scenarios`
- [ ] **CI-only (controller):** `scenarios (ai-claude|ai-codex|ai-gemini)` green. In each `contract_sync` build log, confirm the local `ai` feature installs after `ghcr.io/duplocloud/devcontainers/ai:2` (the CLI lists features in install order). If the ghcr copy installs last, stop: the `duplo-ai --version` check cannot tell the two apart until `ai` bumps, and the spec's test-only `dependsOn` rewrite needs a controller ruling before any code.

### Task 14: Release gate, PR template and docs

**Files:**
- Create: `scripts/ci/release-gate`, `.github/pull_request_template.md`
- Modify: `.github/workflows/release.yml`, `CONTRIBUTING.md`, `AGENTS.md`, `.github/prompts/new-feature.prompt.md`, `.github/agents/devcontainer.agent.md`
- Test: `scripts/ci/test/release-gate.test.sh`

**Interfaces:**
- Produces `scripts/ci/release-gate <sha>`: `gh run list --workflow test.yml --commit <sha> --event push --json databaseId,status,conclusion --limit 1`; exit 0 with `release-gate: test.yml run <id> passed for <sha>` only when `status` is `completed` and `conclusion` is `success`; else exit 1 with `release-gate: no test.yml push run for <sha>`, `release-gate: test.yml run <id> is <status>` or `release-gate: test.yml run <id> concluded <conclusion>`.
- Produces `release.yml` job `gate` (ubuntu-24.04, `permissions: actions: read, contents: read`, `GH_TOKEN: ${{ github.token }}`) running `scripts/ci/release-gate "$GITHUB_SHA"`; `deploy` gets `needs: gate`.

- [ ] Write `release-gate.test.sh` with the recorder as `gh` (`run_list.out`): `[{"databaseId":5,"status":"completed","conclusion":"success"}]` → rc 0; `[]` → rc 1 `no test.yml push run`; `status":"in_progress"` → rc 1 `is in_progress`; `conclusion":"failure"` → rc 1 `concluded failure`; the recorded argv contains `--event push` and `--commit <sha>`. Run → FAIL; implement; run → `ok`.
- [ ] `release.yml`: add `gate`; update the docs-PR comment to say the dispatch gets `ci` reported.
- [ ] `.github/pull_request_template.md`: checklist with `- [ ] Every new or rewritten check was seen failing before it passed (red-then-green)`, `- [ ] Changed features bump their version (docs-only and test-only changes do not)`, `- [ ] If auth wiring or AI features changed: the manual checklist in CONTRIBUTING.md was run`.
- [ ] `CONTRIBUTING.md` "Tests" (about 15 lines): the `scripts/test` command table; the header/tail rule; the fakes pattern (`test/<id>/fakes/` copy of `test/_fakes/recorder.sh`, lint-enforced); red-then-green; CI shape (`ci` is the only required check; `nightly.yml` opens `ci-nightly` issues; Release refuses a commit whose `main` run is not green). Add "Manual checks before a Release" (L7): kubernetes JIT against a real DuploCloud host (`kubectl config current-context` names the tenant); aws-cli JIT (`aws sts get-caller-identity`); onepassword-cli `autoSsh` with a real vault (key mode 600, `ssh -T` to the host); `gh auth status` and Copilot when `installCopilot`; agent sign-in to the Atlassian, GitLab and GitHub MCP servers in Claude, Codex and Antigravity. Update the ruleset sentence to `ci`.
- [ ] `AGENTS.md`: "Running Feature Tests" uses `scripts/test` (keep the DooD caveat); Project Layout lists `scripts/`, `test/_global/`, `test/_fakes/`, and workflows `test.yml`, `nightly.yml`, `release.yml`; Branch Protection says the single required check is `ci` (strict); Releasing step 5 says `ci`, and a new line says Release refuses unless the `main` push run passed; in Documentation Policies delete "This replaces the old rule of no References section in NOTES.md:" so the sentence starts at "Every feature NOTES.md ends with...".
- [ ] `new-feature.prompt.md`: test template uses the 7-line header and `_DONE=1; reportResults`; run command `scripts/test <feature-name>`. `devcontainer.agent.md`: one line pointing to `scripts/test` and the header rule.
- [ ] Verify: `scripts/test --lint` → ok; `grep -rn 'test-global' AGENTS.md CONTRIBUTING.md .github/` → no matches.
- [ ] Commit: `ci: gate Release on a green main run; document the test strategy`

---

## Deferred findings triage

Ledger: `.superpowers/sdd/2026-12-01-devcontainers-revival/progress.md`. 46 items: 23 into tasks, 23 won't fix.

**Into tasks**

| Ledger item | Task |
|---|---|
| T1 `disabled.sh` checks only `.bashrc` | 10 |
| T1 `OP_ENABLED` block keeps 4-space indent | 10 |
| T2 pinned version not validated before download | 7 |
| T3 gitkraken `install.sh` error to stdout | 7 |
| T3 `^v?[0-9]+\.[0-9]+` has no end anchor | 7 |
| T3 kubernetes regex `3[3-9]` breaks at 1.40 | 8 |
| T3 gitkraken "gk command works" runs git's `--version` | 6 |
| T3 `binary_latest.sh` arch default, leftover mktemp, live download | 7 (download removed) |
| T7 `unit` not part of the required check | 3 (`ci` aggregates `unit`) |
| T11 `with_ai.sh` weak duplo-ai check | 6 |
| T12 no gitlab pinned-version test | 7 |
| T12 no test of on-create no-op on gitlab.com | 11 |
| T12 `self_hosted` re-runs on-create by hand | 11 |
| T12 mktemp 0700 apt `_apt` warning | 7 |
| T12 backslash case is `'a\\b'` | 6 |
| T8 `! npm list -g` passes without npm | 6 |
| Note for Leg 8: CLIs reading stdin truncate tests | 5 (`exec </dev/null` header) |
| T13 `with_atlassian` grep spacing | 13 (rewritten as `contract_sync` with `jq`) |
| T13 node checks without `</dev/null` | 5 |
| FINDING DooD truncation / TMPDIR | 2 (`scripts/test` DooD + zero-test guard), Global Constraints |
| T14 duploctl `ai_disabled` import check weak | 6 |
| T14 duploctl `test.sh:8` redundant probe | 6 |
| T15 AGENTS.md changelog-narration sentence | 14 |

**Won't fix (with reason)**

| Ledger item | Reason |
|---|---|
| T1 default onepassword test not run after a comment amend | Process note; CI now runs `test.sh` for every onepassword change (Task 3). |
| T4 devcontainers dependabot ecosystem unverified | Not a code defect; visible only in GitHub's Dependabot UI. Task 2 adds `npm` to the same file. |
| T5 onepassword booleans via `${localEnv:...}` | Owner's choice in the repo's own devcontainer. |
| T6 AGENTS.md omits `scripts/`; README list order | Already resolved (AGENTS.md Project Layout lists `scripts/`; README list is alphabetical). |
| T7 legacy pre-v1 state file treated as corrupt | No published release wrote a pre-v1 state file; no user can have one. |
| T7 owned server that now uses `${}` is pruned for non-expanding agents | Intended: an agent that cannot expand `${VAR}` must not keep that server. |
| T11 atlassian NOTES example; AGENTS table lacks atlassian | Already resolved. |
| T12 AGENTS.md lacks gitlab | Already resolved. |
| T12 host rejection message echoes raw input | It is the user's own option value in their build log, and it helps them fix it. |
| T8 ai-claude has no `version` option | A new option is a feature request, not a defect. |
| T8 lock file still `ai:latest` | Resolved by PR #29. |
| T8 `json_array` doesn't escape control chars | Option values come from the user's devcontainer.json; an invalid options file is reported by `duplo-ai` and blocks pruning. |
| T8 could use `plugin install --marketplace <source>` | Alternative design; current behavior is correct and tested. |
| T8 claude `removeMarketplace` can release ownership; `list()` fails the whole sync on a malformed entry | `duplo-ai` behavior change, not test/CI; goes into the tracking issue (Delivery). |
| T9 `locate()` name-only fallback, test nits, `json_array` | Dead code and nits; no user impact. |
| T9 `owned:false` branch, `writeConfig` `'w'`/uid, restore during OAuth wait | `duplo-ai` behavior change; tracking issue. |
| T10 ai-gemini NOTES wording; AGENTS "with skills" rows | Already resolved. |
| T13 agy self-update as root could leave root-owned files | Not observed; root runs `agy` only when root is the remote user. |
| T13 `.git/config` recognition, JSON normalization, safe-file `EEXIST`, `agy --version` creating `~/.gemini/config` | `duplo-ai`/installer behavior; fails safe; tracking issue. |
| T14 pip failure installing duplocloud-mcp aborts under `set -e` | Already resolved: `install_with_pip` falls back to the client alone. |
| T15 onepassword NOTES stray blank line | Already resolved (no double blank line remains). |
| T15 duploctl NOTES has both References and Links | Already resolved (only `## Links`). |
| Checkpoint B: claude `addMarketplace` ownership leak; M2 skip semantics; M9 QUICK timeout | `duplo-ai` behavior change; tracking issue. |

## Delivery

- One PR from `leg8/test-strategy` to `main`. The controller pushes after Task 3 (draft PR) and after each later task for the CI-only checks; the PR leaves draft when all 14 tasks are done and every `ci` run on the last push is green.
- **Controller (ruleset), after `ci` has reported on this PR:** read the ruleset with `gh api repos/duplocloud/devcontainers/rulesets` (find `default`'s id), then `gh api -X PUT repos/duplocloud/devcontainers/rulesets/<id> --input <file>` where the `required_status_checks` rule's `parameters.required_status_checks` is exactly `[{"context":"ci","integration_id":15368}]` (pinned to GitHub Actions, like today's checks) and `strict_required_status_checks_policy` stays `true`; leave every other rule unchanged. Verify with `gh api repos/duplocloud/devcontainers/rulesets/<id> --jq '.rules[] | select(.type=="required_status_checks") | .parameters'`.
- **Controller (tracking issue):** open one issue "duplo-ai: deferred minors from the revival" listing the four "tracking issue" rows above.
- No release. Kelly decides when to run Release; it now refuses unless the merge commit's `test.yml` push run is green.
- PR description records this PR's runner-minutes (all-features case) and states the one-feature target (about 7 jobs, 10–15 runner-minutes) to check on the next single-feature PR.
- Version bumps (patch, once each): `github` 2.0.0 → 2.0.1, `gitkraken` 1.2.0 → 1.2.1, `gitlab` 1.0.0 → 1.0.1 (includes an `apt-get update` before the glab .deb install, found by Task 7's `live_` scenario), `duploctl` 1.1.0 → 1.1.1 (Task 7); `aws-cli` 1.0.13 → 1.0.14 (Task 9); `terraform` 1.0.8 → 1.0.9 (Task 5, shellcheck fix); `gcloud-cli` 1.0.7 → 1.0.8 (rc-file duplication found by Task 6's idempotency check); `onepassword-cli` 1.1.5 → 1.1.6 (Task 10); `ai-claude`, `ai-codex`, `ai-gemini` 2.0.0 → 2.0.1 (Task 13). Conditional, only if a task's test exposes a defect that needs a `src/` fix: `kubernetes` 1.0.3 → 1.0.4 (Task 8), `openvpn` 1.0.1 → 1.0.2 (Task 11), or any feature with a shellcheck error-level fix in Task 5. `ai`, `atlassian`, `direnv`, `git`: no bump (test-only changes).
