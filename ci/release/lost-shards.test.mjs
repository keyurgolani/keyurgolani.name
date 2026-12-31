// The lost-runner rule, on real shard jobs (ci/release/fixtures/release-shard-jobs.json): two whose
// runner GitHub lost (shard 392 of v1.1.2-rc.1 and 576 of v1.1.2-rc.2), one that ran and failed
// (511 of v1.0.2-rc.4), one cancelled (375 of v1.1.2-rc.2) and one whose setup failed before its
// tests started (547 of v1.1.2-rc.3), and forms of them for what no
// real job shows yet, such as a timeout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LOST_JOB,
  NEVER_STARTED,
  RUNNER_LOST,
  STANDIN_CAP,
  STANDIN_FIELDS,
  lostShardReasons,
  parseStandins,
  readEvidence,
  standinRunReasons,
  standinsFor,
  standinsOfRun,
  verdictArtifacts,
} from './lost-shards.mjs';

const FIXTURES = JSON.parse(
  readFileSync(new URL('./fixtures/release-shard-jobs.json', import.meta.url), 'utf8'),
);
const clone = (value) => structuredClone(value);
const fixture = (name) => clone(FIXTURES[name]);
const COUNT = 640;
const SCRIPT = fileURLToPath(new URL('./lost-shards.mjs', import.meta.url));

/** A green shard job of the plan, as the jobs list shows it. */
const green = (n) => ({
  id: 9_000_000 + n,
  name: `rc-quality (${n}/${COUNT})`,
  status: 'completed',
  conclusion: 'success',
  steps: [
    {
      name: `pnpm ci:quality-full --shard=${n}/${COUNT}`,
      status: 'completed',
      conclusion: 'success',
    },
  ],
});
/** Every shard of the plan, green but for `replace`, by shard number. */
const attemptJobs = (replace = {}) => {
  const jobs = [];
  for (let n = 1; n <= COUNT; n += 1) jobs.push(replace[n] ?? green(n));
  return jobs;
};
const lost576 = fixture('lost-576');
const lost392 = fixture('lost-392');
const evidence = (overrides = {}) => ({
  attempt: 1,
  count: COUNT,
  jobs: attemptJobs({ 576: lost576.job }),
  annotations: { [lost576.job.id]: lost576.annotations },
  artifacts: { 576: [] },
  ...overrides,
});

test("the real lost runners' jobs are lost shards, and the job that ran and failed and the cancelled one aren't", () => {
  assert.deepEqual(lostShardReasons(lost576.job, lost576.annotations), []);
  assert.deepEqual(lostShardReasons(lost392.job, lost392.annotations), []);
  const failed = fixture('failed-511');
  assert.notDeepEqual(lostShardReasons(failed.job, failed.annotations), []);
  const cancelled = fixture('cancelled-375');
  assert.notDeepEqual(lostShardReasons(cancelled.job, cancelled.annotations), []);
  // Even with GitHub's lost-runner annotation added, they still aren't: their quality step concluded.
  for (const name of ['failed-511', 'cancelled-375']) {
    const { job, annotations } = fixture(name);
    const reasons = lostShardReasons(job, [
      ...annotations.filter((each) => each.annotation_level !== 'failure'),
      lost576.annotations[0],
    ]);
    assert.ok(
      reasons.some((each) => /quality step concluded/.test(each)),
      `${name}: ${reasons}`,
    );
  }
});

