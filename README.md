# book000/templates

Templates shared across multiple repositories. Copy the files from this repository with `wget`.

- GitHub Actions workflows: copy the files under `workflows/`. The real work lives in the reusable workflows (`.github/workflows/reusable-*.yml`), which the copied workflow calls with `uses: book000/templates/.github/workflows/reusable-*.yml@master`.
- Dockerfile: copy a file under `dockerfiles/` as `Dockerfile`.
- Renovate: copy a configuration under `renovate/` as `renovate.json`.

In each workflow table, an input marked with `✔` in the `Required` column is required.

## GitHub Action workflows

### actionlint.yml

```shell
mkdir -p .github/workflows ; wget -O .github/workflows/actionlint.yml https://raw.githubusercontent.com/book000/templates/master/workflows/actionlint.yml
```

### add-reviewer.yml

```shell
mkdir -p .github/workflows ; wget -O .github/workflows/add-reviewer.yml https://raw.githubusercontent.com/book000/templates/master/workflows/add-reviewer.yml
```

| Required | Key | Description | Type | Default |
| --- | --- | --- | --- | --- |
|  | `actors` | Target actors (comma separated) | `string` | `dependabot[bot],renovate[bot],github-actions[bot],book000` |
|  | `reviewers` | Reviewers (comma separated) | `string` | `book000` |
|  | `light-runs-on` | Runner label for lightweight jobs (e.g. ubuntu-slim, ubuntu-latest) | `string` | `ubuntu-slim` |

### bicep-ci.yml

```shell
mkdir -p .github/workflows ; wget -O .github/workflows/bicep-ci.yml https://raw.githubusercontent.com/book000/templates/master/workflows/bicep-ci.yml
```

| Required | Key | Description | Type | Default |
| --- | --- | --- | --- | --- |
|  | `bicep-file` | Path to the Bicep file | `string` | `infra/main.bicep` |
|  | `bicepparam-file` | Path to the Bicep parameter file | `string` | `infra/main.bicepparam` |

### docker.yml

```shell
mkdir -p .github/workflows ; wget -O .github/workflows/docker.yml https://raw.githubusercontent.com/book000/templates/master/workflows/docker.yml
```

| Required | Key | Description | Type | Default |
| --- | --- | --- | --- | --- |
|  | `registry` | Docker registry | `string` | `ghcr.io` |
|  | `platforms` | Docker platforms | `string` | `linux/amd64,linux/arm64` |
| ✔ | `targets` | Docker targets | `string` |  |
|  | `is-merged` | Is merged | `boolean` | `${{ github.event.pull_request.merged == true }}` |
|  | `is-release` | Whether to release | `boolean` | `true` |
|  | `pr-head-sha` | Pull request head SHA | `string` | `${{ github.event.pull_request.head.sha }}` |
|  | `pinned-sha` | Full 40-character commit SHA to pin every checkout, the calculated version and changelog, the created Git tag and the image tags to. When empty, the revision is derived from the event as before. Takes precedence over is-merged and pr-head-sha. | `string` | `` |
|  | `version` | Next custom version (Not included prefix) | `string` | `` |
|  | `allow-unsafe-pr-checkout` | Allow checking out a fork pull request's head SHA from a pull_request_target-triggered workflow. Only set this to true after the caller workflow has gated it behind a manual review step (e.g. an Environment approval), since this defeats actions/checkout's default pwn-request protection. | `boolean` | `false` |
|  | `light-runs-on` | Runner label for lightweight jobs (e.g. ubuntu-slim, ubuntu-latest) | `string` | `ubuntu-slim` |
|  | `export-cache` | Export the build cache to the GitHub Actions cache. Set to false to never export it. Even when true, the export is skipped on pull_request_target runs, because their cache token is read-only. Restoring the cache still works there. | `boolean` | `true` |

### hadolint-ci.yml

```shell
mkdir -p .github/workflows ; wget -O .github/workflows/hadolint-ci.yml https://raw.githubusercontent.com/book000/templates/master/workflows/hadolint-ci.yml
```

### maven-ci.yml

```shell
mkdir -p .github/workflows ; wget -O .github/workflows/maven-ci.yml https://raw.githubusercontent.com/book000/templates/master/workflows/maven-ci.yml
```

