// Structural checks on .github/workflows/release.yml that actionlint,
// zizmor, and #11's static workflow check don't make: its triggers, who
// holds which write permission, that the dry run never reaches GHCR or a
// secret, that nothing reads a cache, and that only promotion moves latest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { STANDIN_CAP } from './lost-shards.mjs';

const SOURCE = readFileSync(
  new URL('../../.github/workflows/release.yml', import.meta.url),
  'utf8',
);
const WORKFLOW = parse(SOURCE);
const JOBS = WORKFLOW.jobs;
const TAG_IF =
  /^\$\{\{ github\.ref_type == 'tag'( && needs\.classify\.outputs\.kind == '(rc|final)')? \}\}$/;
// rc-quality's three matrix jobs: one matrix makes at most 256 jobs (tests/quality/lib/full-shards.ts).
const QUALITY_JOBS = ['rc-quality-1', 'rc-quality-2', 'rc-quality-3'];
// rc-quality's job once more, for the shards whose runner GitHub lost (ci/release/lost-shards.mjs),
// and the job that finds them.
const STANDIN = 'rc-quality-standin';
const LOST = 'rc-quality-lost';
/** Every job that runs a release shard: rc-quality's three and the stand-in. */
const SHARD_JOBS = [...QUALITY_JOBS, STANDIN];
// The candidate's jobs after its quality gate run on their own needs' results, not on success():
// a lost shard's job stays failed, and the gate stood in for it.
const AFTER_GATE = ['rc-tag', 'rc-release', 'rc-promote-rerun'];
/** The condition of a candidate's job that runs once every need of `needs` succeeded. */
const allSucceeded = (needs) =>
  `\${{ !cancelled() && github.ref_type == 'tag' && needs.classify.outputs.kind == 'rc' && ${needs
    .map((need) => `needs.${need}.result == 'success'`)
    .join(' && ')} }}`;
const RC_JOBS = [
  'rc-verify',
  'rc-quality-plan',
  ...QUALITY_JOBS,
  LOST,
  STANDIN,
  'rc-quality-verdict',
  'rc-rehearsal',
  'rc-build',
  'rc-merge',
  'rc-scan',
  'rc-smoke',
  'rc-tag',
  'rc-release',
  'rc-promote-rerun',
];
const FINAL_JOBS = ['promote-verify', 'promote-scan', 'promote', 'promote-release'];
const DRY_RUN_JOBS = ['dry-run-build', 'dry-run'];
// Each platform's build leg, and the job that merges the two legs' indexes.
const BUILD_JOBS = { 'dry-run-build': 'dry-run', 'rc-build': 'rc-merge' };
const LEGS = [
  { arch: 'amd64', runner: 'ubuntu-24.04' },
  { arch: 'arm64', runner: 'ubuntu-24.04-arm' },
];
const stepsOf = (id) => JOBS[id].steps ?? [];
/** A step that pushes or tags an image, in any form a workflow can write it. */
const PUSHES =
  /docker (push|tag)\b|--push\b|buildx (build|imagetools)|build-push-action|retag\.mjs|merge-index\.mjs/;
/** rc-rehearsal's steps that build an image, by name. */
const rehearsalBuilds = () =>
  stepsOf('rc-rehearsal')
    .filter((s) => /docker (build|buildx)|build-push-action/.test(`${s.run ?? ''} ${s.uses ?? ''}`))
    .map((s) => s.name);
const uses = (id, action) => stepsOf(id).filter((s) => (s.uses ?? '').startsWith(`${action}@`));
const writes = (job) =>
  Object.entries(job.permissions ?? {})
    .filter(([, level]) => level === 'write')
    .map(([scope]) => scope)
    .sort();

test('release runs on v[0-9]* tag pushes and on pull requests, with no manual trigger', () => {
  assert.deepEqual(Object.keys(WORKFLOW.on).sort(), ['pull_request', 'push']);
  assert.deepEqual(WORKFLOW.on.push, { tags: ['v[0-9]*'] });
  assert.ok(!('branches' in WORKFLOW.on.push), 'no branch push publishes');
  assert.ok(!('workflow_dispatch' in WORKFLOW.on));
  assert.doesNotMatch(SOURCE, /workflow_dispatch|workflow_call|pull_request_target|workflow_run/);
  assert.deepEqual(WORKFLOW.on.pull_request.branches, ['main', 'next']);
  for (const path of [
    '.github/workflows/release.yml',
    'ci/release/**',
    'Dockerfile',
    '.dockerignore',
    '.grype.yaml',
    'pnpm-lock.yaml',
  ]) {
    assert.ok(WORKFLOW.on.pull_request.paths.includes(path), path);
  }
});

test('the workflow token is contents: read, and each write is a tag-gated job of its own', () => {
  assert.deepEqual(WORKFLOW.permissions, { contents: 'read' });
  const holders = Object.fromEntries(
    Object.entries(JOBS)
      .filter(([, job]) => writes(job).length > 0)
      .map(([id, job]) => [id, writes(job)]),
  );
  assert.deepEqual(holders, {
    'rc-build': ['packages'],
    'rc-merge': ['attestations', 'id-token', 'packages'],
    'rc-tag': ['packages'],
    'rc-release': ['contents'],
    'rc-promote-rerun': ['actions'],
    promote: ['packages'],
    'promote-release': ['contents'],
  });
  for (const id of Object.keys(JOBS)) {
    if (DRY_RUN_JOBS.includes(id)) continue;
    // The quality jobs' own conditions and those after the gate, held exactly below, start with the tag's.
    if ([...SHARD_JOBS, LOST, 'rc-quality-verdict', ...AFTER_GATE].includes(id)) {
      assert.match(
        JOBS[id].if,
        /github\.ref_type == 'tag' && needs\.classify\.outputs\.kind == 'rc'/,
      );
      continue;
    }
    assert.match(JOBS[id].if, TAG_IF, `${id} runs on tag pushes only`);
  }
  for (const id of RC_JOBS) assert.match(JOBS[id].if, /kind == 'rc'/, id);
  for (const id of FINAL_JOBS) assert.match(JOBS[id].if, /kind == 'final'/, id);
});

test('the dry run holds contents: read, no secret, and never reaches GHCR', () => {
  assert.equal(JOBS['dry-run-build'].if, "${{ github.event_name == 'pull_request' }}");
  // After a failed leg too: Grype still installs, and the dependency scan
  // still reports.
  assert.deepEqual(JOBS['dry-run'].needs, ['dry-run-build']);
  assert.equal(JOBS['dry-run'].if, "${{ !cancelled() && github.event_name == 'pull_request' }}");
  const step = (name) => stepsOf('dry-run').find((s) => s.name === name);
  assert.equal(step('Install Grype').if, '${{ !cancelled() }}');
  assert.match(step('Scan the production dependencies against the base').if, /!cancelled\(\)/);
  for (const id of DRY_RUN_JOBS) {
    const text = JSON.stringify(JOBS[id]);
    assert.equal(JOBS[id].permissions, undefined, `${id} keeps the workflow's contents: read`);
    assert.doesNotMatch(text, /secrets\.|github\.token|GITHUB_TOKEN|GH_TOKEN/, id);
    assert.doesNotMatch(text, /ghcr\.io/, id);
    assert.deepEqual(uses(id, 'docker/login-action'), [], id);
    assert.deepEqual(uses(id, 'actions/attest-build-provenance'), [], id);
    assert.doesNotMatch(text, /gh release|gh attestation/, id);
  }
  // The legs hand over their OCI layouts as one-day artifacts.
  const [layout] = uses('dry-run-build', 'actions/upload-artifact');
  assert.equal(layout.with.name, 'oci-dry-run-${{ matrix.arch }}');
  assert.equal(layout.with['retention-days'], 1);
  assert.equal(uses('dry-run', 'actions/download-artifact')[0].with.pattern, 'oci-dry-run-*');
  assert.equal(JOBS['dry-run-build'].services, undefined, 'the legs need no registry');
  // Its registry is the service on the runner, published on loopback only.
  const job = JOBS['dry-run'];
  assert.equal(job.env.IMAGE, 'localhost:5000/portfolio');
  assert.match(job.services.registry.image, /^registry:2\.\d+\.\d+@sha256:[0-9a-f]{64}$/);
  assert.deepEqual(job.services.registry.ports, ['127.0.0.1:5000:5000']);
  // The workflow's env names no secret either.
  assert.doesNotMatch(JSON.stringify(WORKFLOW.env), /secrets/);
});