test('each piece of the lost-runner evidence is needed on its own', () => {
  const { job, annotations } = lost576;
  const quality = (j) => j.steps.find((each) => each.name.startsWith('pnpm ci:quality-full'));
  const cases = {
    // The job didn't fail: it was cancelled, or it passed.
    cancelled: [{ ...clone(job), conclusion: 'cancelled' }, annotations],
    success: [{ ...clone(job), conclusion: 'success' }, annotations],
    'not ended': [{ ...clone(job), status: 'in_progress', conclusion: null }, annotations],
    // The quality step concluded: failed, timed out (cancelled), or passed.
    'quality failed': (() => {
      const j = clone(job);
      Object.assign(quality(j), { status: 'completed', conclusion: 'failure' });
      return [j, annotations];
    })(),
    'quality timed out': (() => {
      const j = clone(job);
      Object.assign(quality(j), { status: 'completed', conclusion: 'cancelled' });
      return [
        j,
        [
          {
            path: '.github',
            annotation_level: 'failure',
            title: '',
            message: 'The job has exceeded the maximum execution time of 3h0m0s',
          },
        ],
      ];
    })(),
    'quality ended, conclusion unread': (() => {
      const j = clone(job);
      Object.assign(quality(j), { status: 'completed', conclusion: null });
      return [j, annotations];
    })(),
    'no quality step': [
      { ...clone(job), steps: job.steps.filter((s) => !s.name.startsWith('pnpm ci:quality-full')) },
      annotations,
    ],
    'quality step twice': [
      { ...clone(job), steps: [...clone(job.steps), clone(quality(job))] },
      annotations,
    ],
    // GitHub's annotation missing, or another failure beside it, or none read.
    'no annotation': [clone(job), []],
    'annotations unread': [clone(job), undefined],
    'another failure beside it': [
      clone(job),
      [
        ...annotations,
        {
          path: '.github',
          annotation_level: 'failure',
          title: '',
          message: 'Process completed with exit code 1.',
        },
      ],
    ],
    'the lost text only as a warning': [
      clone(job),
      annotations.map((each) => ({ ...each, annotation_level: 'warning' })),
    ],
    'the lost text mid-message': [
      clone(job),
      [{ ...annotations[0], message: `Note: ${annotations[0].message}` }],
    ],
    // Not a release shard's job at all.
    'another job': [{ ...clone(job), name: 'rc-quality-verdict' }, annotations],
    'a stand-in': [{ ...clone(job), name: 'rc-quality-standin (576/640)' }, annotations],
  };
  for (const [name, [j, a]] of Object.entries(cases)) {
    assert.notDeepEqual(lostShardReasons(j, a), [], name);
  }
  // A warning beside GitHub's annotation doesn't matter.
  assert.deepEqual(
    lostShardReasons(clone(job), [
      ...annotations,
      { path: '.github', annotation_level: 'warning', title: '', message: 'Node 20 is deprecated' },
    ]),
    [],
  );
});

test('a shard whose setup failed before its tests started is a lost shard, and its record says so', () => {
  const { job, annotations } = fixture('unstarted-547');
  assert.deepEqual(lostShardReasons(job, annotations), []);
  const found = standinsFor(
    evidence({
      jobs: attemptJobs({ 547: job }),
      annotations: { [job.id]: annotations },
      artifacts: { 547: [] },
    }),
  );
  assert.equal(found.ok, true, found.reasons.join('; '));
  assert.deepEqual(found.shards, [547]);
  assert.equal(found.standins[0].reason, NEVER_STARTED);
  assert.deepEqual(parseStandins(JSON.stringify(found.standins)), found.standins);
  assert.deepEqual(standinRunReasons(failedRun, runJobs([job]), { [job.id]: annotations }), []);

  const quality = (j) => j.steps.find((each) => each.name.startsWith('pnpm ci:quality-full'));
  const setup = (j) => j.steps.filter((each) => each.number < quality(j).number);
  const changed = (change) => {
    const j = clone(job);
    change(j);
    return j;
  };
  const cases = {
    // Its tests started: they failed, timed out or passed, whatever its setup said.
    'the tests failed': changed((j) => (quality(j).conclusion = 'failure')),
    'the tests timed out': changed((j) => (quality(j).conclusion = 'cancelled')),
    'the tests passed': changed((j) => (quality(j).conclusion = 'success')),
    // Skipped with no step before it failed, or only one after it.
    'no setup step failed': changed((j) => setup(j).forEach((s) => (s.conclusion = 'success'))),
    'the job was cancelled': changed((j) => (j.conclusion = 'cancelled')),
    'no quality step': changed((j) => j.steps.splice(j.steps.indexOf(quality(j)), 1)),
    'quality step twice': changed((j) => j.steps.push(clone(quality(j)))),
  };
  for (const [name, j] of Object.entries(cases)) {
    assert.notDeepEqual(lostShardReasons(j, annotations), [], name);
  }
  assert.notDeepEqual(lostShardReasons(job, undefined), [], 'annotations unread');
  // A verdict of it uploaded, a later attempt, or more than the cap still refuses.
  const one = { jobs: attemptJobs({ 547: job }), annotations: { [job.id]: annotations } };
  for (const change of [
    { ...one, artifacts: { 547: ['verdict-quality-release-547'] } },
    { ...one, artifacts: { 547: [] }, attempt: 2 },
  ]) {
    assert.equal(standinsFor(evidence(change)).ok, false);
  }
});