| Required | Key | Description | Type | Default |
| --- | --- | --- | --- | --- |
|  | `java-version` | Java version | `string` | `17` |
|  | `jdk-distribution` | JDK distribution | `string` | `temurin` |
|  | `is-merged` | Is merged | `boolean` | `${{ github.event.pull_request.merged == true }}` |
|  | `is-release` | Whether to release | `boolean` | `true` |
|  | `pr-head-sha` | Pull request head SHA | `string` | `${{ github.event.pull_request.head.sha }}` |
|  | `version` | Next custom version (Not included prefix) | `string` | `` |
|  | `directory` | Working directory containing pom.xml | `string` | `.` |
|  | `allow-unsafe-pr-checkout` | Allow checking out a fork pull request's head SHA from a pull_request_target-triggered workflow. Only set this to true after the caller workflow has gated it behind a manual review step (e.g. an Environment approval), since this defeats actions/checkout's default pwn-request protection. | `boolean` | `false` |

### nodejs-ci-pnpm.yml

```shell
mkdir -p .github/workflows ; wget -O .github/workflows/nodejs-ci-pnpm.yml https://raw.githubusercontent.com/book000/templates/master/workflows/nodejs-ci-pnpm.yml
```

| Required | Key | Description | Type | Default |
| --- | --- | --- | --- | --- |
|  | `directorys` | Target directorys (comma separated) | `string` | `.` |
|  | `disabled-jobs` | Disable Jobs (comma separated) | `string` | `NULL` |
|  | `install-apt-packages` | Install apt packages (space separated) | `string` | `` |
|  | `lock-path` | Lock file path | `string` | `{dir}/pnpm-lock.yaml` |
|  | `check-git-diff` | Check git diff | `boolean` | `false` |
|  | `allow-unsafe-pr-checkout` | Allow checking out a fork pull request's head SHA from a pull_request_target-triggered workflow. Only set this to true after the caller workflow has gated it behind a manual review step (e.g. an Environment approval), since this defeats actions/checkout's default pwn-request protection. | `boolean` | `false` |
|  | `light-runs-on` | Runner label for lightweight jobs (e.g. ubuntu-slim, ubuntu-latest) | `string` | `ubuntu-slim` |

### nodejs-ci.yml

```shell
mkdir -p .github/workflows ; wget -O .github/workflows/nodejs-ci.yml https://raw.githubusercontent.com/book000/templates/master/workflows/nodejs-ci.yml
```

| Required | Key | Description | Type | Default |
| --- | --- | --- | --- | --- |
|  | `directorys` | Target directorys (comma separated) | `string` | `.` |
|  | `disabled-jobs` | Disable Jobs (comma separated) | `string` | `NULL` |
|  | `install-apt-packages` | Install apt packages (space separated) | `string` | `` |
|  | `lock-path` | yarn.lock path | `string` | `{dir}/yarn.lock` |
|  | `check-git-diff` | Check git diff | `boolean` | `false` |
|  | `allow-unsafe-pr-checkout` | Allow checking out a fork pull request's head SHA from a pull_request_target-triggered workflow. Only set this to true after the caller workflow has gated it behind a manual review step (e.g. an Environment approval), since this defeats actions/checkout's default pwn-request protection. | `boolean` | `false` |

### python-ci.yml

```shell
mkdir -p .github/workflows ; wget -O .github/workflows/python-ci.yml https://raw.githubusercontent.com/book000/templates/master/workflows/python-ci.yml
```

| Required | Key | Description | Type | Default |
| --- | --- | --- | --- | --- |
|  | `directory` | Target directory | `string` | `.` |
|  | `python-version` | Python version. If empty, uses {directory}/.python-version when it exists, otherwise 3.x | `string` | `` |
|  | `requirements-file` | requirements file path relative to the target directory (skipped if it does not exist) | `string` | `requirements.txt` |
|  | `disabled-jobs` | Disable jobs (comma separated. compile, ruff, format, test) | `string` | `NULL` |
|  | `install-apt-packages` | Install apt packages (space separated) | `string` | `` |
|  | `runs-on` | Runner label for the job (e.g. ubuntu-latest, ubuntu-24.04). Use an older image when testing a Python version that setup-python does not provide for the latest image | `string` | `ubuntu-latest` |

### shellcheck-ci.yml

```shell
mkdir -p .github/workflows ; wget -O .github/workflows/shellcheck-ci.yml https://raw.githubusercontent.com/book000/templates/master/workflows/shellcheck-ci.yml
```