test("the candidate's quality gate holds contents: read and no secret, and rc-tag waits on it", () => {
  for (const id of ['rc-quality-plan', ...SHARD_JOBS, 'rc-quality-verdict']) {
    assert.equal(JOBS[id].permissions, undefined, `${id} keeps the workflow's contents: read`);
    assert.doesNotMatch(
      JSON.stringify(JOBS[id]),
      /secrets\.|github\.token|GITHUB_TOKEN|GH_TOKEN/,
      id,
    );
    assert.deepEqual(uses(id, 'docker/login-action'), [], id);
  }
  // tests/quality/full-shards.test.ts holds its shards, timeout, and commands.
  assert.ok(JOBS['rc-tag'].needs.includes('rc-quality-verdict'));
  // rc-quality-lost reads the run's jobs, artifacts and annotations, and holds nothing else: its
  // token reaches one step, the one that reads them, and no registry.
  const lost = JOBS[LOST];
  assert.deepEqual(lost.permissions, { contents: 'read', actions: 'read', checks: 'read' });
  assert.equal(lost.env, undefined, 'no job-wide env, so the token reaches one step');
  const holding = stepsOf(LOST).filter((each) =>
    /github\.token|GITHUB_TOKEN/.test(JSON.stringify(each)),
  );
  assert.deepEqual(
    holding.map((each) => each.run),
    ['node ci/release/lost-shards.mjs find'],
  );
  assert.doesNotMatch(JSON.stringify(lost), /secrets\./);
  assert.deepEqual(uses(LOST, 'docker/login-action'), []);
});

test("rc-quality's three matrix jobs are one job but for their id, shard list and max-parallel, and the verdict runs only when each passed or was handed no shard", () => {
  const plan = JOBS['rc-quality-plan'];
  assert.deepEqual(plan.outputs, {
    count: '${{ steps.count.outputs.count }}',
    shards1: '${{ steps.count.outputs.shards1 }}',
    shards2: '${{ steps.count.outputs.shards2 }}',
    shards3: '${{ steps.count.outputs.shards3 }}',
  });
  const own = (id, at) => ({
    if: `\${{ github.ref_type == 'tag' && needs.classify.outputs.kind == 'rc' && needs.rc-quality-plan.outputs.shards${at} != '[]' }}`,
    shard: `\${{ fromJSON(needs.rc-quality-plan.outputs.shards${at}) }}`,
  });
  // 7, 6, and 6 at once: 19 together, so 1 of the account's 20 job slots stays free during a release.
  const parallel = QUALITY_JOBS.map((id) => JOBS[id].strategy['max-parallel']);
  assert.deepEqual(parallel, [7, 6, 6]);
  const [first, ...others] = QUALITY_JOBS.map((id, at) => {
    const job = structuredClone(JOBS[id]);
    assert.deepEqual(
      { if: job.if, shard: job.strategy.matrix.shard },
      own(id, at + 1),
      `${id} runs the shards rc-quality-plan hands it, and skips with none`,
    );
    delete job.if;
    delete job.strategy.matrix.shard;
    delete job.strategy['max-parallel'];
    return job;
  });
  for (const [at, job] of others.entries()) assert.deepEqual(job, first, QUALITY_JOBS[at + 1]);
  // Every job's shards upload under one pattern, by their number in the whole plan.
  assert.match(SOURCE, /name: reports-quality-release-\$\{\{ matrix\.shard \}\}/);
  const job = (k) => `needs.rc-quality-${k}.result`;
  const handed = (k) => `needs.rc-quality-plan.outputs.shards${k}`;
  // Or it failed, and rc-quality-lost found only shards GitHub lost, and their stand-ins passed.
  const stood = `needs.${LOST}.result == 'success' && needs.${STANDIN}.result == 'success'`;
  assert.equal(
    JOBS['rc-quality-verdict'].if,
    `\${{ !cancelled() && github.ref_type == 'tag' && needs.classify.outputs.kind == 'rc' && needs.rc-quality-plan.result == 'success' && ${[
      1, 2, 3,
    ]
      .map(
        (k) =>
          `(${job(k)} == 'success' || (${job(k)} == 'skipped' && ${handed(k)} == '[]') || (${job(k)} == 'failure' && ${stood}))`,
      )
      .join(' && ')} }}`,
  );
  // The stand-in is rc-quality's job but for its name, its condition, its needs, and its shards,
  // the ones rc-quality-lost hands it, at most STANDIN_CAP of them, all at once.
  const standin = structuredClone(JOBS[STANDIN]);
  assert.equal(
    standin.name,
    'rc-quality-standin (${{ matrix.shard }}/${{ needs.rc-quality-plan.outputs.count }})',
  );
  assert.equal(
    standin.if,
    `\${{ !cancelled() && github.ref_type == 'tag' && needs.classify.outputs.kind == 'rc' && needs.${LOST}.result == 'success' }}`,
  );
  assert.deepEqual(standin.needs, ['classify', 'rc-quality-plan', LOST]);
  assert.equal(standin.strategy.matrix.shard, `\${{ fromJSON(needs.${LOST}.outputs.shards) }}`);
  assert.equal(standin.strategy['max-parallel'], STANDIN_CAP);
  const shardJob = structuredClone(JOBS['rc-quality-1']);
  for (const each of [standin, shardJob]) {
    for (const key of ['name', 'if', 'needs']) delete each[key];
    delete each.strategy.matrix.shard;
    delete each.strategy['max-parallel'];
  }
  assert.deepEqual(
    standin,
    shardJob,
    'the stand-in runs the shard as rc-quality does, step for step',
  );
  // rc-quality-lost runs only once a quality job failed, after all three, and hands on the shards.
  assert.equal(
    JOBS[LOST].if,
    `\${{ !cancelled() && github.ref_type == 'tag' && needs.classify.outputs.kind == 'rc' && needs.rc-quality-plan.result == 'success' && (${[
      1, 2, 3,
    ]
      .map((k) => `${job(k)} == 'failure'`)
      .join(' || ')}) }}`,
  );
  assert.deepEqual(JOBS[LOST].outputs, {
    shards: '${{ steps.find.outputs.shards }}',
    standins: '${{ steps.find.outputs.standins }}',
  });
  const find = stepsOf(LOST).find((each) => each.id === 'find');
  assert.deepEqual(find.env, {
    GITHUB_TOKEN: '${{ github.token }}',
    SHARD_COUNT: '${{ needs.rc-quality-plan.outputs.count }}',
  });
  // The verdict records the stand-ins, when there were any, in its reports and summary.
  const record = stepsOf('rc-quality-verdict').find((each) =>
    /lost-shards\.mjs record/.test(each.run ?? ''),
  );
  assert.deepEqual(record, {
    name: 'Record the shards stood in for',
    if: `\${{ needs.${LOST}.result == 'success' }}`,
    env: { STANDINS: `\${{ needs.${LOST}.outputs.standins }}` },
    run: 'node ci/release/lost-shards.mjs record reports/quality/standins.json',
  });
  // And it judges the merged plan whole: every shard of the count, every job's.
  const merge = stepsOf('rc-quality-verdict').find((each) =>
    /pnpm ci:quality-release/.test(each.run ?? ''),
  );
  assert.equal(merge.run, 'pnpm ci:quality-release --merged "$SHARDS" --shards "$SHARD_COUNT"');
  assert.equal(merge.env.SHARD_COUNT, '${{ needs.rc-quality-plan.outputs.count }}');
});