test('one lost shard, or two, are stood in for, and the record names each with its job and why', () => {
  const one = standinsFor(evidence());
  assert.equal(one.ok, true, one.reasons.join('; '));
  assert.deepEqual(one.shards, [576]);
  assert.deepEqual(one.standins, [
    {
      shard: '576/640',
      job: lost576.job.id,
      url: lost576.job.html_url,
      runner: lost576.job.runner_name,
      started: lost576.job.started_at,
      ended: lost576.job.completed_at,
      reason: RUNNER_LOST,
    },
  ]);
  assert.deepEqual(Object.keys(one.standins[0]), STANDIN_FIELDS);
  const two = standinsFor(
    evidence({
      jobs: attemptJobs({ 576: lost576.job, 392: lost392.job }),
      annotations: { [lost576.job.id]: lost576.annotations, [lost392.job.id]: lost392.annotations },
      artifacts: { 576: [], 392: [] },
    }),
  );
  assert.equal(two.ok, true, two.reasons.join('; '));
  assert.deepEqual(two.shards, [392, 576]);
  assert.deepEqual(
    two.standins.map((each) => each.shard),
    ['392/640', '576/640'],
  );
});

test('the stand-in refuses: past the cap, in a later attempt, with a verdict uploaded, or on any shard that is not a lost one', () => {
  const extra = (n) => ({
    ...clone(lost576.job),
    id: 8_000_000 + n,
    name: `rc-quality (${n}/${COUNT})`,
    steps: lost576.job.steps.map((s) =>
      s.name.startsWith('pnpm ci:quality-full')
        ? { ...s, name: `pnpm ci:quality-full --shard=${n}/${COUNT}` }
        : s,
    ),
  });
  const three = [10, 20, 30].map(extra);
  const cases = {
    'past the cap': evidence({
      jobs: attemptJobs(Object.fromEntries(three.map((j, i) => [[10, 20, 30][i], j]))),
      annotations: Object.fromEntries(three.map((j) => [j.id, lost576.annotations])),
      artifacts: { 10: [], 20: [], 30: [] },
    }),
    'attempt 2': evidence({ attempt: 2 }),
    'its verdict uploaded': evidence({ artifacts: { 576: ['verdict-quality-release-576'] } }),
    'its retry verdict uploaded': evidence({
      artifacts: { 576: ['verdict-quality-release-retry-576'] },
    }),
    'artifacts unread': evidence({ artifacts: {} }),
    'annotations unread': evidence({ annotations: {} }),
    'a shard that ran and failed beside it': evidence({
      jobs: attemptJobs({ 576: lost576.job, 511: fixture('failed-511').job }),
      annotations: {
        [lost576.job.id]: lost576.annotations,
        [fixture('failed-511').job.id]: fixture('failed-511').annotations,
      },
      artifacts: { 576: [], 511: [] },
    }),
    'a cancelled shard': evidence({
      jobs: attemptJobs({ 375: fixture('cancelled-375').job }),
      annotations: { [fixture('cancelled-375').job.id]: fixture('cancelled-375').annotations },
      artifacts: { 375: [] },
    }),
    'no shard failed': evidence({ jobs: attemptJobs() }),
    'a shard with no job': evidence({
      jobs: attemptJobs({ 576: lost576.job }).filter((j) => j.name !== 'rc-quality (7/640)'),
    }),
    'a shard with two jobs': evidence({ jobs: [...attemptJobs({ 576: lost576.job }), green(7)] }),
    'a job of another plan': evidence({
      count: 641,
      jobs: [...attemptJobs({ 576: lost576.job }), { ...green(641), name: 'rc-quality (641/641)' }],
    }),
    'a shard not ended': evidence({
      jobs: attemptJobs({
        576: lost576.job,
        9: { ...green(9), status: 'in_progress', conclusion: null },
      }),
    }),
    'no count': evidence({ count: NaN }),
  };
  for (const [name, input] of Object.entries(cases)) {
    const verdict = standinsFor(input);
    assert.equal(verdict.ok, false, name);
    assert.deepEqual(verdict.shards, [], name);
    assert.notDeepEqual(verdict.reasons, [], name);
  }
  // A shard still running is named as that, before any shard is judged lost.
  assert.match(standinsFor(cases['a shard not ended']).reasons.join(), /haven't ended/);
  assert.equal(STANDIN_CAP, 2);
  assert.deepEqual(verdictArtifacts(576), [
    'verdict-quality-release-576',
    'verdict-quality-release-retry-576',
  ]);
});

/** A candidate run's ended jobs, the lost shards stood in for, as promote-check reads them. */
const runJobs = (lost = [lost576.job], { standins, others } = {}) => {
  const byShard = Object.fromEntries(
    lost.map((job) => [Number(/\((\d+)\//.exec(job.name)[1]), job]),
  );
  return [
    ...attemptJobs(byShard),
    { name: LOST_JOB, status: 'completed', conclusion: 'success' },
    ...(
      standins ?? lost.map((job) => job.name.replace('rc-quality (', 'rc-quality-standin ('))
    ).map((name) => ({
      name,
      status: 'completed',
      conclusion: 'success',
    })),
    ...['rc-quality-verdict', 'rc-scan', 'rc-tag', 'rc-release', 'rc-promote-rerun'].map(
      (name) => ({
        name,
        status: 'completed',
        conclusion: 'success',
      }),
    ),
    { name: 'promote', status: 'completed', conclusion: 'skipped' },
    ...(others ?? []),
  ];
};
const failedRun = { conclusion: 'failure', run_attempt: 1 };

test("promote-check's rule takes a failed run whose only red is the lost shards it stood in for", () => {
  assert.deepEqual(
    standinRunReasons(failedRun, runJobs(), { [lost576.job.id]: lost576.annotations }),
    [],
  );
  assert.deepEqual(
    standinRunReasons(failedRun, runJobs([lost576.job, lost392.job]), {
      [lost576.job.id]: lost576.annotations,
      [lost392.job.id]: lost392.annotations,
    }),
    [],
  );
  assert.deepEqual(
    standinsOfRun(runJobs([lost576.job, lost392.job])).map((each) => each.shard),
    ['392/640', '576/640'],
  );
});

test("promote-check's rule refuses each way a failed run isn't only lost shards stood in for", () => {
  const ann = { [lost576.job.id]: lost576.annotations };
  const failed511 = fixture('failed-511');
  const cases = {
    'a green run': [{ conclusion: 'success', run_attempt: 1 }, runJobs(), ann],
    'a cancelled run': [{ conclusion: 'cancelled', run_attempt: 1 }, runJobs(), ann],
    'attempt 2': [{ conclusion: 'failure', run_attempt: 2 }, runJobs(), ann],
    'no stand-in': [failedRun, runJobs([lost576.job], { standins: [] }), ann],
    'the stand-in of another shard': [
      failedRun,
      runJobs([lost576.job], { standins: ['rc-quality-standin (575/640)'] }),
      ann,
    ],
    'a stand-in that failed': [
      failedRun,
      runJobs([lost576.job], {
        standins: [],
        others: [
          { name: 'rc-quality-standin (576/640)', status: 'completed', conclusion: 'failure' },
        ],
      }),
      ann,
    ],
    'rc-quality-lost missing': [failedRun, runJobs().filter((job) => job.name !== LOST_JOB), ann],
    'another job red': [
      failedRun,
      runJobs([lost576.job], {
        others: [{ name: 'rc-smoke', status: 'completed', conclusion: 'failure' }],
      }),
      ann,
    ],
    'a shard that ran and failed': [
      failedRun,
      runJobs([failed511.job]),
      { [failed511.job.id]: failed511.annotations },
    ],
    'a cancelled shard': [
      failedRun,
      runJobs([fixture('cancelled-375').job]),
      { [fixture('cancelled-375').job.id]: fixture('cancelled-375').annotations },
    ],
    'annotations unread': [failedRun, runJobs(), {}],
    'no shard red': [failedRun, runJobs([], { standins: [] }), {}],
  };
  for (const [name, [run, jobs, annotations]] of Object.entries(cases)) {
    assert.notDeepEqual(standinRunReasons(run, jobs, annotations), [], name);
  }
  // Three lost shards, all stood in for, are still past the cap.
  const extra = (n) => ({
    ...clone(lost576.job),
    id: 8_000_000 + n,
    name: `rc-quality (${n}/${COUNT})`,
    steps: lost576.job.steps.map((s) =>
      s.name.startsWith('pnpm ci:quality-full')
        ? { ...s, name: `pnpm ci:quality-full --shard=${n}/${COUNT}` }
        : s,
    ),
  });
  const three = [10, 20, 30].map(extra);
  assert.notDeepEqual(
    standinRunReasons(
      failedRun,
      runJobs(three),
      Object.fromEntries(three.map((j) => [j.id, lost576.annotations])),
    ),
    [],
  );
});

test("the record a verdict writes is checked: one or two lost shards' entries, every field, and nothing else", () => {
  const entry = standinsFor(evidence()).standins[0];
  assert.deepEqual(parseStandins(JSON.stringify([entry])), [entry]);
  for (const bad of [
    '',
    'x',
    '[]',
    JSON.stringify([entry, entry, entry]),
    JSON.stringify([{ ...entry, reason: 'flaky' }]),
    JSON.stringify([{ ...entry, extra: 1 }]),
    JSON.stringify([{ ...entry, shard: 'all' }]),
    JSON.stringify({ entry }),
  ]) {
    assert.throws(() => parseStandins(bad), undefined, bad);
  }
  const dir = mkdtempSync(path.join(process.env.QUALITY_TMPDIR ?? tmpdir(), 'standins-'));
  try {
    const file = path.join(dir, 'quality', 'standins.json');
    const summary = path.join(dir, 'summary.md');
    execFileSync('node', [SCRIPT, 'record', file], {
      env: {
        PATH: process.env.PATH,
        STANDINS: JSON.stringify([entry]),
        GITHUB_STEP_SUMMARY: summary,
      },
    });
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { standins: [entry] });
    assert.match(
      readFileSync(summary, 'utf8'),
      /576\/640: The hosted runner lost communication with the server\./,
    );
    assert.throws(() =>
      execFileSync('node', [SCRIPT, 'record', file], {
        env: { PATH: process.env.PATH, STANDINS: '[]' },
        stdio: 'pipe',
      }),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the evidence is read from the attempt, each failed shard job and its verdict names, and nothing past the cap', async () => {
  const calls = [];
  const jobs = attemptJobs({ 576: lost576.job });
  const get = async (route) => {
    calls.push(route);
    if (route.includes('/attempts/1/jobs')) {
      const page = Number(/[?&]page=(\d+)/.exec(route)[1]);
      return { jobs: jobs.slice((page - 1) * 100, page * 100) };
    }
    if (route.includes(`/check-runs/${lost576.job.id}/annotations`)) return lost576.annotations;
    if (route.includes('/artifacts?name=')) return { total_count: 0, artifacts: [] };
    throw new Error(`unexpected ${route}`);
  };
  const read = await readEvidence({
    base: '/repos/o/r',
    runId: '7',
    attempt: 1,
    count: COUNT,
    get,
  });
  assert.equal(standinsFor(read).ok, true);
  assert.deepEqual(
    calls.filter((route) => !route.includes('/jobs')),
    [
      `/repos/o/r/check-runs/${lost576.job.id}/annotations?per_page=100&page=1`,
      '/repos/o/r/actions/runs/7/artifacts?name=verdict-quality-release-576',
      '/repos/o/r/actions/runs/7/artifacts?name=verdict-quality-release-retry-576',
    ],
  );
  // An artifact list that isn't one throws, so the job fails rather than decide on it.
  const broken = async (route) => (route.includes('/artifacts?name=') ? {} : get(route));
  await assert.rejects(
    readEvidence({ base: '/repos/o/r', runId: '7', attempt: 1, count: COUNT, get: broken }),
  );
  const partial = async (route) =>
    route.includes('/artifacts?name=')
      ? { total_count: 2, artifacts: [{ name: 'verdict-quality-release-576' }] }
      : get(route);
  await assert.rejects(
    readEvidence({ base: '/repos/o/r', runId: '7', attempt: 1, count: COUNT, get: partial }),
  );
});