| Required | Key | Description | Type | Default |
| --- | --- | --- | --- | --- |
|  | `directory` | Target directory (git tracked files only) | `string` | `.` |
|  | `severity` | Minimum severity of issues to report (error, warning, info, style) | `string` | `warning` |

### Docker build on merge (`docker.yml`)

`docker.yml` builds pull requests and, on every push to `main` or `master`, builds, pushes and releases. The merge-time build runs from the `push` trigger (not from the `closed` + merged `pull_request_target` run) because only a trusted run can write the GitHub Actions cache: `pull_request_target` runs get a read-only cache token. The cache scope is the same across events, so `pull_request_target` runs (including fork PRs approved through the `fork-pr-build` Environment) restore the cache that a `push` run wrote.

- **One version per merge.** Each `push` run waits until the `Calculate next version` job of every earlier `push` run of the same workflow on the same branch has finished (it fails after 60 minutes), so tags are created in merge order even when several merges land at once. The caller job must grant `actions: read` (the template does).
- **Several Docker jobs in one workflow.** A workflow may call `reusable-docker.yml` more than once (for example chained jobs with `needs`, one per image). Every call builds and releases its own image with its own version. Version tags are annotated tags whose message is `docker-run:<run_id>`, so a tag created by another job of the same run is never treated as a duplicate release. The wait for earlier runs counts the `reusable-docker.yml` calls in the earlier run's workflow file and waits for that many `Calculate next version` jobs. If it cannot read the file or finds no call, it waits for the whole earlier run, and so it does when a call is skipped by an `if:` condition. Chain such jobs with `needs`: parallel jobs of one run share one concurrency group, which keeps only one pending job.
- **Migrating a caller.** Replace the caller file with the current `docker.yml`: remove `closed` from the `pull_request_target` types, add the `push` trigger, pass `is-merged: ${{ github.event_name == 'push' }}`, and keep the `permissions` of the `docker-ci` job. A caller that temporarily has both the old `closed` handling and the `push` trigger normally releases once per merge: the run that finds a version tag on its commit skips build and release. Keep both only while migrating, because near-simultaneous merges can still make the old-trigger run fail and need a re-run.
- **Direct pushes.** A push to the default branch that is not a merge (for example a bot commit pushed with a PAT or an App token) is released like a merge. Put `[skip ci]` in its commit message to skip the run. A pull request title or body containing `[skip ci]` ends up in a squash-merge commit message and skips the release too.
- **No cache write for `pull_request_target`.** Granting write access to `pull_request_target` runs reintroduces cache-poisoning risk and is not recommended.

## Dockerfile

### node-app-pnpm.Dockerfile

```shell
wget -O Dockerfile https://raw.githubusercontent.com/book000/templates/master/dockerfiles/node-app-pnpm.Dockerfile
```

### node-app-yarn.Dockerfile

```shell
wget -O Dockerfile https://raw.githubusercontent.com/book000/templates/master/dockerfiles/node-app-yarn.Dockerfile
```

### node-ncc-app.Dockerfile

```shell
wget -O Dockerfile https://raw.githubusercontent.com/book000/templates/master/dockerfiles/node-ncc-app.Dockerfile
```

### php-app.Dockerfile

```shell
wget -O Dockerfile https://raw.githubusercontent.com/book000/templates/master/dockerfiles/php-app.Dockerfile
```

### puppeteer-pnpm.Dockerfile

```shell
wget -O Dockerfile https://raw.githubusercontent.com/book000/templates/master/dockerfiles/puppeteer-pnpm.Dockerfile
```

### puppeteer-virtual-display-pnpm.Dockerfile

```shell
wget -O Dockerfile https://raw.githubusercontent.com/book000/templates/master/dockerfiles/puppeteer-virtual-display-pnpm.Dockerfile
```

### python-app.Dockerfile

```shell
wget -O Dockerfile https://raw.githubusercontent.com/book000/templates/master/dockerfiles/python-app.Dockerfile
```

## renovate

### Public repo

```shell
wget -O renovate.json https://raw.githubusercontent.com/book000/templates/master/renovate/public.json
```

### Private repo

```shell
wget -O renovate.json https://raw.githubusercontent.com/book000/templates/master/renovate/private.json
```