test('each platform builds once, natively on its own runner, with mode=max provenance and an SBOM', () => {
  for (const id of Object.keys(BUILD_JOBS)) {
    const job = JOBS[id];
    assert.deepEqual(job.strategy.matrix, { include: LEGS }, id);
    assert.equal(job['runs-on'], '${{ matrix.runner }}', id);
    const builds = uses(id, 'docker/build-push-action');
    assert.equal(builds.length, 1, `${id} builds once`);
    const { with: input } = builds[0];
    assert.equal(input.platforms, 'linux/${{ matrix.arch }}', "one platform, the runner's own");
    assert.equal(input.provenance, 'mode=max');
    assert.equal(input.sbom, true);
    assert.doesNotMatch(input.outputs, /:[\w.-]+,|tags=/, 'no tag at build time');
    assert.equal(input.tags, undefined);
    assert.equal(input['cache-from'], undefined);
    assert.equal(input['cache-to'], undefined);
    // Each leg hands its digest on under its own name.
    assert.deepEqual(job.outputs, {
      'digest-amd64': '${{ steps.digest.outputs.digest-amd64 }}',
      'digest-arm64': '${{ steps.digest.outputs.digest-arm64 }}',
    });
    const record = stepsOf(id).find((s) => s.id === 'digest');
    assert.equal(record.env.DIGEST, '${{ steps.build.outputs.digest }}');
    assert.equal(record.run, 'echo "digest-$ARCH=$DIGEST" >> "$GITHUB_OUTPUT"');
  }
  // The candidate's legs push to GHCR by digest; the dry run's write layouts.
  assert.match(uses('rc-build', 'docker/build-push-action')[0].with.outputs, /push-by-digest=true/);
  assert.equal(
    uses('dry-run-build', 'docker/build-push-action')[0].with.outputs,
    'type=oci,dest=${{ runner.temp }}/oci,tar=false',
  );
  assert.equal(WORKFLOW.env.PLATFORMS, 'linux/amd64,linux/arm64');
  // Nothing else builds an image, but rc-rehearsal's local one of the
  // tagged commit, which it never pushes (its own test, below).
  for (const id of Object.keys(JOBS)) {
    if (id in BUILD_JOBS) continue;
    if (id === 'rc-rehearsal') {
      // Its one local build, and nothing that pushes or tags it.
      assert.deepEqual(rehearsalBuilds(), ['Build the image from the tagged commit'], id);
      assert.doesNotMatch(JSON.stringify(JOBS[id]), PUSHES, id);
      continue;
    }
    assert.deepEqual(uses(id, 'docker/build-push-action'), [], id);
    assert.doesNotMatch(JSON.stringify(JOBS[id]), /docker (build|push) |buildx build /, id);
  }
});

test('no job emulates a platform: QEMU is gone', () => {
  assert.doesNotMatch(SOURCE, /setup-qemu-action|binfmt|qemu/i);
});

test('the merge job merges both legs by digest, then checks and attests the merged index', () => {
  for (const [leg, id] of Object.entries(BUILD_JOBS)) {
    assert.ok(JOBS[id].needs.includes(leg), `${id} needs ${leg}`);
    const steps = stepsOf(id);
    const merge = steps.findIndex((s) => s.id === 'merge');
    assert.ok(merge >= 0, id);
    assert.equal(steps[merge].env.AMD64, `\${{ needs.${leg}.outputs.digest-amd64 }}`);
    assert.equal(steps[merge].env.ARM64, `\${{ needs.${leg}.outputs.digest-arm64 }}`);
    assert.match(
      steps[merge].run,
      /^node ci\/release\/merge-index\.mjs "\$IMAGE" "\$AMD64" "\$ARM64"$/m,
    );
    // The merge runs on buildx's pinned imagetools, as every setup-buildx.
    const buildx = steps.findIndex((s) => /^docker\/setup-buildx-action@/.test(s.uses ?? ''));
    assert.ok(buildx >= 0 && buildx < merge, `${id} sets up buildx before the merge`);
    // The provenance and SBOM check reads the merged index.
    const check = steps.find((s) => /attestations\.mjs/.test(s.run ?? ''));
    assert.ok(steps.indexOf(check) > merge, id);
    assert.equal(check.env.DIGEST, '${{ steps.merge.outputs.digest }}', id);
    assert.equal(JOBS[id].env?.DIGEST, undefined, id);
  }
  assert.deepEqual(JOBS['rc-merge'].outputs, { digest: '${{ steps.merge.outputs.digest }}' });
  // The attestation is on the merged digest, and only there.
  const attests = Object.keys(JOBS).flatMap((id) =>
    uses(id, 'actions/attest-build-provenance').map((s) => ({ id, ...s.with })),
  );
  assert.equal(attests.length, 1);
  assert.equal(attests[0].id, 'rc-merge');
  assert.equal(attests[0]['subject-digest'], '${{ steps.merge.outputs.digest }}');
  // Everything after the merge takes the merged digest.
  assert.equal(JOBS['rc-scan'].env.DIGEST, '${{ needs.rc-merge.outputs.digest }}');
  for (const id of ['rc-tag', 'rc-release']) {
    const digests = stepsOf(id)
      .map((s) => s.env?.DIGEST)
      .filter(Boolean);
    assert.deepEqual(digests, ['${{ needs.rc-merge.outputs.digest }}'], id);
  }
  assert.doesNotMatch(SOURCE, /needs\.rc-build\.outputs\.digest[^-]/);
});

test('no release job reads or writes a cache', () => {
  for (const [id, job] of Object.entries(JOBS)) {
    for (const step of job.steps) {
      const action = (step.uses ?? '').split('@')[0];
      assert.doesNotMatch(action, /^actions\/cache/, id);
      assert.ok(
        !action.startsWith('./'),
        `${id} uses no local action, the shared install's cache included`,
      );
      if (action === 'actions/setup-node')
        assert.equal(step.with['package-manager-cache'], false, id);
      if (action === 'docker/setup-buildx-action')
        assert.equal(step.with['cache-binary'], false, id);
      if (action === 'docker/setup-qemu-action') assert.equal(step.with['cache-image'], false, id);
    }
  }
  assert.doesNotMatch(JSON.stringify(WORKFLOW), /cache-from|cache-to|type=gha|actions\/cache/);
});

test('only promote moves latest, one at a time, through targets it reads again just before', () => {
  const retags = Object.entries(JOBS)
    .filter(([, job]) => job.steps.some((s) => /ci\/release\/retag\.mjs/.test(s.run ?? '')))
    .map(([id]) => id)
    .sort();
  assert.deepEqual(retags, ['dry-run', 'promote', 'rc-tag']);
  const step = (id) => stepsOf(id).find((s) => /retag\.mjs/.test(s.run ?? ''));
  const steps = stepsOf('promote');
  const recheck = steps.findIndex((s) => s.id === 'targets');
  assert.match(steps[recheck].run, /node ci\/release\/tags\.mjs --targets/);
  assert.equal(recheck, steps.indexOf(step('promote')) - 1, 'read right before the retag');
  assert.equal(step('promote').env.TARGETS, '${{ steps.targets.outputs.targets }}');
  assert.equal(uses('promote', 'actions/checkout')[0].with['fetch-depth'], 0, 'it sees every tag');
  assert.deepEqual(JOBS.promote.concurrency, {
    group: 'release-promote',
    'cancel-in-progress': false,
  });
  assert.equal(step('rc-tag').env.RC_TAG, '${{ needs.classify.outputs.rc-tag }}');
  // Of the jobs that log in to GHCR, only promote names latest or the targets.
  for (const [id, job] of Object.entries(JOBS)) {
    if (id === 'promote' || uses(id, 'docker/login-action').length === 0) continue;
    const text = JSON.stringify(job.steps);
    assert.doesNotMatch(text, /latest|outputs\.targets/, id);
  }
});

