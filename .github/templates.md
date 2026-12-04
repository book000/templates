# book000/templates

Templates shared across multiple repositories. Copy the files from this repository with `wget`.

- GitHub Actions workflows: copy the files under `workflows/`. The real work lives in the reusable workflows (`.github/workflows/reusable-*.yml`), which the copied workflow calls with `uses: book000/templates/.github/workflows/reusable-*.yml@master`.
- Dockerfile: copy a file under `dockerfiles/` as `Dockerfile`.
- Renovate: copy a configuration under `renovate/` as `renovate.json`.

In each workflow table, an input marked with `✔` in the `Required` column is required.

## GitHub Action workflows

<!-- gw-templates -->

### Docker build on merge (`docker.yml`)

`docker.yml` builds pull requests and, on every push to `main` or `master`, builds, pushes and releases. The merge-time build runs from the `push` trigger (not from the `closed` + merged `pull_request_target` run) because only a trusted run can write the GitHub Actions cache: `pull_request_target` runs get a read-only cache token. The cache scope is the same across events, so `pull_request_target` runs (including fork PRs approved through the `fork-pr-build` Environment) restore the cache that a `push` run wrote.

- **One version per merge.** Each `push` run waits until the `Calculate next version` job of every earlier `push` run of the same workflow on the same branch has finished (it fails after 60 minutes), so tags are created in merge order even when several merges land at once. The caller job must grant `actions: read` (the template does).
- **Several Docker jobs in one workflow.** A workflow may call `reusable-docker.yml` more than once (for example chained jobs with `needs`, one per image). Every call builds and releases its own image with its own version. Version tags are annotated tags whose message is `docker-run:<run_id>`, so a tag created by another job of the same run is never treated as a duplicate release. The wait for earlier runs counts the `reusable-docker.yml` calls in the earlier run's workflow file and waits for that many `Calculate next version` jobs. If it cannot read the file or finds no call, it waits for the whole earlier run, and so it does when a call is skipped by an `if:` condition. Chain such jobs with `needs`: parallel jobs of one run share one concurrency group, which keeps only one pending job.
- **Migrating a caller.** Replace the caller file with the current `docker.yml`: remove `closed` from the `pull_request_target` types, add the `push` trigger, pass `is-merged: ${{ github.event_name == 'push' }}`, and keep the `permissions` of the `docker-ci` job. A caller that temporarily has both the old `closed` handling and the `push` trigger normally releases once per merge: the run that finds a version tag on its commit skips build and release. Keep both only while migrating, because near-simultaneous merges can still make the old-trigger run fail and need a re-run.
- **Direct pushes.** A push to the default branch that is not a merge (for example a bot commit pushed with a PAT or an App token) is released like a merge. Put `[skip ci]` in its commit message to skip the run. A pull request title or body containing `[skip ci]` ends up in a squash-merge commit message and skips the release too.
- **No cache write for `pull_request_target`.** Granting write access to `pull_request_target` runs reintroduces cache-poisoning risk and is not recommended.

## Dockerfile

<!-- dockerfiles -->

## renovate

### Public repo

```shell
wget -O renovate.json https://raw.githubusercontent.com/book000/templates/master/renovate/public.json
```

### Private repo

```shell
wget -O renovate.json https://raw.githubusercontent.com/book000/templates/master/renovate/private.json
```

