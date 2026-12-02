# DuploCloud Devcontainers: Test & CI Strategy (Leg 8): Design

- **Date:** 2026-12-01
- **Owner:** Kelly Ferrone
- **Status:** Draft for review
- **Parent:** `docs/superpowers/specs/2026-12-01-devcontainers-revival-design.md` (Leg 8)
- **Evidence base:** repo at `e141507` (branch `revival`), CI runs of `test.yml` from 2026-01-30 to 2026-12-01, `@devcontainers/cli` 0.91.0 source and changelog, and the web sources linked under Research.

## Why

The tests and CI do not tell us whether the features work.

- **The only required check tests nothing.** `test-global` runs `devcontainer features test --global-scenarios-only .`, and `test/_global/` does not exist. The log of job 142950850423 says `No scenario file found at '.../test/_global/scenarios.json'. Skipping...`. The job finishes in 11 s and passes. Every merge to `main` has been gated on that no-op.
- **Red is invisible.** `test-scenarios (onepassword-cli)` was red on every run of `main` from 2026-05-11 (run 25683705341) to 2026-12-01 (run 46732957109), and nobody noticed. `main` has had a green run only 4 times in its last 27 runs.
- **Several tests pass for the wrong reason.** See Findings §3.
- **The interesting paths are untested.** These are what the features exist for: JIT kubeconfig and AWS config, 1Password SSH keys, and soon plugin and MCP sync into agents. Today they are tested only for "exits without crashing when there are no credentials", and even that is sometimes forced to pass.
- **CI is slow and serialized.** One run costs about 150 runner-minutes over 89 jobs. A repo-wide concurrency group serializes every run and silently drops queued ones.
- Four new features (`atlassian`, `gitlab`, `ai-antigravity`, and `ai` v2's `duplo-ai`) are arriving now. Without a strategy they will copy the current patterns.

## Goals

1. **A required check that fails when any feature a PR touches is broken.** It also stays green when that feature works.
2. **Every credentialed code path is exercised deterministically on every relevant PR** with fakes. Real credentials are exercised on a schedule, in a workflow that fork PRs cannot reach.
3. **Assertions that cannot pass for the wrong reason.** Behavior over existence, exact over floors, no swallowed exit codes, and no silent early exit.
4. **PR feedback in minutes for the features a PR touches.** The full matrix runs on `main` and nightly.
5. **One local command** that works on a laptop, in CI, and inside this repo's Docker-outside-of-Docker devcontainer.
6. **A test design for the AI declaration and sync model** (declarations, `duplo-ai sync`, agent adapters) that never needs OAuth or an API key.

## Non-goals

- Replacing `devcontainer features test` with another harness. It is the standard the ecosystem uses, and nothing better has appeared (see Research).
- Automating OAuth sign-ins (agent `/mcp` flows, Atlassian, GitLab, Copilot). These stay on a manual release checklist.
- Testing the vendors' tools themselves (does `kubectl` work, does `claude` answer). We test *our* wiring of them.
- Windows/macOS hosts. Containers are Linux. Architecture (arm64) is in scope.

## Anti-goals (would make this a failure even if it works)

- Any secret reachable from a `pull_request` run, or any secret passed as a feature *option*. Options are persisted to `/usr/local/etc/*-feature.conf` and baked into image layers.
- Test-only hooks in shipped feature code beyond plain env overrides that already exist (e.g. `DUPLO_AI_ROOT`). Fakes go on `PATH` from the test folder. Features don't grow `if TEST_MODE`.
- `continue-on-error` on test jobs. devcontainers/features and devcontainers-extra both do this (see Research), and it is exactly how red hides.
- A required check that can sit "pending" forever because a path filter skipped its workflow.
- Retrying whole tests to get green. Retries are allowed only on individual network fetches (`curl --retry`).

## Constraints

- **Harness:** `@devcontainers/cli` `features test`. Verified in the 0.91.0 bundle:
  - Each test script runs via `devcontainer exec` as the image's `remoteUser`. The exit code is the only signal; `check` and `reportResults` merely set it.
  - Lifecycle hooks (`onCreateCommand`, `postStartCommand`) run during `up`, before the test script.
  - The whole `test/<id>/` folder is copied into the workspace before the script runs, so fakes and fixtures placed there are available to the test script. They are *not* available at `onCreate` time.
  - A folder `test/<id>/<scenario>/` is copied into the scenario's `.devcontainer/` before build, so a scenario can carry a Dockerfile or a local test-only feature.
  - Scenario feature keys containing `/` are used verbatim.
  - `ncp` copies symlinks as symlinks, so only links inside the copied folder survive.
  - `duplicate.sh` (idempotency) runs only if present. None exists today.
- **`dependsOn` resolves from ghcr, not `src/`.** `ai-claude` depending on `ghcr.io/duplocloud/devcontainers/ai:2` tests against the *published* `ai`, even when the PR changes `src/ai`. Listing local `"ai": {}` in a scenario installs it as a separate feature.
- **Fork PRs** need approval (repo policy `all_external_contributors`) and never get secrets. The repo is **public**. From **2026-12-02**, `pull_request_target` is blocked by default in public repos.
- **Ruleset `default`:** required check `test-global` (strict), 1 non-author approval, signed commits, no bypass. Changing the required check is an admin action (Kelly).
- **Lifecycle ordering** (from the parent spec): all `install.sh` run before any `onCreateCommand`. Declarations exist when agents sync.
- **DooD:** inside this repo's devcontainer the Docker daemon sees host paths. Bind-mount sources must exist on the host, which is why `TMPDIR` must point under `$LOCAL_WORKSPACE_FOLDER`.
- **Public-repo scheduled workflows** are disabled after 60 days without repo activity. This repo has had 6-month gaps.

## Findings (what is wrong today)

### 1. CI structure (`.github/workflows/test.yml` at `e141507`)

| # | Finding | Evidence |
|---|---|---|
| 1.1 | The required `test-global` runs zero tests | No `test/_global/`. The job 142950850423 log shows "No scenario file found … Skipping". Duration 11 s. |
| 1.2 | 4 of 13 `test-scenarios` jobs are no-ops: `aws-cli`, `gcloud-cli`, `git`, `terraform` have no `scenarios.json` | Run 46732957109: 5–8 s each, log "No scenario file found … Skipping" |
| 1.3 | `concurrency: group: ${{ github.workflow }}` with `cancel-in-progress: false` serializes every run repo-wide. GitHub keeps only one pending run per group, so a newer queued run **cancels** the older pending one. | The merge of PR #24 to `main` was cancelled after 0 min (46732837883), so that `main` commit was never tested. Docs PR runs were cancelled the same way (22461027756, 22458611502, 21521407474). |
| 1.4 | `nodejs/devcontainer:nightly` is 56% of CI cost | Run 46732957109: 84 of 149 runner-min. That image averages 336 s per job; the other four images average 46–59 s. |
| 1.5 | The full matrix runs on every PR regardless of what changed | 89 jobs per run, about 150 runner-min (runs 46732957109, 46732153097, 46724141521) |
| 1.6 | No `timeout-minutes`, so a hung interactive prompt burns the 6 h default | test.yml has none. `onepassword-cli` needed a `timeout --foreground` fix in 1.1.4 because it hangs on stdin. |
| 1.7 | The feature lists are hand-maintained twice and have already drifted | test.yml `test-autogenerated` and `test-scenarios` lists. The scenario list includes features with no scenarios. |
| 1.8 | The CLI is unpinned (`npm install -g @devcontainers/cli`), so local and CI versions can differ silently | test.yml install steps |
| 1.9 | No top-level `permissions:` block; `GITHUB_TOKEN` gets default scope | test.yml |
| 1.10 | Release publishes regardless of test state | `release.yml` has no dependency on a green `main`. It shipped while onepassword-cli was red. |
| 1.11 | Floating base tags (`debian:latest`, `ubuntu:latest`, `nightly`) mean upstream releases break unrelated PRs | test.yml matrix |
| 1.12 | The new `unit` job uses Node 24 only, but `ai` v2's floor is Node 22 | test.yml `unit` job, `src/ai` NOTES |

### 2. CI history

- Of `main`'s 27 `test.yml` runs between 2026-01-30 and 2026-12-01: 4 success, 21 failure, 2 cancelled (`gh run list -w test.yml -L 40`). `main` is red by default, so red carries no information.
  - `aws-cli` failed on all 5 images from 2026-04-20 to 2026-05-11 (runs 24690883343, 24852317391, 25683705341).
  - `onepassword-cli` scenarios have failed from 2026-05-11 to now (25683705341 → 46732957109).
  - Most of those runs are non-merge pushes ("some fix", "ensure aws cli cache"), so commits appear to have gone straight to `main`, before the ruleset, with nothing gating them.
- The `ai` autogenerated failure on `python:3` (run 46732153097, job 142946171512) prints only `duplo-skills download + checksum check failed`. The test discarded the HTTP status (`test/ai/test.sh` at `92cb731`, lines 42–52), so the rate-limit cause can only be inferred. **Failures must say why.**
- Wall time is about 9 min per run, but serialization (1.3) turns a burst of PRs into a queue.

### 3. Assertions that pass for the wrong reason

| File:line | Problem |
|---|---|
| `test/onepassword-cli/default_noninteractive.sh:28` | `timeout 5 … \|\| test $? -eq 124 \|\| true` always passes. |
| `test/onepassword-cli/default_noninteractive.sh:31` | `op-session-reload \|\| true` always passes. |
| `test/gcloud-cli/test.sh:18-27` | Two branches turn "gcloud can't run" into `exit 0`. |
| `test/ai/with_node_feature.sh:32-37` | The "Node came from the node feature" check only `echo`s and can never fail. |
| `test/gitkraken/test.sh:16` | `gk --version` is passed through to `git`, so it checks git's version. Vacuous. |
| `test/gitkraken/test.sh:19`, `test/github/test.sh:16` | The version floor equals the current latest (3.1.77, 2.106.0), so it can't tell `latest` from a pin and goes stale on the next release. |
| `test/kubernetes/test.sh:13` | The regex `"minor": "3[3-9]` breaks at kubectl 1.40. |
| `test/ai/test.sh` (v2, `e141507`) | `bash -c "duplo-ai sync \| grep -q …"` with no `pipefail` passes even when `sync` exits non-zero. The same pipe pattern appears across several tests. |
| `test/kubernetes/with_admin.sh:16-17`, `with_tenant.sh:16-17` | Assert only that options were written to the conf file. Nothing checks that on-create passed `--admin`, `--plan` or `--tenant` to duploctl, which is the feature's whole job. |
| `test/github/with_copilot.sh:8`, `onepassword-cli/interactive_enabled.sh` | Assert config values only. The comments admit the behavior isn't tested. |
| Many `test -f /usr/local/share/*-on-create.sh` checks | Existence of an implementation detail, not behavior. |
| gitkraken, controller-verified | `gk` without `</dev/null` killed the test script silently and the CLI reported "Passed". Nothing guards against a script ending before `reportResults`. |

### 4. Live-network dependence (flake sources)

- `test/duploctl/binary_latest.sh:15-24` downloads the release a *second* time to byte-compare it. That is two live GitHub fetches per run.
- The v1 `test/ai/test.sh` queried `api.github.com` unauthenticated (60 requests/h per IP). It is gone in `e141507`, but nothing stops it coming back.
- Every install downloads from vendors. That is inherent and accepted; the *assertions* should not add more fetches.

### 5. Credentialed paths are untested

| Feature | Path that needs creds | Today |
|---|---|---|
| kubernetes | `duploctl jit update_kubeconfig [--admin --plan --tenant --interactive]` (`src/kubernetes/on-create.sh:59-100`) | Only conf values |
| aws-cli | `duploctl jit update_aws_config` (`src/aws-cli/scripts/configure-aws-jit.sh`) | Untested. It also **exits 1** when duploctl is missing or fails (lines 19, 46), which with `set -e` in `on-create.sh:17` fails container creation. kubernetes only warns in the same situation. A fake would have surfaced the inconsistency. |
| onepassword-cli | Four auth methods, vault resolution, SSH key materialization, host config, tag search (`src/onepassword-cli/on-create.sh`, 482 lines) | Only "exits safely without auth", and that check is forced to pass (§3) |
| github | `gh` auth, Copilot | Config only |
| ai-* v2, atlassian, gitlab, github/duploctl/gitkraken declarations | Plugin install, MCP registration, pruning, the "never write a resolved secret" rule | Unit tests with a fake adapter (`src/ai/scripts/duplo-ai/test/*.test.js`). No feature-level or cross-feature test. |

### 6. Local runs

- There is no single entry point. Contributors must know two `devcontainer features test` invocations and the DooD `TMPDIR` fix (AGENTS.md and CONTRIBUTING.md describe the fix only in prose).
- A full scenario run for one feature takes about 8 min locally. There is no documented fast path (`--filter`, `--preserve-test-containers`, a single image).

## Research

**What changed in the tooling since early 2026.** `@devcontainers/cli` went from 0.81 (2026-01) to 0.91.0 (2026-11-20). Its changelog has **no changes to `features test`** in that window. Relevant adjacent changes:

- Lockfiles became stable and on by default in 0.87.0, with `--frozen-lockfile`.
- `--oci-auth-hardening` arrived in 0.89.0.
- `--docker-arg` arrived in 0.91.0.

The test flags are the same as before: `--filter`, `--skip-*`, `--global-scenarios-only`, `--preserve-test-containers`, `--permit-randomization`, `-u`. Source: local `CHANGELOG.md` of the installed package, and `devcontainer features test --help`.

**How well-maintained collections test today:**

- **devcontainers/features** ([test-pr.yaml](https://github.com/devcontainers/features/blob/main/.github/workflows/test-pr.yaml), [test-all.yaml](https://raw.githubusercontent.com/devcontainers/features/main/.github/workflows/test-all.yaml)):
  - PRs use `dorny/paths-filter@v4` to test only changed features.
  - The autogenerated tests run on 5 *pinned* images: `ubuntu:jammy`, `debian:12`, and devcontainers `base:ubuntu`, `base:debian`, `base:noble`, with per-feature excludes.
  - Scenarios run per feature, and `test-all` runs on push to `main`.
  - There is a separate `test-pr-arm64.yaml`, and shellcheck runs via `azohra/shell-linter` at severity error.
  - All test jobs use `continue-on-error: true`, which we explicitly reject.
- **devcontainers-extra/features** ([test.yaml](https://raw.githubusercontent.com/devcontainers-extra/features/main/.github/workflows/test.yaml)):
  - It runs only scenarios (`--skip-autogenerated`) on changed features for PRs and pushes, plus a **daily scheduled run of everything**.
  - Features are binned into at most 256 matrix entries, and shellcheck runs at severity error per feature.
  - It also uses `continue-on-error`.
- [Feature authoring best practices](https://containers.dev/guide/feature-authoring-best-practices) recommend scenarios for options and multi-feature combinations, base images via scenarios or `--base-image`, and the duplicate mode for idempotency.
- Neither collection tests credentialed paths. Neither has a fakes pattern; their features mostly install toolchains. Ours mostly *wire credentials*, so this design has to go further than the references.

**GitHub Actions facts that shape the design:**

- [Concurrency `queue: max`](https://blog.github.com/changelog/2026-05-07-github-actions-concurrency-groups-now-allow-larger-queues/) (2026-05): up to 100 pending runs per group. Without it, a new pending run replaces the old one, which explains Finding 1.3.
- [Required checks skipped by path filtering stay "Pending"](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks). A *job* skipped by `if:` reports success. So filter inside the workflow and gate on an always-running aggregator job.
- [`pull_request_target` blocked by default in public repos from 2026-12-02](https://blog.github.com/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2/). Combined with [environment rules now evaluating against `GITHUB_REF`](https://github.blog/changelog/2025-11-07-actions-pull_request_target-and-environment-branch-protections-changes/), the credentialed workflow should have no PR triggers at all.
- [arm64 hosted runners are free for public repos](https://github.blog/changelog/2025-08-07-arm64-hosted-runners-for-public-repositories-are-now-generally-available/) (`ubuntu-24.04-arm`, 4 vCPU). The maintainers' own hosts are Apple Silicon Macs (the host-side workspace path, `$LOCAL_WORKSPACE_FOLDER`, is a macOS path), so arm64 is the architecture our users most likely run.
- [Scheduled workflows in public repos are disabled after 60 days of inactivity](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows), with no notification.
- Supply chain: the 2025 `tj-actions/changed-files` compromise is the standing argument for keeping change detection in a repo script rather than a third-party action, and for SHA-pinning the actions we keep. Dependabot is already configured to bump them.
- `remoteEnv` is recorded in the image's metadata label (per community guidance in the search above; the builder verifies whether `${localEnv:…}` is stored resolved). Test images are never pushed and runners are ephemeral, but do not use `--preserve-test-containers` in credentialed runs.

**Prior art in our own org:** duploctl's `test_integration.yml` already runs credentialed tests with a GitHub **environment** that holds `vars.DUPLO_HOST` and `secrets.DUPLO_TOKEN`, with `workflow_dispatch`/`workflow_call` only. Reuse the names and shape.

## Proposed strategy

> **Precedence:** where anything below conflicts with "Owner decisions" (near the end), the owner decisions win. In particular, there is no credentialed L6 tier: `test-live.yml`, `test/_live/` and `scripts/test --live` are out of scope.


### Test layers

Each layer has one job. A test belongs in the lowest layer that can catch the bug.

| Layer | What | Harness | Network | Secrets | Runs |
|---|---|---|---|---|---|
| **L0 static** | `devcontainer-feature.json` validation (existing `validate.yml`, folded in); shellcheck `--severity=error` on `src/**/*.sh` and `test/**/*.sh`; **test lint** (below); `scenarios.json` ↔ script parity; JSON golden files parse | `scripts/ci/lint` (bash + jq + shellcheck) | no | no | every PR, ~1 min |
| **L1 unit** | `duplo-ai` logic (plan, sync, state, adapters against fake executables), declaration schema validation of every feature's declaration template | `node --test` on Node 22 and 24 | no | no | PRs touching `src/ai/**` or any declaration template |
| **L2 install** | "installs with defaults and works" per base image: `test/<id>/test.sh` | `features test --skip-scenarios -i <img>` | vendor downloads only | no | changed features × PR image set |
| **L3 behavior** | option handling and lifecycle-hook behavior, with **fakes** for every credentialed CLI | `features test --skip-autogenerated`, `test/<id>/scenarios.json` | vendor downloads only | no | changed features |
| **L4 composition** | features together: tool declarations → `ai.d` → `duplo-ai sync` into fake agents; duploctl + kubernetes + aws-cli | `test/_global/scenarios.json` | vendor downloads only | no | when any feature changes; **this makes `test-global` real** |
| **L5 contract** | real agent CLIs (`claude`, `codex`, `agy`) accept the commands our adapters issue; configs land where the agents read them. No sign-in, no API key. | scenarios under `test/ai-*` tagged `contract_*` | yes (installers, marketplace git clones) | no | nightly, `main`, and PRs touching `src/ai*/**` |
| **L6 live** | real credentials: 1Password service account, DuploCloud JIT, `gh` auth | `test/_live/scenarios.json` via a separate workflow | yes | **yes, environment `live`** | weekly cron + `workflow_dispatch` on `main` + after Release |
| **L7 manual** | OAuth sign-ins (agent `/mcp`, Atlassian, GitLab, Copilot) in the dogfood devcontainer | release checklist in CONTRIBUTING.md | yes | the human's | before each Release that touches those features |

**Decision:** no bats or other shell-unit harness. Our scripts install to absolute paths (`/usr/local/etc`, `/usr/local/share`, the user's rc files). Unit-testing them on the host means mocking the filesystem layout, which is the container's job. L3 with fakes is the shell "unit" layer. The one exception is `duplo-ai`, which is real code with real unit tests.

### Fakes for external CLIs (L3/L4)

- **Canonical recorder:** `test/_fakes/recorder.sh`, about 20 lines of bash.
  - When invoked as `<name>`, it appends one JSON line `{"cli":"<name>","argv":[…]}` to `$FAKE_LOG`.
  - If `$FAKE_RESPONSES/<name>/<arg1>_<arg2>.out` exists it prints that file, and exits with the contents of the matching `.rc` (default 0).
  - It never reads stdin.
- **Per-feature copies:** each feature that needs fakes gets `test/<id>/fakes/recorder.sh` (a copy) and `test/<id>/fakes/bin/<cli> -> ../recorder.sh` (relative symlinks survive the copy because they stay inside the folder). It also gets `test/<id>/fakes/responses/…` with canned output. L0 lint asserts every `recorder.sh` copy is byte-identical to the canonical one. The CLI copies only `test/<id>/`, so a shared folder can't be referenced. Duplication plus a lint is the honest fix.
- **How a behavior test uses fakes:** the test script re-runs the lifecycle script in a sandboxed home with fakes first on `PATH`, then asserts on the recorded argv and on files written. Existing openvpn and onepassword tests already re-run on-create scripts this way.

  ```bash
  home="$(mktemp -d)"; export FAKE_LOG="${home}/calls.jsonl" FAKE_RESPONSES="$PWD/fakes/responses"
  check "on-create succeeds" env HOME="$home" _REMOTE_USER_HOME="$home" PATH="$PWD/fakes/bin:$PATH" \
    bash /usr/local/share/kubernetes-on-create.sh
  check "jit called with admin, plan, tenant" jq -e -s \
    'map(select(.cli=="duploctl"))[0].argv == ["jit","update_kubeconfig","--admin","--plan","p1","--tenant","t1"]' "$FAKE_LOG"
  ```
- **What the `up`-time run proves:** the hook that already ran during `up` (with real binaries and no creds) proves the container creates. The test asserts that separately, as "missing credentials never fail creation".

**Coverage this buys, per feature:**

- **kubernetes:** every flag combination; `jitInteractive` with no TTY drops `--interactive`; a duploctl failure warns and exits 0.
- **aws-cli:** argv to `jit update_aws_config`, honoring `AWS_PROFILE` and `AWS_CONFIG_FILE`. Also the missing-creds policy (see Open questions).
- **onepassword-cli:** a fake `op` serving canned `item list --tags ssh`, `item get`, `read op://…` and `whoami`, combined with `OP_SERVICE_ACCOUNT_TOKEN=fake-not-a-secret`. Assert the private key is written with mode 600, the public key matches it, the ssh config `Host` block is present, and the vault-ID-versus-name precedence holds. All 482 lines become testable with no account.
- **openvpn:** a fake `openvpn` for autoConnect.
- **github / gitlab / atlassian:** fake `gh`, `glab` and `acli` for any auth wiring.
- **duploctl / gitkraken:** none needed beyond the declaration tests.

### Assertion rules (enforced by L0 test lint where mechanical)

1. **Every test script starts with:**
   ```bash
   source dev-container-features-test-lib
   set -o pipefail
   exec </dev/null
   trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT
   ```
   It ends with `_DONE=1; reportResults`. This kills the "silent early exit = Passed" class and the stdin-eating class. **Lint:** the header and the tail are present.
2. **No swallowed status:** no `|| true`, `|| exit 0`, `; true` or `|| test $? -eq 124` inside a `check`. Every `bash -c` snippet with a pipe has `set -o pipefail`. **Lint:** grep.
3. **Behavior over existence.** "Script exists" checks are dropped where a behavior check runs the script. An existence check stays only when the existence *is* the contract, e.g. a CLI on `PATH` for the remote user.
4. **Exact over floors.**
   - Pinned-version scenarios assert equality with the pin.
   - For `latest`, each installing feature records what it resolved in its conf file: `RESOLVED_VERSION=…` and `RESOLVED_FROM=redirect|fallback`. Tests assert (a) the binary reports `RESOLVED_VERSION` and (b) `RESOLVED_FROM=redirect`.
   - No second download, no hardcoded "current latest". Silent fallback becomes a test failure.
   - Version comparisons use `sort -V`, never regex.
5. **Golden files for generated config.** Declarations, kubeconfig stubs, ssh config blocks and agent settings are compared with `jq -S` or `diff` against `test/<id>/expected/*`, not "exists and parses".
6. **Negative controls.** Every `<opt>: false` or disabled scenario asserts the absence of the effect *and* the presence of the rest of the install, so a scenario that failed early can't pass. Every new or rewritten check is shown failing before the fix (the red-then-green the revival plan already requires). The PR template gets a checkbox.
7. **Idempotency:** scenarios that write rc files re-run the hook and assert the block appears exactly once (`grep -c … = 1`). Add `duplicate.sh` only where install.sh has state worth checking.
8. **Diagnosable failures:** a `check` whose command can fail for several reasons prints the reason (HTTP status, the actual version, the diff) before failing.
9. **No `api.github.com` from `src/` or `test/`** (**lint**), except through `gh` with a token.

### Secrets and credentialed paths

- **`test.yml` (all PR, push and dispatch runs) has no secrets.** The `GITHUB_TOKEN` env at the current test.yml lines 76–77, and `remoteEnv GITHUB_TOKEN` in the `ai-*` scenarios (which only fed the retired skills download), are removed. Top-level `permissions: contents: read`.
- **New `test-live.yml`:**
  - **Triggers:** `schedule` (weekly; daily if cheap), `workflow_dispatch`, and `workflow_call` from `release.yml` after publishing. **No `pull_request` or `pull_request_target` triggers.**
  - **Environment `live`:** deployment branch policy `main` only, and no required reviewers (so cron isn't blocked). Holds:
    - `vars.DUPLO_HOST`
    - `secrets.DUPLO_TOKEN`: a service-user token scoped to one CI tenant, not an interactive token.
    - `secrets.OP_SERVICE_ACCOUNT_TOKEN`: a 1Password service account limited to a dedicated `devcontainers-ci` vault holding a throwaway ed25519 key tagged `ssh` plus a `host` field.
    - Optionally `secrets.GITLAB_TOKEN` and `secrets.ATLASSIAN_API_TOKEN` for CLI-auth checks, if CI accounts exist.
    - `gh` uses the job's own `GITHUB_TOKEN`.
  - **Injection:** secrets reach the container only via scenario `remoteEnv: {"X": "${localEnv:X}"}`. Never as options, never via `containerEnv` (visible in `docker inspect`), never `set -x`. Assertions redirect output (`aws sts get-caller-identity >/dev/null`) and never print key material. They compare with `ssh-keygen -y` instead.
  - **Scenarios in `test/_live/`:**
    - `jit_stack`: duploctl, kubernetes with the CI tenant, aws-cli with `jit: true`. Assert:
      - `kubectl config current-context` names the tenant;
      - `kubectl auth can-i list pods -n duploservices-<tenant>` succeeds;
      - `aws sts get-caller-identity` succeeds.
    - `onepassword_ssh`: `autoSsh: true` with the CI vault. Assert the key materialized with mode 600 and the public key matches.
    - `github_auth`: `gh auth status`.
    - `latest_versions`: for each feature with `version: latest`, `RESOLVED_VERSION` equals the live `/releases/latest` tag. This is the only place that compares against the network.
  - **On failure:** open or update one issue labelled `ci-live` (and optionally post to Slack; see Open questions). A green run closes it.
- **Never automated:** OAuth for agents, Atlassian, GitLab and Copilot, and anything needing an Anthropic, OpenAI or Google API key. These are L7: the dogfood devcontainer (`.devcontainer/devcontainer.json` already consumes `./features/*`) plus a short checklist in CONTRIBUTING.md run before Release when those features changed.
- **Locally**, maintainers can run `scripts/test --live <scenario>` with secrets from their own environment (e.g. `op run --env-file`). The script refuses to run L6 when `CI=true` and the environment isn't `live`.

### AI declarations and sync (Legs 2–7)

- **Declaration templates as files.** Each tool feature ships `src/<id>/ai.json`, a template with only documented placeholders such as `{{host}}`. install.sh renders it into `/usr/local/share/duplocloud/ai.d/<id>.json`. That gives:
  - L1: a unit test validates every `src/*/ai.json` against `duplo-ai`'s declaration schema (`lib/declarations.js`).
  - L3: each tool feature's test compares the rendered file to `test/<id>/expected/ai.json` (golden) and, for gitlab, `expected/ai.self_hosted.json`. The `ai_disabled` scenario asserts no file *and* the CLI still installed.
- **Adapters (L1):** each adapter test runs against a fake executable on `PATH` that logs argv and serves canned `list` output (already planned for Tasks 8–9). Add cases for pruning only own entries, re-running twice (idempotent), and a per-entry failure not failing the run.
- **Composition (L4), `test/_global/scenarios.json`:**
  - `ai_declarations`: features `ai` (local), `atlassian`, `gitlab` with a self-hosted `host`, `github`, `duploctl`, `gitkraken`, and **no** agent features. `remoteEnv: {"MCP_GITHUB_TOKEN": "canary-<fixed string>"}`. The test script runs `duplo-ai sync` with `test/_global/fakes/bin/{claude,codex,agy}` first on `PATH` and per-agent homes in `mktemp -d`. Assert:
    - (a) per agent, the recorded plugin installs and MCP adds equal the golden list. This proves the plugin-or-MCP rule end to end from real declarations.
    - (b) **canary rule:** `grep -r canary-` across every agent home and state file finds nothing, while `${MCP_GITHUB_TOKEN}` appears where the agent expands env vars. The spec's "never write a resolved secret" becomes a test.
    - (c) re-run with `gitlab.json` removed: gitlab entries are pruned, and a hand-added entry seeded beforehand survives.
    - (d) `duplo-ai --version` equals `src/ai/devcontainer-feature.json`'s version, which proves the *local* `ai` is under test, not ghcr's.
  - `jit_offline`: duploctl, kubernetes and aws-cli with fakes, one creation. Asserts the cross-feature `installsAfter` ordering and that missing creds don't fail creation.
- **Contract (L5):**
  - Scenarios such as `test/ai-claude/contract_sync.sh` install the *real* agent with local `ai` and the `atlassian` and `github` declarations, and let onCreate's real `duplo-ai sync` run.
  - Then they assert through the agent's own read commands (`claude mcp list` / `claude mcp get github`, `claude plugin list`; `codex mcp list`; the agy config file) that the entries exist.
  - No sign-in. The exact read commands are verified by the builder against current CLIs.
  - This is the only layer that catches "the vendor renamed a flag". It runs nightly, on `main`, and on PRs touching `src/ai*/**`.

**The `dependsOn ai:2` problem:** agent-feature scenarios always list local `"ai": {}` *and* assert (d) above. If the CLI installs both (ghcr `ai:2` via dependsOn and local `ai`), the assertion shows which won `PATH`. The builder verifies the order and, if ghcr wins, adds a CI step that rewrites the `dependsOn` ref for the test run only (documented in `scripts/test`). Until `ai:2` exists on ghcr, these scenarios are expected to fail, per Ruling 1.

### Base image matrix

| Set | Images | Why |
|---|---|---|
| **PR** (L2, changed features) | `debian:13` (root, minimal: no curl, no python) and `mcr.microsoft.com/devcontainers/base:ubuntu-24.04` (non-root `vscode`, zsh, common-utils) | Covers root vs non-root, bash-only vs zsh rc files, and minimal vs prepared. Pinned, so upstream releases don't break PRs. |
| **Image-specific cases** | as scenarios with explicit `image` | e.g. duploctl pip path on `mcr.microsoft.com/devcontainers/python:3`, duploctl binary path on `debian:13` (exists), ai with a preinstalled Node (`mcr.microsoft.com/devcontainers/javascript-node:22` or the node feature). The reason lives next to the test. |
| **main + nightly** (L2, all features) | PR set + `ubuntu:latest`, `debian:latest`, `mcr.microsoft.com/devcontainers/python:3`, and an **arm64** run of the PR set on `ubuntu-24.04-arm` | Floating tags catch upstream drift a day early, without blocking PRs. arm64 matches Apple Silicon hosts. |
| **Dropped from PRs** | `nodejs/devcontainer:nightly` | 56% of cost, a nightly tag, no stated reason. Keep in nightly only if Kelly confirms users build on it. |

Estimated PR cost for a one-feature change: lint, unit, 2 × L2, 1 × L3, L4, and the aggregator. About 7 jobs and 10–15 runner-minutes, against about 150 today. Wall time is dominated by L4.

### CI workflow changes

- **`test.yml` shape:**
  - `changes` → `lint`, `unit`, `install` (matrix), `scenarios` (matrix), `global`, `contract` (conditional) → **`ci`** (aggregator).
  - `ci` runs `if: always()`, `needs` all the others, and fails if any needed job is `failure` or `cancelled`. Skipped is fine.
  - **Ruleset requires `ci` instead of `test-global`** (Kelly, admin). No workflow-level `paths:` filters anywhere.
- **`changes` job:** `scripts/ci/changed-features` (bash + jq + git, no third-party action) prints JSON `{install:[…], scenarios:[…], global:bool, unit:bool, contract:bool}`.
  - A feature is changed if `src/<id>/**` (excluding `README.md` and `NOTES.md`) or `test/<id>/**` changed, or a local feature it lists in `dependsOn` or `installsAfter` changed.
  - Changes to `.github/workflows/**`, `scripts/**`, `test/_fakes/**` or `test/_global/**` select all features.
  - `scenarios` includes only features that have a `scenarios.json` (fixes 1.2). Feature lists are derived from `src/*/`, never hand-written (fixes 1.7).
  - Base is `origin/main` for PRs and dispatch, and the previous SHA for push. Push to `main` and `schedule` select all.
- **Concurrency:** `group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}`, with `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`. On `main`, use `queue: max` so no push goes untested (fixes 1.3).
- **`timeout-minutes`:** 20 on L2/L3, 30 on L4/L5, 45 on live.
- **Pin the CLI:** a root `package.json` (private) with `devDependencies: {"@devcontainers/cli": "0.91.0"}` and a lockfile, used by CI (`npm ci`, `npx devcontainer`) and locally. Add dependabot's `npm` ecosystem for `/`. SHA-pin third-party actions; dependabot already bumps `github-actions`.
- **`unit`:** matrix Node `22` and `24`. Glob as today.
- **`lint`:** absorbs `validate.yml` (so it sits under the aggregator), shellcheck, and test lint.
- **`nightly.yml` (or `schedule` on test.yml):** full matrix plus floating tags plus arm64 plus contract. On failure, open or update an issue `ci-nightly`.
  - Because of the 60-day rule, the release flow and dependabot keep the repo active. As a backstop, the nightly job itself checks whether `test-live.yml` is disabled (`gh api …/workflows/<id>`) and re-enables it.
- **Release gating:** `release.yml` first checks that the latest `test.yml` run for `github.sha` concluded `success` (`gh run list --commit`), and refuses to publish otherwise. It then calls `test-live.yml` after publishing.
- **Caching:** not worth it for L2/L3. Each job is a fresh VM, and image builds via the CLI can't easily use a GHA cache. Revisit only if PR wall time is over 10 min after the matrix change.

### Local developer ergonomics

One entry point, `scripts/test` (also exposed as `npm test` / `npm run test:feature -- <id>`):

```text
scripts/test                       # lint + unit + install/scenarios for features changed vs origin/main
scripts/test <id> [<id>…]          # L2 (PR images) + L3 for these features
scripts/test <id> --scenario <s>   # one scenario (--filter)
scripts/test <id> --fast           # L3 only, one image, --skip-duplicated
scripts/test --global              # L4
scripts/test <id> --keep           # --preserve-test-containers; prints the docker exec line to re-run the test script without rebuilding
scripts/test --live <scenario>     # L6 with your own env; refuses in CI
scripts/test --lint | --unit       # L0 / L1 only, no Docker
```

- **DooD quirk, handled in the script:** if `LOCAL_WORKSPACE_FOLDER` is set and differs from the repo's container path, export `TMPDIR="$LOCAL_WORKSPACE_FOLDER/<repo-relative>/.devc-tmp"` and verify that path exists inside the container, then `mkdir` it (gitignored).
  - **Recommended:** add a second bind mount to `.devcontainer/devcontainer.json`, `source=${localWorkspaceFolder},target=${localWorkspaceFolder},type=bind`, which the docker-outside-of-docker feature docs recommend. The host path then exists in the container with no manual symlink.
  - If it is missing, the script prints the one-line fix instead of failing obscurely.
- **Fast path:** L0 and L1 need no Docker and run in seconds. `--fast` plus `--keep` makes iterating on a test script take seconds after the first build. The 8-minute full run becomes a CI concern.
- **Docs:** CONTRIBUTING.md "Tests" becomes about 15 lines: the command table, the assertion rules, the fakes pattern, and the red-then-green rule. AGENTS.md gets the same rules for AI contributors, since most tests will be written by agents.

## Migration plan (ordered; each step ships and is useful alone)

1. **Make red visible.** test.yml:
   - `ci` aggregator;
   - per-ref concurrency with `queue: max` on `main`;
   - timeouts and `permissions`;
   - derive matrices from `src/*/` and `scenarios.json` presence;
   - remove the PR `GITHUB_TOKEN`;
   - fold `validate.yml` in.

   Kelly switches the ruleset's required check to `ci`. Add `test/_global/scenarios.json` with one real composition scenario (`jit_offline` without fakes: duploctl + kubernetes + aws-cli `jit: false` create together), so the old name stays meaningful during the switch. Add the nightly schedule with issue-on-failure. *No test rewrites.*
2. **Change detection and matrix.** `scripts/ci/changed-features`, PR image set, nightly and `main` full set with arm64. Drop `nodejs/devcontainer:nightly` from PRs.
3. **Harness and hygiene.**
   - Root `package.json` pinning the CLI.
   - `scripts/test`.
   - `scripts/ci/lint` (shellcheck, test lint, parity, recorder-copy identity, no `api.github.com`).
   - Apply the header and tail rule to every test.
   - Fix every §3 item.
   - Add `RESOLVED_VERSION`/`RESOLVED_FROM` to the version-resolving features and replace the floors and the duploctl double download.
   - The DooD mount in `.devcontainer`.
   - CONTRIBUTING and AGENTS.md test sections.
4. **Fakes and behavior tests** for kubernetes, aws-cli, onepassword-cli and openvpn, with golden files. Settle the missing-creds policy first (Open question 4) because it decides the aws-cli assertions.
5. **AI layers:**
   - declaration templates and schema unit test;
   - golden declaration tests in each tool feature;
   - `_global/ai_declarations` with the canary;
   - contract scenarios for claude, codex and agy.

   These slot into Legs 2–7 as they land. New features (`atlassian`, `gitlab`, `ai-antigravity`) are written to this standard from the start.
6. **Live tier:**
   - create environment `live`, the CI 1Password vault and service account, and the DuploCloud CI token (owner actions);
   - `test-live.yml` and `test/_live/`;
   - release gating and the post-release live call;
   - the L7 checklist.
7. **Prune.** Delete tests made redundant by 3–5 (existence checks, config-echo scenarios), and check the PR runtime and runner-minute targets against step 2's estimate.

Steps 1–3 don't depend on the in-flight legs and are cheap. They should land **before** Legs 4–7 add more tests (Open question 3).

## Owner decisions (Kelly, 2026-12-02)

1. **Live credentials: none.** There is no `test-live.yml` and no `live` environment. Every credentialed path (duploctl JIT, 1Password SSH keys, AWS, agent sign-in) is tested with fake CLIs that record their arguments (L3/L4). Real authentication is a manual checklist in CONTRIBUTING.md. L6 is reduced to unauthenticated checks that need no secrets (`latest` resolution, public installers), run on `main` and nightly.
2. **Images: 2 pinned images on PRs.** PRs use `mcr.microsoft.com/devcontainers/base:ubuntu-24.04` and `debian:13`, pinned. `main` and nightly use the wider set (`mcr.microsoft.com/devcontainers/python:3`, `ubuntu:latest`, `debian:latest`, plus arm64). `nodejs/devcontainer:nightly` is dropped.
3. **Ordering:** moot. Legs 4–7 shipped on 2026-12-02. Leg 8 also migrates the tests those legs added.
4. **Missing credentials at on-create: warn and continue.** No feature fails container creation for missing credentials. Each prints how to sign in later and exits 0. This means an aws-cli fix (JIT currently fails creation; patch bump) and tests that assert the warning plus exit 0.
5. **Ruleset and release gate:** approved under Kelly's earlier "make the necessary changes to the ruleset and checks". `ci` replaces `test-global` and `unit` as the single required check, and Release refuses to publish a commit whose `test.yml` run on `main` isn't green.
6. **Alerts:** GitHub issue only (my call; Slack can be added later).
7. **Real agent installers on PRs: yes.** L5 runs the vendor installers (claude, codex, agy) and clones public marketplaces on PRs that touch AI features. Network flakes are mitigated by retrying the install step, not the whole test. Sync logic stays covered by fakes.

Also in scope: the deferred minor findings from the revival execution ledger (`.superpowers/sdd/2026-12-01-devcontainers-revival/progress.md`, lines tagged `minor (deferred)`). The plan triages them into tasks or explicit won't-fix.

## Decisions

**Builder-check rulings (2026-12-02, my calls — Kelly can override):**

- **What gates Release:** only the deterministic tier, meaning the `test.yml` `push` run on `main` against the pinned PR image set (all features) plus `ci`. The wide tier (floating tags, arm64, L6 latest-resolution checks) lives in a separate `nightly.yml` (schedule plus `push` to `main`). It never gates Release; on failure it opens or updates a `ci-nightly` issue. `test.yml` has no schedule trigger, so "the latest `test.yml` run for `github.sha`" is unambiguous.
- **L5 flakes:** shipped installers retry vendor installers themselves, up to 3 attempts with backoff: the Claude native installer and the agy installer in `ai-claude` and `ai-gemini` `install.sh`, and npm `--fetch-retries` for Codex and Gemini CLI. This benefits users as well as CI. L5 stays part of the required `ci` on PRs that touch AI features. No whole-test retries. Patch bumps: ai-claude, ai-codex, ai-gemini.
- **Author's calls that change shipped code:**
  - `RESOLVED_VERSION` / `RESOLVED_FROM` metadata: approved (patch bumps for features that resolve versions).
  - `src/<id>/ai.json` declaration templates: deferred (won't do in Leg 8); the `with_ai` scenarios already validate declarations against the loader.
  - Leg 8 ends with a PR; Release runs when Kelly says.

**My calls (check these):**

- Keep `devcontainer features test` as the only container harness. No bats; L3 with fakes is the shell-unit layer.
- Fakes live in each `test/<id>/fakes/` as a byte-identical copy of one recorder, enforced by lint, because the CLI copies only the feature's test folder.
- Change detection is a repo script, not `dorny/paths-filter` or `tj-actions`, for supply chain and local reuse.
- An aggregator `ci` job is the required check. No workflow-level path filters.
- No `continue-on-error`, and no whole-test retries.
- PR images: `debian:13` and `base:ubuntu-24.04`, pinned. Floating tags and arm64 run nightly and on `main`.
- Installing features record `RESOLVED_VERSION` and `RESOLVED_FROM`. Silent fallback to the pinned version fails tests.
- ~~Declarations ship as `src/<id>/ai.json` templates~~ — deferred (see builder-check rulings).
- The canary-string test for "sync never writes a resolved secret".
- Pin the devcontainer CLI via a root `package.json` with dependabot `npm`.

**Left to the builder:**

- Exact read commands for each agent CLI in contract tests, and agy's config path.
- Whether local `ai` or ghcr `ai:2` wins `PATH` when both are installed, and the test-only `dependsOn` rewrite if needed.
- The recorder's response-file naming scheme and JSON escaping.
- `shellcheck` version and pinning, and `jq` availability on runner and base images (install in tests where missing).
- Whether `queue: max` is accepted in a workflow-level `concurrency` block with an expression-valued `cancel-in-progress` (split into two groups if not).
- The exact scenario list per feature in step 4, guided by the coverage list under "Fakes".