test('promote copies the promoted index by digest to the published package under the same tags, then checks the copy as the build package was checked', () => {
  const job = JOBS.promote;
  assert.equal(job.env.PUBLISHED, 'ghcr.io/keyurgolani/portfolio');
  // The copy pushes, so promote holds packages: write; the copy's attestation check reads.
  assert.deepEqual(job.permissions, {
    contents: 'read',
    packages: 'write',
    attestations: 'read',
  });
  const steps = stepsOf('promote');
  const at = (pattern) => steps.findIndex((s) => pattern.test(s.run ?? ''));
  const retag = at(/ci\/release\/retag\.mjs/);
  const copy = at(/imagetools create/);
  const tags = at(/cmp /);
  const attests = at(/ci\/release\/attestations\.mjs/);
  const verify = at(/gh attestation verify/);
  assert.ok(retag >= 0 && copy === retag + 1, 'the copy comes right after the build package moves');
  assert.ok(tags > copy && attests > tags && verify > attests, 'then the checks, in order');
  // The same targets the build package just moved to, from the same digest, by reference.
  assert.equal(steps[copy].env.TARGETS, '${{ steps.targets.outputs.targets }}');
  assert.equal(steps[copy].env.DIGEST, '${{ needs.promote-scan.outputs.digest }}');
  assert.equal(steps[copy].env.SOURCE, '${{ needs.classify.outputs.image }}');
  assert.match(steps[copy].run, /--tag "\$PUBLISHED:\$tag"/);
  assert.match(steps[copy].run, /"\$SOURCE@\$DIGEST"/);
  // Every tag is the digest, and the index is the source's byte for byte: two images, two attestation manifests.
  const check = steps[tags].run;
  for (const line of [
    /docker buildx imagetools inspect "\$PUBLISHED:\$tag"/,
    /test "\$got" = "\$DIGEST"/,
    /cmp "\$RUNNER_TEMP\/published-index\.json" "\$RUNNER_TEMP\/source-index\.json"/,
    /test "\$\(grep -c \$'\\timage\$' "\$RUNNER_TEMP\/entries\.tsv"\)" = 2/,
    /test "\$\(grep -c \$'\\tattestation-manifest\$' "\$RUNNER_TEMP\/entries\.tsv"\)" = 2/,
    /\^linux\/amd64\\timage\$/,
    /\^linux\/arm64\\timage\$/,
  ]) {
    assert.match(check, line);
  }
  assert.match(steps[attests].run, /"\$PUBLISHED@\$DIGEST" --format '\{\{ json \.Provenance \}\}'/);
  assert.match(steps[attests].run, /"\$PUBLISHED@\$DIGEST" --format '\{\{ json \.SBOM \}\}'/);
  // The copy's signed provenance names the candidate's tag and this commit, as promote-scan's does.
  assert.match(steps[verify].run, /gh attestation verify "oci:\/\/\$PUBLISHED@\$DIGEST"/);
  assert.match(steps[verify].run, /--source-ref "\$SOURCE_REF"/);
  assert.match(steps[verify].run, /--source-digest "\$SHA"/);
  assert.match(steps[verify].run, /--deny-self-hosted-runners/);
  assert.equal(steps[verify].env.SOURCE_REF, '${{ needs.promote-verify.outputs.source-ref }}');
  assert.equal(steps[verify].env.GH_TOKEN, '${{ github.token }}');
  // No other job names the published package.
  for (const [id, other] of Object.entries(JOBS)) {
    if (id === 'promote') continue;
    assert.doesNotMatch(JSON.stringify(other), /keyurgolani\/portfolio\b/, id);
  }
});

test("once a candidate's release is out, rc-promote-rerun re-runs its final tag's release run on the same commit, and does nothing else", () => {
  const job = JOBS['rc-promote-rerun'];
  // It asks GitHub to run the final's promotion again, and promote-check still decides.
  assert.deepEqual(job.permissions, { contents: 'read', actions: 'write' });
  assert.equal(job.if, allSucceeded(['classify', 'rc-release']));
  const steps = stepsOf('rc-promote-rerun');
  assert.equal(steps.length, 1, 'one step, no checkout, no registry');
  const [rerun] = steps;
  assert.equal(rerun.uses, undefined);
  assert.deepEqual(rerun.env, {
    GH_TOKEN: '${{ github.token }}',
    TAG: '${{ github.ref_name }}',
    SHA: '${{ github.sha }}',
  });
  const text = rerun.run;
  // The final's name from the candidate's, and its tag must be on this commit.
  assert.match(text, /final="\$\{TAG%-rc\.\*\}"/);
  assert.match(text, /git\/ref\/tags\/\$final/);
  assert.match(text, /"\$commit" != "\$SHA"/);
  // The final tag's newest push run of release.yml, on this commit, once it has ended.
  assert.match(
    text,
    /gh run list --repo "\$GITHUB_REPOSITORY" --workflow release\.yml --event push --branch "\$final"/,
  );
  assert.match(text, /gh run rerun "\$id" --repo "\$GITHUB_REPOSITORY"/);
  // It never makes or moves a tag, a release, or an image, and it never fails the candidate's run.
  assert.doesNotMatch(text, /git (tag|push)|gh release|imagetools|docker|-X POST[^\n]*git\/refs/);
  assert.doesNotMatch(text, /exit [1-9]/);
  assert.doesNotMatch(JSON.stringify(job), /continue-on-error/);
});

test('each step waits on the one before it', () => {
  const needs = (id) => [...(JOBS[id].needs ?? [])].sort();
  assert.deepEqual(needs('rc-verify'), ['classify']);
  assert.deepEqual(needs('rc-build'), ['classify', 'rc-verify']);
  assert.deepEqual(needs('rc-merge'), ['classify', 'rc-build']);
  assert.deepEqual(needs('rc-scan'), ['classify', 'rc-merge']);
  assert.deepEqual(needs('rc-quality-plan'), ['classify', 'rc-verify']);
  for (const id of QUALITY_JOBS) assert.deepEqual(needs(id), ['classify', 'rc-quality-plan']);
  assert.deepEqual(needs(LOST), [
    'classify',
    'rc-quality-1',
    'rc-quality-2',
    'rc-quality-3',
    'rc-quality-plan',
  ]);
  assert.deepEqual(needs(STANDIN), ['classify', LOST, 'rc-quality-plan']);
  assert.deepEqual(needs('rc-quality-verdict'), [
    'classify',
    'rc-quality-1',
    'rc-quality-2',
    'rc-quality-3',
    LOST,
    'rc-quality-plan',
    STANDIN,
  ]);
  assert.deepEqual(needs('rc-rehearsal'), ['classify', 'rc-verify']);
  assert.deepEqual(needs('rc-smoke'), ['classify', 'rc-merge']);
  assert.deepEqual(needs('rc-tag'), [
    'classify',
    'rc-merge',
    'rc-quality-verdict',
    'rc-rehearsal',
    'rc-scan',
    'rc-smoke',
  ]);
  assert.deepEqual(needs('rc-release'), ['classify', 'rc-merge', LOST, 'rc-scan', 'rc-tag']);
  assert.deepEqual(needs('rc-promote-rerun'), ['classify', 'rc-release']);
  assert.deepEqual(needs('dry-run'), ['dry-run-build']);
  assert.deepEqual(needs('promote-verify'), ['classify']);
  assert.deepEqual(needs('promote-scan'), ['classify', 'promote-verify']);
  assert.deepEqual(needs('promote'), ['classify', 'promote-scan', 'promote-verify']);
  assert.deepEqual(needs('promote-release'), [
    'classify',
    'promote',
    'promote-scan',
    'promote-verify',
  ]);
  // promote-verify's names for rc-scan, rc-quality-verdict, and rc-tag are these jobs' names.
  assert.equal(JOBS['rc-scan'].name, 'rc-scan');
  assert.equal(JOBS['rc-quality-verdict'].name, 'rc-quality-verdict');
  assert.equal(JOBS['rc-tag'].name, 'rc-tag');
});

