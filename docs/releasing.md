# Releasing

A release is two tags on one commit of `main`: a release candidate, `vX.Y.Z-rc.N`, which builds, attests, and scans the image, and a final tag, `vX.Y.Z`, which promotes that same image with no rebuild. Both run in [`.github/workflows/release.yml`](../.github/workflows/release.yml). Nothing else publishes a release, and the workflow has no manual trigger. [`rc-preflight.yml`](../.github/workflows/rc-preflight.yml) runs a candidate's quality gate on demand with no tag, builds no image, and publishes nothing ([A preflight](#a-preflight)).

Pushes to `main` keep publishing `sha-<short>` images after `gate` (the `publish` jobs in [`ci.yml`](../.github/workflows/ci.yml)). They build each platform natively, as `rc-build` does, merge the two with the same helper as `rc-merge`, smoke-test both platforms from the merged digest, and tag only that digest. Those are builds, not releases: they never move a version tag or `latest`, and they carry no provenance or SBOM. The merge says so with `--unattested --purpose sha-publish`, which only `ci.yml`'s run for a push to `main` of this repository may pass, by its exact `GITHUB_WORKFLOW_REF`, and the merged index must hold one image manifest for each platform and nothing else.

## Before the first release candidate

A candidate tagged before the quality gate joined this workflow has no `rc-quality-verdict`, so promote-verify refuses to promote it: cut a new candidate on the same commit, `vX.Y.Z-rc.<N+1>`.

`rc-tag` waits on the quality gate, and its visual cells fail until `tests/quality/container/fonts.txt` holds the pinned image's fonts. That's the owner's step, once `scheduled.yml` is on `main` and its first nightly has run:

