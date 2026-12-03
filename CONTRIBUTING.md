# Contributing

This repo holds the DuploCloud devcontainer features. Please read this whole document before opening a PR; the repo has branch protection and a manual release process that are easy to trip over.

## Development Environment

Open the repo in its devcontainer (VS Code "Reopen in Container"). It installs Node, Docker-outside-of-Docker, the 1Password CLI, GitHub and GitKraken tooling, and runs `.devcontainer/post-create.sh`, which installs the pinned `devcontainers` CLI (`npm ci`). The container reads a local `.env` file (`--env-file`), so create one before building.

`.devcontainer/features` is a symlink to `src`, so the devcontainer consumes the features in this repo directly.

## Branching and Pull Requests

- Branch off `main` and open a PR back into it. Direct pushes to `main` are not allowed (bypass aside, below).
- Use conventional commit messages (`feat:`, `fix:`, `docs:`, `chore:`).
- The `default` ruleset on `main` requires 1 approving review from someone other than the author, the `ci` check passing with the branch up to date with `main`, and signed commits. Repository admins, maintainers and the duploctl GitHub App can bypass it, but prefer a reviewed PR. The Actions approval policy is "first-time contributors", so release docs PRs from `github-actions[bot]` run CI without manual approval.
- Merge with a merge commit or squash. Never rebase-merge: it rewrites commits and drops GitHub's signatures.

## Signed Commits

All commits must be signed. Set up SSH signing with your own key, or use 1Password SSH signing (the `onepassword-cli` feature can wire up the SSH agent):

```sh
git config gpg.format ssh
git config user.signingkey ~/.ssh/id_ed25519.pub
git config commit.gpgsign true
```

Add the same key to GitHub as a signing key. Verify with `git log --show-signature -1`.

## Writing a Feature

See [Creating Features](README.md#creating-features) in the README for the layout of `devcontainer-feature.json` and `install.sh`. In short:

- Create `src/<id>/` with `devcontainer-feature.json` and `install.sh` (follow `.github/instructions/bash.instructions.md`).
- Add tests under `test/<id>/` (see below).
- Document the feature in `src/<id>/NOTES.md`, using `##` headings and below. Never edit `src/*/README.md`; it is generated at release time.
- If you add the feature to the repo README feature list, keep it in alphabetical order.
- Prefer depending on an upstream devcontainer feature through `dependsOn` over installing the tool yourself; users can then pin a version by adding that feature in their own `devcontainer.json`.
- End `NOTES.md` with a `## Links` section of the feature's important external pages.
- Adding AI integration: if the feature has something an agent should use, add an `ai` option (default `true`) and write a declaration to `/usr/local/share/duplocloud/ai.d/<id>.json` when it is on. The schema lives in `src/ai/NOTES.md`; mirror `src/atlassian`. Never `dependsOn` the `ai` feature from a tool feature.
- Pin the major of any feature you depend on (`ghcr.io/duplocloud/devcontainers/ai:2`), never `:latest`.

The [AGENTS.md](AGENTS.md) file has the full conventions, and `.github/prompts/new-feature.prompt.md` offers a guided workflow for AI assistants.

## Tests

Install the pinned CLI once with `npm ci` (`scripts/test` uses `node_modules/.bin/devcontainer`), then run `scripts/test` from the repo root. It sets `TMPDIR` for Docker-outside-of-Docker and fails if a run executed no checks.

| Command | Runs |
|---|---|
| `scripts/test` | lint, unit tests, then install and scenario tests for features changed against `origin/main`, plus `--global` when any feature changed |
| `scripts/test <id>...` | install tests on both PR images, then scenarios, for those features |
| `scripts/test --install-only <id>` | install tests only |
| `scripts/test --fast <id>` | scenario tests only |
| `scripts/test --global` | the `test/_global/` compose scenarios |
| `scripts/test --lint` / `--unit` | repo lint and host tests / `duplo-ai` unit tests |

`scripts/test --help` lists the rest. Scenario runs use a temporary copy of `src/` and `test/` in which the `ai-*` features use the local `ai` feature instead of `ghcr.io/duplocloud/devcontainers/ai:2` (and a `duplo-ai` fingerprint is written for the contract tests to check); install-only and `--global` runs keep the published dependency.

- Every test script starts with the 7-line header from `.github/prompts/new-feature.prompt.md` and ends with `_DONE=1; reportResults`. Lint enforces both.
- Tests that need a CLI put a fake on `PATH` from `test/<id>/fakes/`, a copy of `test/_fakes/recorder.sh`. Lint checks the copy is identical.
- Red-then-green: watch each new or rewritten check fail (against unfixed code or a changed expected value) before it passes, and say so in the commit body.
- CI: `ci` in `test.yml` is the only required check. It runs the changed features on the PR images and everything on `main`. `nightly.yml` runs the wide image set and keeps a `ci-nightly` issue open while it fails. Release refuses a commit whose `main` run is not green.

### Manual checks before a Release

CI cannot sign in to real services. Before running Release, check these by hand:

- kubernetes JIT against a real DuploCloud host: `kubectl config current-context` names the tenant.
- aws-cli JIT: `aws sts get-caller-identity` succeeds.
- onepassword-cli `autoSsh` with a real vault: the key file has mode 600 and `ssh -T` to the host works.
- `gh auth status` succeeds, and Copilot works when `installCopilot` is on.
- Agent sign-in to the Atlassian, GitLab and GitHub MCP servers in Claude, Codex and Antigravity.

## Versioning

Every changed feature bumps `version` in its `devcontainer-feature.json`:

- **major**: removing or renaming an option
- **minor**: adding an option
- **patch**: a fix

Documentation-only changes (`NOTES.md`) do not bump the feature version.

Tool versions inside a feature are controlled by its `version` option, which defaults to `latest` and is resolved at install time (see `resolve_latest_tag` in `src/github/install.sh`). Dependabot keeps the GitHub Actions and devcontainer dependencies current.

## Releasing

Releases are manual. After your PR is merged:

1. Go to Actions, pick "Release dev container features & Generate Documentation", and run it on `main` (`workflow_dispatch`).
2. It publishes the features to `ghcr.io/duplocloud/devcontainers/<id>` with tags such as `1`, `1.1`, `1.1.4` and `latest`, and git tags `feature_<id>_<version>`.
3. It regenerates `src/*/README.md`. If anything changed it opens a docs PR with a signed commit (created through the GitHub API) and dispatches `test.yml` on that branch, since PRs made by `GITHUB_TOKEN` do not trigger CI.
4. Review and merge the docs PR.