test('every job sets timeout-minutes, and no checkout keeps its credentials', () => {
  for (const [id, job] of Object.entries(JOBS)) {
    assert.ok(Number.isInteger(job['timeout-minutes']) && job['timeout-minutes'] > 0, id);
    for (const step of uses(id, 'actions/checkout')) {
      assert.equal(step.with['persist-credentials'], false, id);
    }
  }
});

test('each image build has its own 25-minute timeout, inside the job timeout', () => {
  for (const id of Object.keys(BUILD_JOBS)) {
    const [build] = uses(id, 'docker/build-push-action');
    assert.equal(build.id, 'build', id);
    assert.equal(build['timeout-minutes'], 25, id);
    assert.ok(JOBS[id]['timeout-minutes'] > build['timeout-minutes'], id);
  }
});

test('no run: block expands an expression, so no tag name or input reaches a shell as code', () => {
  for (const [id, job] of Object.entries(JOBS)) {
    for (const step of job.steps) {
      if (step.run) assert.doesNotMatch(step.run, /\$\{\{/, `${id}: ${step.name}`);
    }
  }
});

test('scan findings upload for one day only, and the logs get counts from scan-gate', () => {
  const uploads = Object.entries(JOBS).flatMap(([id, job]) =>
    job.steps
      .filter((s) => (s.uses ?? '').startsWith('actions/upload-artifact@'))
      .map((s) => ({ id, ...s.with })),
  );
  const reports = uploads.filter((u) => u.path === 'reports/');
  // The quality gate's shards (each of its three jobs' and the stand-in's) and verdict among them:
  // the shards keep seven days, the rest one.
  assert.deepEqual(reports.map((u) => u.name).sort(), [
    ...SHARD_JOBS.map(() => 'reports-quality-release-${{ matrix.shard }}'),
    'reports-quality-release-verdict',
    'reports-release-dry-run',
    'reports-release-promote-scan',
    'reports-release-rehearsal',
    'reports-release-scan',
    'reports-release-smoke-${{ matrix.arch }}',
  ]);
  for (const upload of reports) {
    // The quality shards' reports keep seven days, to outlast every wave before the verdict reads them.
    const days = upload.name === 'reports-quality-release-${{ matrix.shard }}' ? 7 : 1;
    assert.equal(upload['retention-days'], days, upload.name);
  }
  // Nothing else uploads the reports directory, where Grype's JSON goes.
  for (const upload of uploads) {
    if (upload.path !== 'reports/') assert.doesNotMatch(upload.path, /^reports/, upload.name);
  }
  for (const [id, job] of Object.entries(JOBS)) {
    for (const step of job.steps) {
      const run = step.run ?? '';
      // Grype writes its JSON under $REPORTS and prints nothing else.
      for (const call of run.match(/^\s*grype .*$/gm) ?? []) {
        assert.match(call, /^\s*grype -q /, `${id}: ${call}`);
        assert.match(call, /--file "\$REPORTS\//, `${id}: ${call}`);
      }
      // Every verdict writes its full report to the one-day directory.
      for (const call of run.match(/scan-gate\.mjs (image|deps) .*$/gm) ?? []) {
        assert.match(call, /--report="\$REPORTS\//, `${id}: ${call}`);
      }
    }
  }
});

test('every step that runs grype runs under a condition that also installs it', () => {
  // How far past a failed step a condition still runs: no if: is success(),
  // then !cancelled(), then always().
  const reach = (cond = '') => (/always\(\)/.test(cond) ? 2 : /!cancelled\(\)/.test(cond) ? 1 : 0);
  const BARE = [undefined, '${{ !cancelled() }}', '${{ always() }}'];
  let scans = 0;
  for (const [id, job] of Object.entries(JOBS)) {
    const steps = job.steps ?? [];
    const install = steps.findIndex((s) => /install-grype\.mjs/.test(s.run ?? ''));
    for (const [index, step] of steps.entries()) {
      if (!/^\s*grype /m.test(step.run ?? '')) continue;
      scans += 1;
      const where = `${id}: ${step.name}`;
      assert.ok(install !== -1 && install < index, `${where} has no Grype installed before it`);
      const installIf = steps[install].if;
      // A bare status check: an extra condition could skip the install
      // when the scan still runs.
      assert.ok(BARE.includes(installIf), `${id}: Install Grype runs under ${installIf}`);
      assert.ok(
        reach(installIf) >= reach(step.if),
        `${where} runs under ${step.if}, but Grype installs under ${installIf ?? 'success()'}`,
      );
    }
  }
  // The image and dependency scans in the dry run and rc-scan, and
  // promote-scan's image scan.
  assert.equal(scans, 5);
});

test('an image scan never runs without the image it scans', () => {
  const scans = [];
  for (const [id, job] of Object.entries(JOBS)) {
    for (const step of job.steps ?? []) {
      const run = step.run ?? '';
      if (!run.includes('grype') || !run.includes('registry:')) continue;
      scans.push(id);
      // No if: is success(), so a failed build or digest step skips it.
      assert.equal(step.if, undefined, `${id}: ${step.name}`);
    }
  }
  assert.deepEqual(scans.sort(), ['dry-run', 'promote-scan', 'rc-scan']);
});

test('release tags can be created only by an admin, and by nobody moved or deleted', () => {
  const ruleset = (name) =>
    JSON.parse(
      readFileSync(new URL(`../../.github/rulesets/${name}.json`, import.meta.url), 'utf8'),
    );
  const tags = ruleset('release-tags');
  const creation = ruleset('release-tag-creation');
  for (const set of [tags, creation]) {
    assert.equal(set.target, 'tag');
    assert.equal(set.enforcement, 'active');
    assert.deepEqual(set.conditions.ref_name.include, ['refs/tags/v[0-9]*']);
  }
  // The rules that keep a tag fixed have no bypass at all.
  assert.deepEqual(tags.bypass_actors, []);
  assert.deepEqual(tags.rules.map((r) => r.type).sort(), [
    'deletion',
    'non_fast_forward',
    'update',
  ]);
  // Creation is its own ruleset, so its admin bypass reaches no other rule.
  assert.deepEqual(creation.rules, [{ type: 'creation' }]);
  assert.deepEqual(creation.bypass_actors, [
    { actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' },
  ]);
});

test('every setup-buildx pins its buildx version, and no build uploads a build record', () => {
  const buildx = Object.keys(JOBS).flatMap((id) => uses(id, 'docker/setup-buildx-action'));
  assert.ok(buildx.length >= 4);
  for (const step of buildx) assert.match(step.with.version, /^v\d+\.\d+\.\d+$/);
  assert.equal(new Set(buildx.map((s) => s.with.version)).size, 1);
  for (const id of Object.keys(BUILD_JOBS)) {
    for (const step of uses(id, 'docker/build-push-action')) {
      assert.equal(step.env.DOCKER_BUILD_RECORD_UPLOAD, 'false', id);
      // buildx's metadata provenance prints the event payload in the log.
      assert.equal(step.env.BUILDX_METADATA_PROVENANCE, 'disabled', id);
    }
    // The builder that makes the image never hands BuildKit the event
    // payload, which every provenance would otherwise carry.
    const [builder] = uses(id, 'docker/setup-buildx-action');
    assert.ok(
      String(builder.with['driver-opts'])
        .split(/[\n,]/)
        .map((opt) => opt.trim())
        .includes('provenance-add-gha=false'),
      id,
    );
  }
  // The raw provenance may carry the event payload too, so it stays on the
  // runner, outside every uploaded directory.
  let inspected = 0;
  for (const [id, job] of Object.entries(JOBS)) {
    for (const step of job.steps) {
      for (const line of (step.run ?? '').match(/imagetools inspect .*\.(Provenance|SBOM) .*$/gm) ??
        []) {
        inspected += 1;
        assert.match(line, />\s*"\$RUNNER_TEMP\//, `${id}: ${line}`);
      }
    }
  }
  assert.equal(inspected, 8, 'dry-run, rc-merge, promote-scan, and promote each read both');
});

test('rc-rehearsal rehearses an image of the tagged commit it builds itself, with no cache, push, or token', () => {
  const job = JOBS['rc-rehearsal'];
  assert.match(job.if, /kind == 'rc'/);
  assert.equal(job.permissions, undefined, "rc-rehearsal keeps the workflow's contents: read");
  const text = JSON.stringify(job);
  assert.doesNotMatch(text, /secrets\.|github\.token|GITHUB_TOKEN|GH_TOKEN|ghcr\.io/);
  assert.deepEqual(uses('rc-rehearsal', 'docker/login-action'), []);
  // Exactly one build, and no step that pushes or tags an image.
  assert.deepEqual(rehearsalBuilds(), ['Build the image from the tagged commit']);
  for (const step of stepsOf('rc-rehearsal')) {
    assert.doesNotMatch(JSON.stringify(step), PUSHES, step.name ?? step.uses);
  }
  const build = stepsOf('rc-rehearsal').find((s) => /docker build/.test(s.run ?? ''));
  assert.match(build.run, /--no-cache/);
  assert.doesNotMatch(build.run, /--push|--cache-from|--cache-to/);
  assert.ok(build['timeout-minutes'] <= 25 && job['timeout-minutes'] > build['timeout-minutes']);
  const run = stepsOf('rc-rehearsal').find((s) => s.run === 'pnpm ci:rehearsal');
  assert.ok(run, 'it runs pnpm ci:rehearsal');
  assert.equal(run.env.REHEARSAL_CONTAINER, 'required', 'the container rows must run');
  assert.equal(job.env.REHEARSAL_IMAGE, 'portfolio:rehearsal');
  assert.match(build.run, /"\$REHEARSAL_IMAGE"/);
  assert.ok(JOBS['rc-tag'].needs.includes('rc-rehearsal'), 'no candidate is tagged without it');
});

test("rc-rehearsal's checks catch a push or a second build", () => {
  for (const run of [
    'docker push "$REHEARSAL_IMAGE"',
    'docker tag portfolio:rehearsal ghcr.io/x/y:1',
    'docker build --push -t x .',
    'docker buildx build -t x .',
    'node ci/release/retag.mjs "$IMAGE" "$DIGEST" 1.0.0',
  ]) {
    assert.match(run, PUSHES, run);
  }
  assert.doesNotMatch(
    'docker build --no-cache --pull --platform linux/amd64 -t "$REHEARSAL_IMAGE" .',
    PUSHES,
  );
});

test('rc-smoke starts the merged digest on each platform, natively, with read access only, and rc-tag waits on it', () => {
  const job = JOBS['rc-smoke'];
  assert.deepEqual(job.permissions, { contents: 'read', packages: 'read' });
  assert.equal(job.strategy['fail-fast'], false);
  assert.deepEqual(
    job.strategy.matrix.include.map((leg) => [leg.arch, leg.runner]),
    [
      ['amd64', 'ubuntu-24.04'],
      ['arm64', 'ubuntu-24.04-arm'],
    ],
  );
  // Natively: each leg on its own platform's runner.
  assert.equal(job['runs-on'], '${{ matrix.runner }}');
  const smoke = job.steps.find((each) => each.run === 'pnpm ci:image');
  assert.ok(smoke, 'rc-smoke runs pnpm ci:image as a step of its own');
  // Neither leg is optional: the smoke runs on each, unconditioned, the second checkout and
  // setup-node run only when the first failed, and only the reports' steps run always().
  assert.equal(smoke.if, undefined);
  assert.equal(job['continue-on-error'], undefined);
  assert.deepEqual(
    job.steps.filter((each) => each.if !== undefined).map((each) => [each.name, each.if]),
    [
      ['Wait before checking out again', "${{ steps.checkout.outcome == 'failure' }}"],
      ['Check out again', "${{ steps.checkout.outcome == 'failure' }}"],
      ['Wait before setting up Node again', "${{ steps.setup-node.outcome == 'failure' }}"],
      ['Set up Node again', "${{ steps.setup-node.outcome == 'failure' }}"],
      ['Failure summary', '${{ always() }}'],
      ['Upload reports', '${{ always() }}'],
    ],
  );
  assert.equal(
    smoke.env.SMOKE_IMAGE,
    '${{ needs.classify.outputs.image }}@${{ needs.rc-merge.outputs.digest }}',
  );
  assert.equal(smoke.env.IMAGE_PLATFORM, 'linux/${{ matrix.arch }}');
  assert.ok(JOBS['rc-tag'].needs.includes('rc-smoke'), 'no candidate is tagged unstarted on arm64');
  // ci.yml's publish-smoke, which a red push run skips, is the same check on main.
  assert.ok(JSON.stringify(JOBS['rc-smoke'].steps).includes('docker/login-action@'));
});

// Every job a tag run starts: classify, then a candidate's or a final's.
const TAG_JOBS = [...RC_JOBS, ...FINAL_JOBS, 'classify'];

// On 12-18 at 20:00-20:04Z, git-transport errors (HTTP/2 CANCEL, early EOF, bad pack header, 503)
// outlasted the checkout's own three tries, about a minute, and failed shards 292, 293, 294 and 296
// of v1.0.2-rc.5 before any test; shard 297's, begun at 20:04:29, passed. The same day a stalled
// download held setup-node in quality-pr (16/16) of ci run 50384695018 to its 30-minute timeout
// with Node already in place. A candidate can't re-run a shard (timing-rerun,
// tests/quality/lib/perf/timing.ts), and any job of the tag path that fails loses the candidate or
// the final, so each checkout and setup-node is tried again inside the job's one attempt.
//
// Each try's timeout. Over v1.0.2-rc.6's 123 shards a checkout took 14 seconds at p99, and one
// stalled 326 seconds before its own retry got through, and a setup-node took 10 at most: a
// shard's tries stop at 10 and 5 minutes. Every other job's checkouts took 18 seconds at most and
// its setup-nodes 5, in v1.0.2-rc.6 and, for the jobs rc.6 hadn't reached, v1.0.1-rc.4, v1.0.0 and
// v1.0.1: theirs stop at 3 and 2.
const RETRIED = [
  {
    action: 'actions/checkout',
    id: 'checkout',
    wait: 'Wait before checking out again',
    again: 'Check out again',
    seconds: 300,
    minutes: { shard: 10, other: 3 },
  },
  {
    action: 'actions/setup-node',
    id: 'setup-node',
    wait: 'Wait before setting up Node again',
    again: 'Set up Node again',
    seconds: 60,
    minutes: { shard: 5, other: 2 },
  },
];

// v1.1.2-rc.3's shard 547 lost the candidate before any test: its fetch hung on one connection for
// each checkout's whole 10 minutes, and a fetch that hangs never reaches the checkout's own retry.
test("every job's git gives up on a stalled fetch in a minute, so the checkout's own three tries fit inside each shard try's timeout, and no job sets it otherwise", () => {
  assert.equal(WORKFLOW.env.GIT_HTTP_LOW_SPEED_LIMIT, '1000');
  assert.equal(WORKFLOW.env.GIT_HTTP_LOW_SPEED_TIME, '60');
  // Three stalled fetches and the checkout's two waits between them, 20 seconds each at most.
  const { minutes } = RETRIED.find(({ id }) => id === 'checkout');
  assert.ok(3 * Number(WORKFLOW.env.GIT_HTTP_LOW_SPEED_TIME) + 2 * 20 < minutes.shard * 60);
  for (const [id, job] of Object.entries(JOBS)) {
    for (const env of [job.env, ...stepsOf(id).map((each) => each.env)]) {
      assert.deepEqual(
        Object.keys(env ?? {}).filter((name) => name.startsWith('GIT_HTTP_')),
        [],
        id,
      );
    }
  }
});

/** The minutes each of `id`'s tries of `minutes` stops at. */
const tryMinutes = (id, minutes) => (SHARD_JOBS.includes(id) ? minutes.shard : minutes.other);

/** The retried actions `id` uses. */
const retriedIn = (id) => RETRIED.filter(({ action }) => uses(id, action).length > 0);

/** The step conditions of `id`'s waits and second tries, in step order. */
const retryConditions = (id) =>
  retriedIn(id).flatMap(({ id: own, wait, again }) => {
    const failed = `\${{ steps.${own}.outcome == 'failure' }}`;
    return [
      [id, wait, failed],
      [id, again, failed],
    ];
  });

// The minutes each job has for its own work, with the most its tries and waits can take on top: a
// shard's 120, the ceiling it's fitted to (RELEASE_FIT_MINUTES, tests/quality/lib/release-fit.ts),
// and every other job's timeout-minutes before its tries were doubled.
const OWN_MINUTES = {
  'rc-verify': 5,
  'rc-quality-plan': 20,
  ...Object.fromEntries(SHARD_JOBS.map((id) => [id, 120])),
  [LOST]: 5,
  'rc-quality-verdict': 15,
  'rc-rehearsal': 45,
  'rc-build': 45,
  'rc-merge': 15,
  'rc-scan': 30,
  'rc-smoke': 30,
  'rc-tag': 10,
  'rc-release': 10,
  'promote-verify': 5,
  'promote-scan': 30,
  promote: 10,
  'promote-release': 10,
  classify: 5,
};

test("no job or step of a candidate's or a final's run sets continue-on-error but each first checkout and setup-node, and each shard's verdict upload, which a strict second try follows, so no check of the tag path can fail quietly", () => {
  const quiet = TAG_JOBS.flatMap((id) => [
    ...(JOBS[id]['continue-on-error'] === undefined ? [] : [`${id}: continue-on-error`]),
    ...stepsOf(id)
      .filter((each) => each['continue-on-error'] !== undefined)
      .map((each) => `${id}, ${each.name ?? each.uses ?? each.run}: continue-on-error`),
  ]);
  assert.deepEqual(
    quiet,
    TAG_JOBS.flatMap((id) => [
      ...RETRIED.flatMap(({ action }) =>
        uses(id, action)
          .slice(0, 1)
          .map((first) => `${id}, ${first.uses}: continue-on-error`),
      ),
      ...(SHARD_JOBS.includes(id) ? [`${id}, Upload the verdict files: continue-on-error`] : []),
    ]),
  );
  // Storage's "The server is busy" failed shard 633 of v1.0.2-rc.2, whose every test had passed.
  // So the verdict files go up once more when their upload fails: the same action and files, under
  // a name of their own, since the failed upload may still hold its name. The step is held whole,
  // so its own failure fails the shard.
  for (const id of SHARD_JOBS) {
    const steps = stepsOf(id);
    const at = steps.findIndex((each) => each.id === 'verdict-upload');
    const first = steps[at];
    assert.equal(first.id, 'verdict-upload', id);
    assert.equal(first['continue-on-error'], true, id);
    assert.deepEqual(
      steps[at + 1],
      {
        name: 'Upload the verdict files again',
        if: "${{ always() && steps.verdict-upload.outcome == 'failure' }}",
        uses: first.uses,
        with: { ...first.with, name: 'verdict-quality-release-retry-${{ matrix.shard }}' },
      },
      `${id}: a strict second upload right after the first`,
    );
  }
  // Every job of the file is one of the lists, so none escapes the check.
  assert.deepEqual(
    Object.keys(JOBS).filter(
      (id) => ![...RC_JOBS, ...FINAL_JOBS, ...DRY_RUN_JOBS, 'classify'].includes(id),
    ),
    [],
  );
});

test("every checkout and setup-node of the tag path is tried again in the job's one attempt, after a wait, by a strict step of the same action and inputs, each try under a timeout of its own", () => {
  // Every job of the tag path checks out but the one that only re-runs a run.
  assert.deepEqual(
    TAG_JOBS.filter((id) => uses(id, 'actions/checkout').length === 0),
    ['rc-promote-rerun'],
  );
  assert.deepEqual(
    Object.keys(OWN_MINUTES).sort(),
    TAG_JOBS.filter((id) => id !== 'rc-promote-rerun').sort(),
  );
  for (const id of TAG_JOBS) {
    const steps = stepsOf(id);
    for (const { action, id: own, wait, again, seconds, minutes } of retriedIn(id)) {
      const tries = uses(id, action);
      assert.equal(tries.length, 2, `${id}: ${action} twice`);
      const [first, second] = tries;
      const at = steps.indexOf(first);
      const failed = `\${{ steps.${own}.outcome == 'failure' }}`;
      const limit = tryMinutes(id, minutes);
      assert.equal(first.id, own, id);
      assert.equal(first['continue-on-error'], true, id);
      assert.equal(first['timeout-minutes'], limit, `${id}: a stalled ${action} stops`);
      assert.deepEqual(
        steps.slice(at + 1, at + 3),
        [
          { name: wait, if: failed, run: `sleep ${seconds}` },
          {
            name: again,
            if: failed,
            'timeout-minutes': limit,
            uses: first.uses,
            with: first.with,
          },
        ],
        `${id}: a wait, then a strict second ${action} right after the first`,
      );
      assert.equal(second, steps[at + 2], id);
    }
    // They open the job, checkout first, and setup-node, where the job has one, right after.
    if (retriedIn(id).length === 0) continue;
    const firstOf = (action) => steps.indexOf(uses(id, action)[0]);
    assert.equal(firstOf('actions/checkout'), 0, id);
    if (uses(id, 'actions/setup-node').length > 0) {
      assert.equal(firstOf('actions/setup-node'), 3, id);
    }
    if (SHARD_JOBS.includes(id)) assert.equal(steps[6].name, 'Install, with no cache', id);
    // The retry is the job's own: no step reads the attempt or asks for a re-run.
    assert.doesNotMatch(JSON.stringify(JOBS[id]), /run_attempt|RUN_ATTEMPT|rerun/i, id);
    // Every try at its timeout and every wait still leave the job its own minutes inside its
    // timeout.
    const worst = retriedIn(id).reduce(
      (sum, { seconds, minutes }) => sum + 2 * tryMinutes(id, minutes) + seconds / 60,
      0,
    );
    assert.ok(
      OWN_MINUTES[id] + worst <= JOBS[id]['timeout-minutes'],
      `${id}: ${OWN_MINUTES[id]} minutes of its own and ${worst} of tries and waits`,
    );
  }
});

test("rc-verify's two checks run unconditioned, and every step if: on a candidate's or a final's run is one of these", () => {
  assert.deepEqual(
    stepsOf('rc-verify')
      .filter((each) => each.run !== undefined)
      .map((each) => [each.run, each.if]),
    [
      ['sleep 300', "${{ steps.checkout.outcome == 'failure' }}"],
      ['node ci/release/verify-scope.mjs', undefined],
      ['node ci/release/verify-rc.mjs', undefined],
    ],
  );
  // The only step conditions of the tag path: the second tries', the reports', the shards' verdict
  // files' and the scans' own.
  const conditioned = TAG_JOBS.flatMap((id) =>
    stepsOf(id)
      .filter((each) => each.if !== undefined)
      .map((each) => [id, each.name ?? each.uses ?? each.run, each.if]),
  );
  assert.deepEqual(conditioned, [
    ...retryConditions('rc-verify'),
    ...retryConditions('rc-quality-plan'),
    ...[...QUALITY_JOBS, LOST, STANDIN].flatMap((id) =>
      id === LOST
        ? retryConditions(id)
        : [
            ...retryConditions(id),
            [id, 'Scrub reports', '${{ always() }}'],
            [id, 'Failure summary', '${{ always() }}'],
            [id, 'Pack the verdict files', "${{ always() && steps.scrub.outcome == 'success' }}"],
            [id, 'Upload the verdict files', "${{ always() && steps.pack.outcome == 'success' }}"],
            [
              id,
              'Upload the verdict files again',
              "${{ always() && steps.verdict-upload.outcome == 'failure' }}",
            ],
            [
              id,
              'Upload reports',
              "${{ always() && steps.scrub.outcome == 'success' && steps.pack.outputs.clean != 'true' }}",
            ],
          ],
    ),
    ...retryConditions('rc-quality-verdict'),
    [
      'rc-quality-verdict',
      'Record the shards stood in for',
      `\${{ needs.${LOST}.result == 'success' }}`,
    ],
    ['rc-quality-verdict', 'Failure summary', '${{ always() }}'],
    ['rc-quality-verdict', 'Upload reports', '${{ always() }}'],
    ...retryConditions('rc-rehearsal'),
    ['rc-rehearsal', 'Upload reports', '${{ always() }}'],
    ...retryConditions('rc-build'),
    ...retryConditions('rc-merge'),
    ...retryConditions('rc-scan'),
    ['rc-scan', 'Install Grype', '${{ !cancelled() }}'],
    ['rc-scan', 'Find the dependency baseline', '${{ !cancelled() }}'],
    [
      'rc-scan',
      'Scan the production dependencies against the previous release',
      "${{ !cancelled() && steps.baseline.outcome == 'success' }}",
    ],
    ['rc-scan', 'Upload reports', '${{ always() }}'],
    ['rc-scan', 'Upload the inventory', '${{ always() }}'],
    ...retryConditions('rc-smoke'),
    ['rc-smoke', 'Failure summary', '${{ always() }}'],
    ['rc-smoke', 'Upload reports', '${{ always() }}'],
    ...retryConditions('rc-tag'),
    ...retryConditions('rc-release'),
    ...retryConditions('promote-verify'),
    ...retryConditions('promote-scan'),
    ['promote-scan', 'Upload reports', '${{ always() }}'],
    ...retryConditions('promote'),
    ...retryConditions('promote-release'),
    ...retryConditions('classify'),
  ]);
});

test("each quality shard's reports and verdict files keep seven days, so a run at 12 at a time or a retag's wait still finds the first wave's", () => {
  // At 16 at a time the release scope's 611 shards run about 51 hours, so the first wave's
  // uploads are that old when the verdict reads them; at 12 about 67, within hours of three days.
  for (const id of SHARD_JOBS) {
    const uploads = JOBS[id].steps.filter((s) =>
      (s.uses ?? '').startsWith('actions/upload-artifact@'),
    );
    assert.deepEqual(
      uploads.map((s) => [s.with.name, s.with['retention-days']]),
      [
        ['verdict-quality-release-${{ matrix.shard }}', 7],
        ['verdict-quality-release-retry-${{ matrix.shard }}', 7],
        ['reports-quality-release-${{ matrix.shard }}', 7],
      ],
      id,
    );
  }
});

test("promote-release's notes name the published package, the one the release points readers at", () => {
  const notes = stepsOf('promote-release').find((s) => /ci\/release\/notes\.mjs/.test(s.run ?? ''));
  assert.ok(notes, 'promote-release writes its notes with notes.mjs');
  assert.equal(notes.env.IMAGE, '${{ needs.promote.outputs.published }}');
  assert.equal(JOBS.promote.outputs.published, '${{ env.PUBLISHED }}');
});

test("the candidate's jobs after its quality gate run once each of their needs succeeded, a lost shard's red job aside", () => {
  // GitHub's success() reads every job before, so a lost shard's failed job would skip rc-tag,
  // rc-release and rc-promote-rerun even with the gate green. Each runs on its own needs instead:
  // where no shard was lost that's the same condition, since every job before them has to succeed
  // for those needs to, and where one was, the gate's own condition is what lets them on.
  assert.equal(JOBS['rc-tag'].if, allSucceeded(JOBS['rc-tag'].needs));
  // rc-release reads rc-quality-lost only for its record, so a skipped one is fine: when it ran
  // and failed, the gate never passed.
  assert.equal(
    JOBS['rc-release'].if,
    `${allSucceeded(JOBS['rc-release'].needs.filter((need) => need !== LOST)).slice(0, -3)} && (needs.${LOST}.result == 'success' || needs.${LOST}.result == 'skipped') }}`,
  );
  assert.equal(JOBS['rc-promote-rerun'].if, allSucceeded(JOBS['rc-promote-rerun'].needs));
  // Each names the gate's path: rc-tag waits on the verdict, rc-release on rc-tag, rc-promote-rerun on rc-release.
  assert.ok(JOBS['rc-tag'].needs.includes('rc-quality-verdict'));
  assert.ok(JOBS['rc-release'].needs.includes('rc-tag'));
  assert.ok(JOBS['rc-promote-rerun'].needs.includes('rc-release'));
  // No other job of the tag path runs past a failure: each is the tag's plain condition, which
  // implies success(), or one of the quality jobs' held exactly above.
  for (const id of TAG_JOBS) {
    if ([...SHARD_JOBS, LOST, 'rc-quality-verdict', ...AFTER_GATE].includes(id)) continue;
    assert.match(JOBS[id].if, TAG_IF, id);
  }
});

test("the notes of a candidate and of a final say which shards were stood in for, from rc-quality-lost's record and promote-check's", () => {
  const rc = stepsOf('rc-release').find((s) => /ci\/release\/notes\.mjs/.test(s.run ?? ''));
  assert.equal(rc.env.STANDINS, `\${{ needs.${LOST}.outputs.standins }}`);
  const final = stepsOf('promote-release').find((s) => /ci\/release\/notes\.mjs/.test(s.run ?? ''));
  assert.equal(final.env.STANDINS, '${{ needs.promote-verify.outputs.standins }}');
  assert.equal(JOBS['promote-verify'].outputs.standins, '${{ steps.check.outputs.standins }}');
  // promote-check reads the lost shards' annotations again, so promote-verify can read checks.
  assert.deepEqual(JOBS['promote-verify'].permissions, {
    contents: 'read',
    actions: 'read',
    checks: 'read',
  });
});