1. Download one nightly shard's reports into a new, empty directory: `gh run download <run id> -n reports-quality-full-1 -D "$(mktemp -d)"`.
2. `pnpm quality:fonts -- <that directory>/quality/fonts.observed.txt --write`, and commit `fonts.txt` ([CONTRIBUTING.md](../CONTRIBUTING.md#the-quality-cells) has the check it makes first).

## A release candidate

Pushing `vX.Y.Z-rc.N` runs these jobs in order (the quality gate and the rehearsal beside the build), and each one stops the release when it fails:

1. **classify** reads the tag. Anything but `vX.Y.Z-rc.N` or `vX.Y.Z` fails here.
2. **rc-verify** refuses the tag unless its commit is on `main` and has a green complete `ci` run: a `ci.yml` run for the push to `main` on exactly that commit, where `gate` passed and the run concluded success. `gate` passes only on a complete run, so a draft PR's selected run never counts, and a PR's run doesn't either, since its `gate` checked a merge commit. It reads both through the API with `contents: read` and `actions: read` ([`ci/release/verify-rc.mjs`](../ci/release/verify-rc.mjs)). A red push run counts in its place only on its first attempt, and only when quality-pr is its one red: every other job `gate` needs succeeded, every shard of each exactly once, quality-pr's jobs show that each failed shard failed only its own `pnpm ci:quality-pr` step and its verdict only `pnpm ci:quality-pr-verdict`, and the run's `reports-quality-pr-verdict` artifact, read with the same `actions: read` and parsed as untrusted, shows quality-pr's verdict failing on failed cell tests alone, every failure record of each one the candidate's records list names, by the matcher `rc-quality` uses ([The quality scope](#the-quality-scope)), and no listed record that ran and no longer fails (a condition entry whose test neither owed nor ran its check is not judged, a note). The artifact must be the one live one by that name, made while the run's own attempt's `quality-pr-verdict` job ran, and its download must match its size, and its digest when the API gives one, as it does for upload-artifact's. While the list names any entry, a green run is read the same way, from its first attempt: its summary's verdict must be green over no failed test, and a strict entry whose test passed there refuses the tag, unless it's a reflow, inventory or enhancement entry whose test neither owed nor ran its check, which leaves the entry not judged, a note in the summary. Anything missing or malformed refuses the tag, and so does an empty list on a red run, as a final release's is. A red push run also skips `ci.yml`'s `publish-smoke`, which on a green one starts that run's own build of the commit, never the candidate's digest; `rc-smoke` starts the digest the release ships, on both platforms. `ci.yml`'s own `gate` stays strict. It refuses, too, a tag whose quality scope file, [`quality/release/scope.json`](../quality/release/scope.json), names another release ([`ci/release/verify-scope.mjs`](../ci/release/verify-scope.mjs)), so each candidate is judged against its own scope and records list.
3. **rc-quality-plan** counts #11's release plan's shards, the fewest, up to 768, that fit the release ceiling ([`tests/quality/full-plan.ts`](../tests/quality/full-plan.ts)), and splits them across three matrix jobs, since one matrix makes at most 256: consecutive runs, each job's share by its max-parallel. **rc-quality-1** to **rc-quality-3** run the plan on the commit while the image builds, each its own shards (a job handed none skips): the quality matrix in the candidate's scope ([The quality scope](#the-quality-scope)), as `pnpm ci:quality-full --shard=<n>/<count>`, 7 at a time in the first and 6 in each of the others, 19 together, so in waves that end together, in the pinned Playwright image, with a fresh install and no cache. A shard's checkout and setup-node are tried twice, as every job's are (below), each try stopped at 10 and 5 minutes, so a stalled download fails and is tried again. git itself gives up on a fetch that stays under 1,000 bytes a second for a minute (`GIT_HTTP_LOW_SPEED_LIMIT` and `GIT_HTTP_LOW_SPEED_TIME`), so the checkout's own three tries reach a new connection: v1.1.2-rc.3's shard 547 hung on one for each checkout's whole 10 minutes. A git-transport blip at checkout failed four of v1.0.2-rc.5's shards before any test. The shards are sized by the release's own measured weights, each key at its p90 over a candidate's shards, so each shard's estimate is the sum of its tests' per-key p90 weights (not the p90 of a shard's span), and `rc-quality-plan` prints each one. The ceiling is fitted to 120 minutes over a 1.5x margin at the shard job's measured pace (5,041 s at the pace inventory run 43166869592 and its resume measured on their median shard, over the weights it measured, each test's mean by target, viewport and row; `tsx tests/quality/release-fit.ts <times.json>` prints the fit for a run's times), and the shards' timeout, the cap, is 180 minutes, so a runner at up to 2.25 times the median pace still finishes a shard at the ceiling: a candidate can't re-run a failed shard, and v1.0.1-rc.3's shard 284 ran at about 1.8 times, and each fails before any test when the plan leaves a shard over its budget, naming the heaviest group ([`tests/quality/lib/full-shards.ts`](../tests/quality/lib/full-shards.ts)). **rc-quality-verdict** runs only when every shard passed (each quality job succeeded, or skipped with no shard, or failed only on shards GitHub lost that were stood in for, below), and judges them all whole with the release gates, `pnpm ci:quality-release --merged "$SHARDS" --shards "$SHARD_COUNT"` ([CONTRIBUTING.md](../CONTRIBUTING.md#the-quality-cells)). All five hold `contents: read` and no secret. Once its scrub passes, each shard also packs the three files the merge reads of it, its quality plan, summary and verdict, with its perf cells' perf.json readings and its failure records, gzipped, and uploads them apart from its reports as `verdict-quality-release-<n>` ([`ci/release/shard-verdict.mjs`](../ci/release/shard-verdict.mjs)). When that upload fails, the shard tries it once more, as `verdict-quality-release-retry-<n>`, and fails when the second does too. It uploads its reports only when the pack can't call it clean: a passing verdict, no failed or flaky test, no run error and no failure record. The verdict's download lists the run's own artifacts with no token, and that listing stops at 1,000, so a run whose every shard is clean, the only run the verdict judges, holds one artifact a shard, under 1,000 at the release's most shards. The verdict downloads only the verdict files, since every shard's reports would be tens of GB on one runner, and unpacks them into the directories the merge reads, the plan the shards share written once and linked into each; the unpack fails, naming the cap, the count and the shards missing, when fewer verdicts come down than the run planned. The shards' reports and verdict files keep seven days, to outlast every wave before the verdict reads them, and the verdict's keep one. A candidate holds 19 of the account's 20 job slots, so 1 stays free while it runs, and the nightly skips while it's in flight (`big-run`). The release's shard count, each job's share and its runner-minutes are worked out per run, from the plan, and printed in the run's summary by `rc-quality-plan`. A plan past 768 fails in `rc-quality-plan`. A run of the reachable scope takes about a day, so it meets a nightly (from 06:23 UTC): its 19 beside the nightly's 12 are past the account's 20, so jobs queue, and PR CI waits, until the nightly finishes.

   **A shard GitHub loses.** Now and then GitHub loses a hosted runner mid-shard: the job fails with "The hosted runner lost communication with the server", its quality step never concluded, and nothing of it is left, no verdict, reports or log (v1.1.2-rc.1's shard 392, 29 hours into its run, and rc.2's shard 576, 25 hours into its). A candidate can't re-run a shard, since timing counts only a first attempt. So once a quality job has failed, **rc-quality-lost** reads the run's jobs, the failed shards' annotations and the run's verdict artifacts ([`ci/release/lost-shards.mjs`](../ci/release/lost-shards.mjs)), and stands in for a shard only when all of these hold: the run is in its first attempt; the shard's job failed, and either its quality step never concluded and GitHub's lost-runner annotation is its only failure annotation, or a setup step failed and its quality step was skipped, so its tests never started (v1.1.2-rc.3's shard 547, whose fetch hung in both checkouts); no verdict of the shard was uploaded, under either name, so none of its numbers were taken; every shard of the plan has one job in the attempt; and at most two shards failed. Anything else, a shard that ran and failed, timed out or was cancelled, or evidence it can't read, fails it, and the candidate fails as before. **rc-quality-standin** then runs each lost shard again, whole and fresh, in the same first attempt: `rc-quality`'s job but for its name, condition, needs and shards, held to it step for step by [`ci/release/release-workflow.test.mjs`](../ci/release/release-workflow.test.mjs), its verdict files under the shard's own names, so the verdict merges every shard as before. The verdict records which shards were stood in for and why in `reports/quality/standins.json` and its summary, and the pre-release's notes, and the final's, name them. A lost shard's job stays failed, so the run ends red, and the jobs after the gate (`rc-tag`, `rc-release`, `rc-promote-rerun`) run on their own needs' results rather than on `success()`, which reads every job before them; where no shard was lost that is the same condition. promote-check accepts a red run only when its one red is those lost shards, each stood in for by a green stand-in, the evidence read again ([Promotion](#promotion)). A preflight has no stand-ins.

4. **rc-build** builds `linux/amd64` on `ubuntu-24.04` and `linux/arm64` on `ubuntu-24.04-arm`, once each and natively, with BuildKit's SLSA provenance at `mode=max` and an SPDX SBOM. Each leg pushes its platform's index to `ghcr.io/<owner>/<repo>` by digest, with no tag.
5. **rc-merge** merges the two indexes into one with `docker buildx imagetools create`, which keeps each platform's attestation manifest, and pushes it by digest, with no tag ([`ci/release/merge-index.mjs`](../ci/release/merge-index.mjs)). The merged index must hold one image and one attestation manifest for each platform, and no attestation for an image it doesn't hold. It checks that both platforms carry the provenance and an SBOM ([`ci/release/attestations.mjs`](../ci/release/attestations.mjs)), and attests the merged digest with `actions/attest-build-provenance`, which signs the provenance through Sigstore and stores it with GitHub and on GHCR. The check runs after the push, so when it fails the digests are already on GHCR, untagged and never promoted: delete those package versions in the package settings.
6. **rc-smoke** pulls the merged digest, the one the release ships, and starts it natively on `ubuntu-24.04` and `ubuntu-24.04-arm` with `pnpm ci:image`, as `ci.yml`'s `publish-smoke` starts its own build. No other job starts that digest on either platform. It holds `contents: read` and `packages: read`, and both legs must pass.
7. **rc-scan** runs Grype on the merged digest, once per platform, and on the production dependencies ([Scans](#scans)).
8. **rc-rehearsal** runs beside the build, after `rc-verify`: the upgrade rehearsal ([The rehearsal](#the-rehearsal)), on an image of the tagged commit it builds itself with no cache and never pushes, so nothing comes from GHCR.
9. **rc-tag** tags the scanned digest `X.Y.Z-rc.N` on GHCR once `rc-smoke`, `rc-scan`, `rc-quality-verdict`, and `rc-rehearsal` all passed, and checks the tag resolves to it.
10. **rc-release** creates the GitHub pre-release, with notes that name the pull source by digest and the two SBOMs attached.
11. **rc-promote-rerun**, last, re-runs the final tag's release run when `vX.Y.Z` is already on this commit ([Promotion](#promotion)). It holds `actions: write` alone, never makes a tag, a release, or an image, and never fails the run: what it can't do it logs.

Every job here and in [Promotion](#promotion) that checks out or sets up Node tries that once more, in the same attempt, when it fails: a checkout five minutes later, a setup-node a minute later. A candidate can't re-run a shard, and any job that fails loses the candidate or the final. The second try is strict, so when it fails too, so does the job. Each try stops at a timeout of its own: 10 and 5 minutes in the shards, and 3 and 2 in every other job, where no checkout took over 18 seconds and no setup-node over 5 in v1.0.2-rc.6 and the tag runs before it. Each job's timeout is its own budget plus the most the tries and waits can take. A try stopped by its timeout may leave its process running beside the second try, a risk taken knowingly.

## The quality scope

[`quality/release/scope.json`](../quality/release/scope.json) says which release the candidate's quality gate is for (`release`), what it runs (`scope`), what that leaves out (`unswept`), and its records list ([`quality/release/records.json`](../quality/release/records.json)), and [`tests/quality/lib/release-scope.ts`](../tests/quality/lib/release-scope.ts) validates both. `full` runs every cell of #11's full plan; `default-packs` runs every composition and surface, in every state, display mode, width, row and engine, on its own default packs alone, the ones its `quality-pr` sentinel renders, with no other pack, tier pack or fixture pack; `reachable`, the coordinator's scope (c′) for v1.0.0, runs what a visitor or the owner can reach and nothing else, a covering array pairwise over the 16 public compositions and the shipping packs of every tier, every public composition in each of the 114 scheme and display mode pairs its default language and typography accept, the [37] rule's pairs, and every route, state and surface the full plan has, with no fixture pack, no `acme-reference` and no `fallback` composition (planned by `tests/quality/cells.ts`, not cut from `full`, which stays the harness's regression run). A candidate's file may also list `timingReported`: a target's timing metric (its `target`, `metric`, routed `row` and `reason`) whose release median the timing gate logs against its bar instead of gating, over the bar or under it. Only that metric's `timing-over` on that target is waived: the target's other metrics, the metric on any other target, a perf test that's missing, retried or short of loads, and a re-run still fail. Each candidate's list is its own, so a later candidate lists an entry again only with the coordinator's word, and a final's file must list none. `rc-quality-plan`, `rc-quality` and `rc-quality-verdict` name the file in `QUALITY_RELEASE_SCOPE`.

The records list names the failure records the candidate ships with, one entry each, one rule failing on one element in one cell test: the test's `cell`, `viewport`, `row` and `engine`, as the run's summary names them, the record's `check`, `rule` and `target` (the element's page selector, or `aria:<role>|<name>|<slot>` for one in a frame or a shadow root, qualified as `<surface> >> <element>`, `@<viewport> <element>` or both, `@844x390 primitives >> <element>`, for a record of another page or viewport than its test's own, such as the primitives page an appearance cell also audits or the landscape occlusion pass; RC1's list refuses a null target, a record with no element, until RC2's per-element key), its `owner`, the lane or person who fixes it, `routed`, the row that does, as `row <n>`, and an optional `note`. The key is those seven fields, the test's four and the record's own three ([`ci/release/release-records.mjs`](../ci/release/release-records.mjs)), so a measurement that moves from run to run never moves it. A failing cell test counts as its listed records only when they're all it failed on: it ended failed, not timed out, hit no egress (browser or server egress is a record of its own, which no entry may name, and the worker's late server check an error of its own), had no error past the soft expectations behind its records, and ran every check it owed. The verdict fails on a failure record the list doesn't name, and on a failing cell test that isn't its records alone (`unlisted-failure`), printing an entry ready to paste with placeholders for its owner and row, which the list refuses until they're filled; on a listed record whose test ran and no longer has it (`listed-passed`), since a fixed record leaves the list, though never for a test that isn't its records alone: that test is held, so none of its entries reads as passed, and its flaky entries come out not judged, or failed where their record still failed; and on a listed test the plan doesn't have (`listed-unplanned`). `rc-verify` judges a condition entry only where its check ran: on a push run whose test neither owed, by its well-formed `owed` list, nor ran the entry's reflow, inventory or enhancement check, the entry is not judged and prints as a note. A `quality-pr` test owes the conditions only where the plan gives its cell them (the first default cell, a tier pack's, or one a change directs), so most sentinels owe none and some do, and those entries stay judged. An entry of any other check, or one whose test's `owed` or `checks` list is missing or malformed, is judged as before. An entry marked `"flaky": true`, with `seen` naming one commit and a run where its record failed and one where it passed, may pass; when its test fails it must fail on exactly its record. Until RC2's evidence check reads the runs `seen` names, the list refuses every flaky entry, so RC1's list holds strict entries alone; it will hold at most five. [`quality/release/SCHEMA.md`](../quality/release/SCHEMA.md) documents both files. A final release keeps a whole matrix clean: promotion refuses a candidate whose scope is neither `full` nor `reachable` (`FINAL_SCOPES`, [`ci/release/release-records.mjs`](../ci/release/release-records.mjs)), whose list isn't empty, or whose `timingReported` lists any timing, and v1.0.0 promotes on `reachable`. Either scope's plan fits the release's three matrix jobs, up to 768 shards between them (**rc-quality-plan**, above).

## A preflight

[`rc-preflight.yml`](../.github/workflows/rc-preflight.yml) runs a candidate's quality gate on a commit of `main` with no tag, so the candidate's quality-gate verdict on that commit is known before it costs a candidate number. A release tag can't be moved or deleted, so a candidate that `rc-verify` refuses, say while `main`'s `gate` is red, is gone, and the next one is `rc.<N+1>`. A green preflight is that verdict alone. It doesn't cover `rc-verify`'s read of the `ci` push run on exactly that commit, green or red on listed records alone, the image build and attestation, `rc-smoke`'s start of the digest on each platform, both scans, the rehearsal, or promotion's empty baseline-pending list, and the candidate measures timing again. So preflight `main`'s tip, or a commit `main` was pushed at whose `ci` push run `rc-verify` takes: green, or red on listed records alone, on its first attempt. Dispatch it from `main` with the commit's full id:

```sh
gh workflow run rc-preflight.yml -f sha=<sha>
```

The run's title is `rc-preflight of <sha>`. Find a preflight by its title or its summary, never by `--commit`: its checks sit on `main`'s tip at dispatch, not on the commit it tests.

1. **preflight-verify** refuses anything but a full 40-character lowercase commit id (`git rev-parse <commit>`), a dispatch from anywhere but `main`, an id that names a tag object or anything else but a commit, a commit that isn't on `main` (it checks out `main`'s whole history and runs `git merge-base --is-ancestor` against it), and a commit whose own `release.yml` differs from the one at the run's commit, `$GITHUB_SHA`, which the summary names. It doesn't read the commit's `ci` push run, as `rc-verify` does; that's what the preflight is for.
2. **preflight-plan**, **preflight-quality-1** to **-3**, and **preflight-verdict** are `rc-quality-plan`, `rc-quality-1` to `-3`, and `rc-quality-verdict`, step for step, and [`ci/workflows.test.mjs`](../ci/workflows.test.mjs) holds them to `release.yml`'s: the same shard count and split from the plan, 19 at a time in the pinned Playwright image, the same scope file, the same timeouts, and the same verdict, `pnpm ci:quality-release --merged "$SHARDS" --shards "$SHARD_COUNT"`. A dispatch reads `rc-preflight.yml` at `main`'s tip and checks out the commit, so the preflight runs `main`'s current gate on the commit's code, and refuses when the commit's own `release.yml` differs, since a tag on it would get that one instead. The reports upload as `reports-quality-preflight-*` and each shard's verdict files as `verdict-quality-preflight-*`, the shards' kept for seven days and the verdict's for one.

Dispatch one preflight at a time, and not while a candidate runs: each takes 10 of the account's 20 job slots. One preflight runs at a time whatever its commit; a second dispatch waits, the running one is never cancelled, and a third replaces the one waiting, as GitHub's concurrency groups do. A failed shard can't be re-run to green, since the timing gate counts only a first attempt, so dispatch again. It holds `contents: read` and no secret, reads no cache, and never tags, builds an image, or publishes. Its verdict never counts for promotion: promote-verify reads only the tag's own `release.yml` run, so a commit that passed its preflight still needs a candidate whose run passes. Dispatch it outside the nightly too.

Before pushing the tag, and once the candidate's `ci` push run has completed, dry-run `rc-verify`'s two checks on the candidate, since a refusal costs its number. From a clean checkout of the candidate commit, with the `gh` login's token (it needs `contents: read` and `actions: read`, and the scripts send only GETs):

```sh
TAG=v1.0.0-rc.1 node ci/release/verify-scope.mjs &&
  TAG=v1.0.0-rc.1 SHA="$(git rev-parse HEAD)" GITHUB_REPOSITORY=keyurgolani/keyurgolani.name \
  GITHUB_TOKEN="$(gh auth token)" node ci/release/verify-rc.mjs
```

Tag only when both exit 0 and the second prints `eligible on its records list` (or, on a green run, `eligible`). It reads the same push run, jobs and artifact the tag's `rc-verify` will, so it also catches a cancelled browser shard. While the list names an entry, a re-run never counts, green or red, since only a first attempt does: fix what refused it and push a new candidate commit. Before tagging, list the `motion-stall-rerun` warnings that name `tests/e2e/motion-contract.spec.ts` on the candidate push run's four browser jobs, from their check-run annotations or each job summary's Stall reruns list (the harness's own self-tests are counted apart there, never in it), and send any to the coordinator: a stall that passed on its rerun still counts.

## Promotion

Pushing `vX.Y.Z` on the newest candidate's commit runs:

1. **classify**, as above.
2. **promote-verify** refuses unless a candidate for `X.Y.Z` exists, the newest one (the highest `N`) is on this commit, and its release run passed `rc-scan`, `rc-quality-verdict`, and `rc-tag`, and ended green, or red only on up to two shards GitHub lost, each stood in for by a green `rc-quality-standin` in the run's first attempt, which promote-check reads again from the run's jobs and the lost jobs' annotations (step 3, A shard GitHub loses), and [`tests/variants/baseline-pending.json`](../tests/variants/baseline-pending.json) on that commit lists no composition, so every first-party composition's screenshots have baselines, and its quality scope is `full` or `reachable` with an empty records list, so the candidate passed a whole matrix clean ([`ci/release/promote-check.mjs`](../ci/release/promote-check.mjs)). An older candidate never promotes. Cut a new one on the commit you want instead.
3. **promote-scan** resolves the candidate's GHCR tag to its digest, then verifies that digest's provenance attestation: signed by this repository's `release.yml`, on a GitHub-hosted runner, for the candidate's tag and this commit. Whatever the GHCR tag says, only the digest that run built gets through. It checks the provenance and SBOMs again and scans the image again, with that day's vulnerability database.
4. **promote** points `X.Y.Z` at the digest with `docker buildx imagetools create`, which copies the index by reference and builds nothing. It moves `X.Y`, `X`, and `latest` too, unless a final release already out is newer in that line, so a patch to an older line never moves them backwards ([`ci/release/tags.mjs`](../ci/release/tags.mjs)). It reads the tags again right before it moves anything, and runs one at a time across every final tag (the `release-promote` concurrency group), so two promotions never race for `latest`. GitHub keeps one waiting job per group, so a third final pushed while one promotion runs and another waits cancels the waiting one. Re-run that run's failed jobs, within GitHub's 30-day window. It's the only job that moves `latest`. Then it copies the same index by digest to the published package, `ghcr.io/keyurgolani/portfolio`, under the same tags, and checks the copy as promote-scan checked the build package: every tag resolves to the digest, the index is the source's byte for byte, with both platforms' images and both attestation manifests, the provenance and SBOMs pass [`ci/release/attestations.mjs`](../ci/release/attestations.mjs), and the signed provenance verifies for the candidate's tag and this commit ([The published package](#the-published-package)).
5. **promote-release** creates the GitHub Release with the same notes.

Promotion starts only from a final tag, and only an admin can create one: the release-tag-creation ruleset keeps the run's own token from creating `vX.Y.Z`, and a credential that could would put that power in every run that reads it. So the admin pushes the final tag on the candidate's commit as soon as the candidate's `rc-verify` passes, and GitHub finishes:

- The final tag's run starts at once. `promote-check` refuses it while the candidate's run is still going, since it promotes only a candidate whose release run has ended green (or red only on shards it stood in for), so that run publishes nothing.
- When the candidate's run reaches its end, `rc-promote-rerun` re-runs the final tag's release run on the same commit, and `promote-check` decides again, as for a final pushed then. A candidate that failed never gets there, so nothing is re-run and nothing is published.
- If the final's re-run doesn't promote, because it reached `promote-check` before the candidate's run had ended or GitHub refused the re-run, open the final tag's release run in Actions and choose **Re-run all jobs** once the candidate's run is green. That is the one manual step left.

Wait for `rc-verify` before pushing the final tag: a release tag can't be moved or deleted, so a final pushed on a commit whose candidate `rc-verify` refuses can never promote.

Don't wait much longer than that. `promote-scan` scans the candidate's digest again with that day's vulnerability database, so a final pushed days after its candidate passed can meet a fixable finding published since, and that final never promotes: its candidate can't be rebuilt, and its tag can't move. That happened to 1.0.1. Its final, pushed four days after `v1.0.1-rc.4` passed, failed `promote-scan` on new fixable High findings in the image's Alpine packages, so 1.0.1 was never published, and what it held shipped in 1.0.2 from a new candidate, whose build took the fixed packages.

## The published package

The build package, `ghcr.io/keyurgolani/keyurgolani.name`, is private. Every candidate is built, scanned, attested, and tagged there, and promotion moves its final tags there first. The published package, `ghcr.io/keyurgolani/portfolio`, is public, and holds only promoted releases: `promote` copies each one in by digest with no rebuild, under the same `X.Y.Z`, `X.Y`, `X`, and `latest` tags, and checks the copy before `promote-release` runs. A copy is the same index, so the digest, the provenance, and the SBOMs are the build package's, and the provenance still names this repository's `release.yml`. The package inherits the repository's visibility.

## Reproducibility

Image builds aren't byte-for-byte reproducible. The runtime stage runs `apk upgrade`, so a rebuild of the same commit picks up that day's Alpine packages and gets another digest. The digest a candidate built, attested, and scanned is the artifact of record, and promotion re-tags it rather than building again.

## Permissions

The workflow's token is `contents: read`. Each job that writes gets only what it writes, and only on a tag push:

| Job                | Writes                                 |
| ------------------ | -------------------------------------- |
| `rc-build`         | `packages`                             |
| `rc-merge`         | `packages`, `id-token`, `attestations` |
| `rc-tag`           | `packages`                             |
| `rc-release`       | `contents`, for the pre-release        |
| `rc-promote-rerun` | `actions`, to re-run the final's run   |
| `promote`          | `packages`, in both packages           |
| `promote-release`  | `contents`, for the release            |

`rc-verify`, `rc-quality-lost` and `promote-verify` add `actions: read`, and `rc-quality-lost` and `promote-verify` `checks: read`, to read a lost shard's annotations; `rc-smoke`, `rc-scan` and `promote-scan` add `packages: read` to pull the private package, and `promote-scan` and `promote` add `attestations: read`, to verify the candidate's and the published copy's provenance. No job reads or writes a cache: the installs are fresh, setup-node and setup-buildx run with their caches off, and no build names `cache-from`. No job uses a repository secret.

## The dry run

A pull request into `next` or `main` that changes `release.yml`, `ci/release/`, the `Dockerfile`, `.dockerignore`, `.grype.yaml`, or `pnpm-lock.yaml` runs the dry run. `dry-run-build` builds each platform natively on the same runners as `rc-build`, with the same provenance and SBOM settings, into an OCI layout it keeps as a one-day artifact. `dry-run` pushes both layouts by digest into a `registry:2` container on its runner, published on its loopback only, merges them there with the same helper as `rc-merge`, checks the attestations on the merged index, runs both scans, tags the digest `0.0.0-rc.1` and then promotes it to `0.0.0`, `0.0`, `0`, and `latest` in that registry, and renders the notes into the job summary. It holds `contents: read` and no secret, never logs in to GHCR, and attests nothing, since signing needs `id-token: write`.

Grype downloads its vulnerability database on the runner. The dry run is not a required check: `gate` is the only one.

## The rehearsal

`pnpm rehearse` ([`ci/rehearsal.mjs`](../ci/rehearsal.mjs)) rehearses an upgrade from a clean data directory, each row on what the one before it left:

1. **Old configs.** Frozen copies of `62a0f06`'s one-file portfolio, as YAML and JSON, and one in TOML ([`ci/fixtures/rehearsal/baseline/`](../ci/fixtures/rehearsal/baseline/)), are each refused by `portfolio-store import` with `legacy.document`, and nothing is written: the data directory stays empty, and `status` says `empty`.
2. **Migration.** `pnpm config:migrate` writes the new pair from the YAML and the JSON one. A second run over the new pair says there's nothing to migrate and writes nothing, and migrating the old file again writes the same bytes. The TOML one writes nothing at all.
3. **Import, publish, rollback.** `import --expect empty` makes the migrated pair revision 1, an edited pair becomes revision 2, and `rollback --to` makes revision 1 live again.
4. **A backup during a publish.** A publish from another process is held just before its pointer moves, holding the publication lock. `backup` started then gives up with `lock_timeout` and leaves nothing behind. The publish is killed with SIGKILL: revision 1 is still live, and `verify` passes on the store it died in. `backup` then succeeds, and `restore` into a clean directory serves the same live revision with its media, and passes `verify`.
5. **Last known good.** In clean restores, the newest revision is damaged three ways: a missing file, a bad hash, and a revision the build's validator rejects. `status` serves the last known good, `degraded`, with the reason, and `recover` makes it live.
6. **The image.** These rows need Docker and an image, `REHEARSAL_IMAGE`, so they run in CI, on an internal network, hardened as the Compose examples are, never pulling. A container there reaches no public address. Under `owner`, on an empty data volume, and under `read-only`, the image exits non-zero on the frozen YAML config with `legacy.document`, and owner's volume holds a valid empty store and nothing more: `store.json`, the server's claim, and the store's directories as the store's own layout names them, no revision, publication, or draft, and `status` naming no live revision. The server opens its store before it reads the source, where `portfolio-store` reads the source first (#130), and the next start's first-start import takes that empty store over (#3, item 3). The image's own `portfolio-store` imports the migrated pair and publishes revision 2, and `owner` reaches ready on it. Its name, canonical link, `og:url`, Open Graph image, sitemap, robots host, feed, and JSON-LD follow revision 2's identity and the origin, and never name the bundled sample, `example.com`, the build host, or a container path ([`ci/lib/identity.mjs`](../ci/lib/identity.mjs)). The owner signs in and rolls back to revision 1 in the app. With revision 1's files damaged, `owner` restarts on the last known good, `/api/ready` `degraded`, and logs `store.catalog.degraded`.
7. **The previous image.** The previous release's image (the PR base's on a pull request), built in the job from `REHEARSAL_PREVIOUS_REF`, imports the old site and backs it up. The new image publishes on that store, as an upgrade would. Then the previous image, with the pre-upgrade backup restored into a new volume, serves the old site.
8. **Identity under read-only and demo.** `read-only` on revision 2's pair publishes the same identity on its origin. `demo` shows the bundled sample alone, on the demo origin: the sample's name, no JSON-LD, an empty sitemap, no feed, `noindex`, and no fixture's name anywhere on the page.

Every row runs on the default composition, `editorial-evidence`, which the run first proves registered by importing the bundled sample pair with the build's own `portfolio-store`. No row is pending. One that has to wait on something again is declared with what it waits on, and the run fails once that lands while it still waits.

Every command runs with an empty `HOME`, its own `TMPDIR`, `TZ=UTC`, no token, and the test harness's egress guard, which fails a row on any request outside the machine; the containers run on an internal network, hardened as the Compose examples are. A per-run canary in every command's environment, another in revision 2's content, and the owner password and hash the image's `hash-password --stdin` makes for the run never appear in any output or report. The reports go to `reports/rehearsal/`.

CI's `rehearsal` job runs it on a pull request whose changes select it (the rehearsal, the store, its command line and what it runs on, the migration, and every complete run), on the image the `image` job built, with the base tip as the previous release. `rc-rehearsal` runs the same script and rows on every release candidate, and differs only in where the images come from: an image of the tagged commit it builds itself, and the previous release from [`ci/release/previous-release.mjs`](../ci/release/previous-release.mjs): the newest final release in the commit's history that ships the revision store, or the commit's parent until one does. It fails when such releases exist but none is in the history.

## Scans

[`ci/release/scan-gate.mjs`](../ci/release/scan-gate.mjs) reads Grype's JSON and decides. Grype itself is pinned by version and SHA-256 ([`ci/release/install-grype.mjs`](../ci/release/install-grype.mjs)), and [`.grype.yaml`](../.grype.yaml) refuses a database more than five days old.

- **The image** fails on a Critical or High finding that has a fix, on either platform. A finding with no fix yet is counted in the summary and doesn't fail.
- **Production dependencies** are apps/web's run-time tree, read from `pnpm-lock.yaml` ([`ci/release/prod-deps.mjs`](../ci/release/prod-deps.mjs)): its dependencies, the workspace packages it links and theirs, and none of anyone's devDependencies. The scan fails on a High or Critical finding there that the baseline doesn't have, fixable or not. The baseline is the PR's base on a dry run. On a candidate it's the newest `vX.Y.Z` tag before the commit that has a published GitHub Release ([`ci/release/baseline.mjs`](../ci/release/baseline.mjs)), so a stray tag such as `v2.0.0-beta.1` never becomes one. CI's `deps-scan` job runs the same scan, with the candidate's baseline, on every complete `ci.yml` run ([`ci/release/deps-scan.mjs`](../ci/release/deps-scan.mjs)), so a finding is red on main before a candidate is tagged.

The image scan never uses a baseline: it always fails on a fixable Critical or High finding, unless an unexpired exception covers it.

**The first candidate.** Before the first final release the dependency scan has no baseline, so every High or Critical finding in the production dependencies counts as new. The runtime-refresh PR has to land before the first `v1.0.0-rc.1`.

Exceptions live in one place. `.grype.yaml` sets the app-update and database checks and nothing else, and `scan-gate` refuses a report in which Grype ignored a match by its own rules.

### What the logs show

Run logs, job summaries, and annotations are public, on tag runs too. They show pass or fail and a count per category (failing, let through by an exception, no fix yet, already in the baseline) and per severity, never a finding's id, package, version, or fix. The full report, with Grype's JSON, goes to the run's `reports-release-*` artifact, kept for one day. To see the findings after that, run Grype against the digest with your own Grype install, logged in to GHCR while the package is private:

```sh
grype ghcr.io/<owner>/<repo>@sha256:<digest> --platform linux/amd64
grype ghcr.io/<owner>/<repo>@sha256:<digest> --platform linux/arm64
```

### Scan exceptions

[`ci/release/scan-exceptions.yml`](../ci/release/scan-exceptions.yml) lets a finding through for a while:

```yaml
exceptions:
  - id: CVE-2026-12345
    package: openssl
    platform: linux/arm64
    version: 3.5.1-r0
    reason: Only the server's outbound TLS uses it, and the fixed apk isn't in the base image yet.
    owner: keyurgolani
    expires: 2026-12-31
```

An entry matches a finding by its id, or one of the aliases Grype lists, in the named package. It needs all five fields, and `expires` is a date no more than 90 days out. It may also name a `platform`, one the release scans (`linux/amd64` or `linux/arm64`, from Grype's own report of the image), and a `version`, the package's version exactly as Grype reports it. Then it covers that finding only on that platform and at that version: an arm64-only fix that's late, such as busybox's on Alpine's aarch64 mirror for v1.0.2, never lets the same finding through on amd64, or at a version the reason doesn't speak for. A dependency finding has no platform, so an entry that names one never covers it. Once that date passes, the entry fails every scan, and the unit tests too, whether or not the finding is still there, so an exception is renewed with a reason or removed. It never quietly outlives its reason.

## Owner steps

- **Preflight, if you want the quality gate's verdict first.** `gh workflow run rc-preflight.yml -f sha=<sha>` on the commit you mean to tag, `main`'s tip or a commit `main` was pushed at whose `ci` push run is green, or red on listed records alone ([A preflight](#a-preflight)). A green preflight is the candidate's quality-gate verdict alone, not the release's.

- **Push the tags.** From an up-to-date `main`, once its `ci` push run is green or red on listed records alone, and the dry run of `rc-verify` ([A preflight](#a-preflight)) prints eligible:

  ```sh
  git tag -a v1.0.0-rc.1 -m "v1.0.0-rc.1" <commit>
  git push origin v1.0.0-rc.1
  ```

  A final, `vX.Y.Z`, promotes only a candidate whose scope is a whole matrix, `full` or `reachable`, with an empty records list and no `timingReported`; v1.0.0 promotes on `reachable` ([The quality scope](#the-quality-scope)). Push it on that candidate's commit once its release run passes, and never on a candidate that can't promote: a release tag can't be moved or deleted.

- **Promote a candidate.** Push the final tag on the candidate's commit once its `rc-verify` passes, and GitHub does the rest ([Promotion](#promotion)). From any machine with the GitHub CLI and no clone:

  ```sh
  gh api repos/keyurgolani/keyurgolani.name/git/refs -f ref=refs/tags/vX.Y.Z -f sha=<the candidate's commit>
  ```

  or with git, as above. Once the candidate's run is green, its last job re-runs the final's run, which promotes, copies to the published package, and creates the release. If that re-run doesn't promote, choose **Re-run all jobs** on the final tag's release run in Actions. Don't create the tag from the web's Draft a new release: publishing that creates the release with the tag, and `promote-release` then refuses to create it again.

- **Apply the two tag rulesets.** [`release-tags.json`](../.github/rulesets/release-tags.json) keeps release tags (`v[0-9]*`) from moving or being deleted, with no bypass. [`release-tag-creation.json`](../.github/rulesets/release-tag-creation.json) lets only a repository admin create one. They're separate so the admin bypass on creation never reaches the other rules.

- **GHCR visibility.** The build package stays private: a pull from it needs `docker login ghcr.io` with a token that has `read:packages`. The published package is public, so anyone pulls a release by digest with no login ([The published package](#the-published-package)).
- **Environments.** The release jobs don't use one. To require an approval before an image is published, add a `release` environment with required reviewers and name it on `rc-build`, `rc-merge`, and `promote`.

## Pull by digest

Pull the digest the notes name, so what runs is what was built and scanned:

```sh
docker pull ghcr.io/keyurgolani/portfolio@sha256:<digest>
```

That's the published package, with no login. In Compose, put the same `image: ghcr.io/keyurgolani/portfolio@sha256:<digest>` in the service. A version tag such as `1.2.0` resolves to the same digest, and a later patch can move `1.2`, `1`, and `latest`.

## Verify an image

The signed provenance, with the GitHub CLI:

```sh
gh attestation verify oci://ghcr.io/keyurgolani/portfolio@sha256:<digest> \
  --repo keyurgolani/keyurgolani.name \
  --signer-workflow keyurgolani/keyurgolani.name/.github/workflows/release.yml
```

`--repo` is the repository that signed it, not the package.

Add `--source-ref refs/tags/vX.Y.Z-rc.N` to pin the candidate it came from. BuildKit's provenance and SBOMs travel in the index:

```sh
docker buildx imagetools inspect ghcr.io/keyurgolani/portfolio@sha256:<digest> --format '{{ json .Provenance }}'
docker buildx imagetools inspect ghcr.io/keyurgolani/portfolio@sha256:<digest> --format '{{ json .SBOM }}'
```

## Not here yet

Release versioning (the tag matching `package.json`, and a `release.json` on each release), native arm64 runners, a freshness gate on the scheduled workflow, and the gate for the first final release are in the backlog. So are the profile container checks against the candidate's digest, and the rehearsal's store migration and blue-green cutover.
