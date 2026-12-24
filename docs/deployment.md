# PayLink deployment and rollback

## How the pipeline works

On pushes and pull requests, GitHub Actions installs the locked Node dependencies, lints, compiles the project, and runs tests with coverage against a disposable PostgreSQL instance. The coverage report becomes a workflow artifact. If that job passes, GitHub builds the images, starts the Compose stack, waits for health and runs an actual HTTP payment/refund/worker smoke test with synthetic data. Finally, the workflow deletes that CI stack and its disposable database. Verify the result for the **commit actually submitted**, not a run from another branch.

For the local deployment job, a clean GitHub-hosted Compose smoke test is necessary but is **not** evidence of deployment on the team laptop. Capture the local job’s exact commit SHA and health response separately.

## Deploy to a team computer

**Automatic route.** Only enroll an authorized team computer for this private repository. Give the Linux self-hosted runner Docker Compose v2, curl, and the label `paylink-local`. Keep it separate from valuable accounts and data; do not run job code from untrusted branches on it. In GitHub create the `paylink-local` environment, restrict it to protected `main` when available, and set repository Actions variable `ENABLE_LOCAL_DEPLOY` to `true` only when the runner is ready. The workflow runs the local job only on a push to `main` after the hosted checks pass. It uses the persistent `paylink-local` Compose project. The speaker in the demo should show its job status, commit SHA and health output, not just the hosted smoke test.

**Manual fallback.** If no runner is available, use Compose on a team laptop as allowed by the brief. From a clean clone and Bash/PowerShell with Git:

```sh
git switch main
git pull --ff-only
git rev-parse HEAD
docker compose up -d --build --wait
curl --fail http://127.0.0.1:3000/health
```

Capture the SHA, Compose status and a genuine health response. This is a manual local deployment; don't say GitHub Actions deployed to the laptop. In Windows PowerShell use `curl.exe` if `curl` maps to a different command.

Default service and DB values are deliberately local test values. The API is published on the host loopback only. The DB and mock servers share an internal Compose network and have no host port mappings. Use a new project/database for Phase 2 demos; do not remount an old Phase 1 volume blindly. Do not use `down -v` on a persistent demo deployment or copy DB files from a running instance.

## Rollback

Before a risky schema change, save the current healthy commit SHA and back up the current database with `pg_dump`; test restore separately. Do not assume every migration supports running the old code on the new schema.

For a backward-compatible code-only rollback on the runner, choose the last healthy deployed SHA, use a separate checkout/worktree of that commit so its Compose configuration matches, then set `PAYLINK_IMAGE_TAG` to that SHA. The images from that successful run must still exist locally. Example in Bash, with the team’s actual SHA:

```sh
git worktree add --detach ../paylink-rollback <last-healthy-sha>
cd ../paylink-rollback
export PAYLINK_IMAGE_TAG=<last-healthy-sha>
docker compose -p paylink-local up -d --no-build --pull never --wait
curl --fail http://127.0.0.1:3000/health
```

Replace the angle-bracket placeholders before running. For an incompatible migration, stop writes, restore the matching backup to a separate database and verify the old revision and data before bringing it live; a container rollback does not roll back database rows. A restored backup may not include later transactions, so do not silently overwrite the only database copy. Record SHA, health, pending jobs and the reason for rollback. Coordinate a reviewed revert PR so the next main deployment does not undo the recovery by accident.

## GitHub and course hand-in

1. Clone the existing **private** team repo and create a branch from updated `main`: `git switch -c phase-2`. Copy in the reviewed files from the package, using the clone so Phase 1 history and its tag stay intact.
2. Stage only intended files; exclude credentials, `node_modules`, coverage output and real records. Commit with truthful messages and preserve genuine red/green/refactor evidence. Credit the AI tool in the message when required by the brief. Push your branch with `git push -u origin phase-2`.
3. Open a PR into protected `main`. Get another teammate to review it, wait for passing checks, and preserve the individual commits when merging rather than erasing evidence by squashing. Ensure instructor/TA access. Do not make the repository public to bypass protection settings.
4. Pull the merged `main` in a clean clone. Verify the final PDF, demo and required evidence are represented as required by your course, then tag the tested/deployed commit: `git tag -a final -m "PayLink Phase 2"`; publish it with `git push origin refs/tags/final`. Verify the tag’s commit on GitHub. If it already exists, do not force-replace it; check with the team.
5. Upload the final PDF separately to the course page, checking its actual cutoff. Keep the demo evidence available and never report a run, test score or submission you did not verify.

[GitHub branch protections](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) · [GitHub releases and tags](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)
