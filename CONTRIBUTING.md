# Working on Boca Miúda

This is the delivery policy. The repository is in pre-production. Continuous integration runs on every pull request (see below). Deployment and release automation are planned, and this document does not activate them.

## Changes

- Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) in English. Write a short imperative subject. Example: `fix(rumors): preserve the original source after a correction`. Use feat, fix, docs, test, refactor, perf, build, ci or chore. Flag breaking changes with ! and explain migration in the footer.
- Approved documentation may go straight to main. For code, automation or deployment configuration, branch from current main under feat/, fix/, ci/ or chore/. Keep each pull request focused. Use a conventional PR title and squash merge after review and passing checks.
- Describe the player impact, test evidence, changes to save compatibility, accessibility and both languages. For UI work, include a spoiler-free screenshot. Identify AI assistance and human review. Record unresolved risks and rollback steps.
- Keep case solutions, internal briefs and private notes out of all public branches, issues, logs, test fixtures and PRs. Use fictional test data. Credit actual contributions in [CONTRIBUTORS.md](CONTRIBUTORS.md).

## GitHub Actions

One workflow, `.github/workflows/ci.yml`, runs on every pull request, whatever its base, and on pushes to main. Its jobs are `docs`, `checks`, `e2e (chromium)` and `e2e (firefox)`, and none of them is skipped. The run is read-only, uses no secrets and pins its actions to full commit SHAs. A second workflow, `.github/workflows/guard.yml`, runs a confidential guard whose list of reserved terms is a repository secret and is not in this repository. It runs after CI with the `workflow_run` trigger, uses trusted code from the default branch and only reads the pull request as data. It posts the status `guard` on the exact commit, and a missing list or any error is a failure, never a pass. To run it locally, put the list in a file outside the repository and run `GUARD_TERMS_FILE=<path> npm run check:guard`. Run `npm run check:docs` before opening a pull request. Deployment and release jobs do not exist. The list below is the policy the workflow is built toward.

1. On pull requests and pushes to main, check documentation links and validate the commit convention on PR titles or direct commits. Until a package manifest and lockfile exist, run only checks that have real inputs.
2. For the app, pin the runtime and install from the lockfile. Run lint, type checking, Vitest, production build and Playwright smoke tests in Chromium and Firefox. Exercise the three-period rumor loop, correction and reload. Fail on a missing required check.
3. Use read-only permissions by default. Pin external actions to reviewed full commit SHAs. Never expose deployment credentials to PR jobs. Cancel superseded PR checks. Keep one production deployment active at a time.
4. Retain the tested build with its commit SHA and checksum. Keep any authorized preview separate from production. No production deploy on an ordinary push.

## Releases and recovery

Use [Semantic Versioning](https://semver.org/) for the declared compatibility surface, including exported game interfaces and the save format. Document migrations, including during 0.x. Start with a candidate such as `v0.1.0-rc.1` only when a playable build exists. Keep unreleased changes in the changelog. Never move a published tag.

After Raabe approves a specific build, tag the tested SHA and prepare a GitHub Release with changes, known issues, supported browsers, save compatibility and checksums. Publishing a release and deploying the game each require explicit approval. The hosting provider is undecided.

Deploy the verified artifact without rebuilding it. Verify anonymous access, asset paths, both languages, starting a game and restoring a save. If verification fails, restore the previous verified artifact and check save compatibility. For a first deployment, take the failed build offline. Record the incident and ship fixes under a new tag.
