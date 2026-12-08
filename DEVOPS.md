# Chapter & Co. delivery demonstration

This extension starts at commit `38305c6320bcfee858fe5555bc5cebe523ceee4f`.
The original web assignment remains identifiable in that commit and on `main`.
The new workflow is exercised on `devops/task1-ci-cd` before any merge decision.

## Pipeline

Pushes to `main` or `devops/task1-ci-cd` run Python 3.11 syntax checks, 31
database-backed integration/readiness tests, and the existing Playwright browser,
keyboard and checkout scenarios. The npm dependency tree is locked.
Only successful checks allow the Docker build and staging job to run.
Pull requests run the quality job without publishing an image.

The staging job resolves and records the Python base-image digest, builds the
application once, runs it as UID/GID 10001, exercises container replacement,
backs up a synthetic database, checks an isolated second volume, injects a
derived image that exits with status 23, and checks restoration of the previous
working image. It captures the actual deployed application with Playwright.
Only that tested image is pushed to GitHub Container Registry.

Production uses the staging job's registry digest. It is eligible only after an
explicit `[release-approved]` commit message. **Before making such a commit,
configure the `production-demo` GitHub environment to require the named reviewer.**
Do not treat the commit-message check as an independent security approval.
Self-approval, if used, is a manual demonstration gate and is not independent review.

## Scope of deployment evidence

The GitHub-hosted runner is an ephemeral Linux demonstration host. Containers and
named volumes last for that job, not across later workflow runs. The production
job uses a separate fresh runner. This demonstrates real container deployment;
it does not establish a permanent public service, zero downtime, cross-run data
retention or improved team productivity. No cloud server is purchased or provisioned.

All orders use fictional values under `example.test`. Evidence excludes guest
cookies, CSRF tokens, database files and credentials. Only machine-generated
logs, test results and application screenshots are collected.

## Reproduce the container checks on a Docker host

```sh
docker build --build-arg APP_REVISION=local --tag chapter-co:local .
python deploy/demo.py --image chapter-co:local --environment staging --exercise-recovery
npm ci
npx playwright install --with-deps chromium
node tests/deployed_screenshots.mjs http://127.0.0.1:8081 verification/devops/staging
```

Inspect `/healthz` for the running revision. Unlike `/api/session`, this endpoint
does not create a guest session. The three new tests verify readiness, release
identification and rejection of POST requests.

The workflow preserves evidence artifacts for 30 days. Archive the actual run
URLs, logs, JSON reports and screenshots with the final case study before expiry.
Expected results are not observations: update the report only after the actual run.
