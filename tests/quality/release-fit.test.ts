import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  FULL_FIXED,
  fitReleaseCeiling,
  RELEASE_CEILING,
  RELEASE_FIT_MINUTES,
  RELEASE_PACE,
  RELEASE_PARALLEL,
  RELEASE_TIMEOUT_MINUTES,
  releaseDurations,
  releasePlan,
  releaseTimeoutMinutes,
  TIMEOUT_MARGIN,
} from './lib/full-shards';
import { defaultTuple } from './cells';
import { CELL_SPEC, loadDurations, testKey, testWeight } from './lib/pr-shards';
import {
  measuredPace,
  measuredRelease,
  releaseWallClock,
  timedGroups,
  type ReleaseTimes,
  type TimedTest,
} from './lib/release-fit';
import { runReleaseFit } from './release-fit';
import * as releaseFit from './lib/release-fit';

const RC2_RUN = fileURLToPath(new URL('./fixtures/release-run-42966517304.json', import.meta.url));
const INVENTORY_RUN = fileURLToPath(
  new URL('./fixtures/inventory-run-43166869592.json', import.meta.url),
);

/** A CI Linux run's times, made up: twelve servers' cell tests, a cell's three viewports, and one harness spec. */
function times(overheadSeconds: number, pace?: number): ReleaseTimes {
  const tests: TimedTest[] = [];
  for (let server = 1; server <= 12; server += 1) {
    for (let cell = 0; cell < 100; cell += 1) {
      for (const [at, viewport] of ['390x844', '1024x768', '1440x900'].entries()) {
        const seconds = 20 + ((server * 31 + cell * 7 + at * 13) % 45);
        tests.push({
          project: `chromium s${server}`,
          file: CELL_SPEC,
          key: testKey(`cell-${server}-${cell}`, viewport, 'default', 'chromium'),
          seconds,
          ...(pace === undefined ? {} : { estimate: seconds / pace }),
        });
      }
    }
  }
  tests.push({ project: 'chromium harness', file: 'harness/menu.spec.ts', seconds: 280 });
  tests.push({ project: 'chromium harness', file: 'harness/menu.spec.ts', seconds: 140 });
  return { source: 'a made-up run', overheadSeconds, tests };
}

// v1.0.1-rc.3's shard 284/640 ran on a runner at about 1.8 times the run's median pace: 111 minutes
// against 61. A shard at the ceiling takes 80 minutes at the median, so at that pace it takes about
// 146, past a 120-minute timeout, and a candidate can't re-run a failed shard, since a re-run's
// timing never counts. The cap is 180 minutes (the coordinator's ruling, 2026-11-30), while the
// target stays fitted to 120 of them, so the plan keeps its shard count and a runner at up to 2.25
// times the median pace finishes a shard at the ceiling.
const RC3_SLOW_RUNNER_PACE = 111 / 61;

test("rc-quality's cap is 180 minutes, 19 at a time across its three jobs, and the per-shard target is still the one the inventory run measured fits to 120 of them: 5,041 s, which a runner at rc.3's slow pace finishes within the cap", () => {
  assert.equal(RELEASE_TIMEOUT_MINUTES, 180);
  assert.equal(releaseTimeoutMinutes(), RELEASE_TIMEOUT_MINUTES);
  assert.equal(RELEASE_PARALLEL, 19);
  assert.ok(RELEASE_PACE.source.trim().length > 0, 'RELEASE_PACE names its source');
  assert.equal(RELEASE_FIT_MINUTES, 120);
  assert.equal(RELEASE_CEILING, fitReleaseCeiling(RELEASE_PACE, RELEASE_FIT_MINUTES));
  assert.equal(RELEASE_CEILING, fitReleaseCeiling(RELEASE_PACE));
  assert.equal(RELEASE_CEILING, 5041);
  // At the median pace a shard at the ceiling takes 80 minutes (the next test); at rc.3's slow
  // runner's, it still ends within the cap.
  assert.ok(80 * RC3_SLOW_RUNNER_PACE < RELEASE_TIMEOUT_MINUTES, String(80 * RC3_SLOW_RUNNER_PACE));
  assert.ok(
    80 * RC3_SLOW_RUNNER_PACE > 120,
    "past the 120 minutes the cap was, as rc.3's shard was",
  );
});

test("RELEASE_PACE is inventory run 43166869592's at its median shard, over the release weights that run measured: a shard at the ceiling takes 80 minutes at the median, and the runners' spread past it stays inside the 1.5x margin", () => {
  const run = releaseFit.loadShardRun(INVENTORY_RUN);
  assert.equal(run.run, '43166869592');
  assert.equal(run.commit, 'f5212efb54ef81e4f0c711cf42c7cc2800faec4e');
  // The first run's 486 finished shards and the resume's 127; shard 309 ran as two parts.
  assert.equal(run.shards.length, 613);
  const fitted = releaseFit.fitMedianPace(run);
  // The fixed part is what each job took outside its run step, on the mean; the pace is the
  // median shard's measured time past it, per second of its estimate past FULL_FIXED, rounded up.
  assert.deepEqual(fitted, {
    overheadSeconds: 77,
    pace: 1.022,
    spread: { p50: 1, p90: 1.2, max: 1.5 },
  });
  assert.deepEqual(
    { overheadSeconds: RELEASE_PACE.overheadSeconds, pace: RELEASE_PACE.pace },
    { overheadSeconds: fitted.overheadSeconds, pace: fitted.pace },
  );
  assert.match(RELEASE_PACE.source, /43166869592/);
  assert.match(RELEASE_PACE.source, /43530446147/);
  assert.match(RELEASE_PACE.source, /median/);
  // At the median, half the run's shards took no more than their fixed part and estimate give.
  const covered = run.shards.filter(
    (shard) =>
      RELEASE_PACE.overheadSeconds + RELEASE_PACE.pace * (shard.estimate - FULL_FIXED) >=
      shard.jobSeconds,
  ).length;
  assert.ok(covered >= run.shards.length / 2, `${covered} of ${run.shards.length}`);
  // A shard estimated at the ceiling takes the 120 minutes it's fitted to over the margin at that
  // pace, and the inventory's slowest runner's pace, 1.5x the median, still ends it inside them.
  const usable = Math.floor((RELEASE_FIT_MINUTES * 60) / TIMEOUT_MARGIN);
  const atCeiling =
    RELEASE_PACE.overheadSeconds + RELEASE_PACE.pace * (RELEASE_CEILING - FULL_FIXED);
  assert.ok(atCeiling <= usable, `${atCeiling} > ${usable}`);
  assert.ok(fitted.spread.max <= TIMEOUT_MARGIN, `the spread ${fitted.spread.max}`);
  const slowestRunner =
    RELEASE_PACE.overheadSeconds +
    RELEASE_PACE.pace * fitted.spread.max * (RELEASE_CEILING - FULL_FIXED);
  assert.ok(slowestRunner <= RELEASE_FIT_MINUTES * 60, String(slowestRunner));
});

test("fitShardPace fits a run's slowest shard: rc.2's release run 42966517304, whose every shard its fixed part and estimate cover at that pace", () => {
  const run = releaseFit.loadShardRun(RC2_RUN);
  assert.equal(run.run, '42966517304');
  assert.equal(run.shards.length, 89);
  const fitted = releaseFit.fitShardPace(run);
  assert.deepEqual(fitted, { overheadSeconds: 51, pace: 0.76 });
  for (const shard of run.shards) {
    const predicted = fitted.overheadSeconds + fitted.pace * (shard.estimate - FULL_FIXED);
    assert.ok(
      predicted >= shard.jobSeconds,
      `shard ${shard.shard}: ${predicted} < ${shard.jobSeconds}`,
    );
  }
  // rc.2's own shards ran at most 40.1 minutes against the 80 its ceiling allowed.
  assert.equal(Math.max(...run.shards.map((shard) => shard.jobSeconds)), 2407);
});

test("the release weights are inventory run 43166869592's means by target, viewport and row: a test of a measured key weighs its mean, a skipped test the measured skip, and the PR weights hold none of them", () => {
  const durations = loadDurations();
  const release = durations.release!;
  assert.match(release.source ?? '', /43166869592/);
  assert.match(release.source ?? '', /43530446147/);
  const targets = release.targets!;
  assert.equal(Object.keys(targets).length, 378);
  assert.equal(release.skipped, 7.1);
  for (const [key, seconds] of Object.entries(targets)) {
    assert.match(key, /^[a-z0-9-]+ \d+x\d+ [a-z-]+$/, key);
    assert.ok(Number.isFinite(seconds) && seconds > 0, key);
  }
  const weights = releaseDurations(durations);
  const test = (target: string, row: string, skip?: string) => ({
    cell: {
      kind: 'composition' as const,
      state: 'complete',
      tuple: defaultTuple(target, 'system'),
      target,
    },
    viewport: { id: '1440x900' },
    row: { id: row },
    conditions: true,
    engineSkips: {},
    ...(skip ? { skip } : {}),
  });
  assert.equal(
    testWeight(test('raw-grid', 'default'), 'chromium', weights),
    targets['raw-grid 1440x900 default'],
  );
  assert.equal(
    testWeight(test('kinetic-cosmos', 'print'), 'chromium', weights),
    targets['kinetic-cosmos 1440x900 print'],
  );
  assert.equal(testWeight(test('raw-grid', 'default', 'a stand-in'), 'chromium', weights), 7.1);
  // A key the run didn't time weighs as the p90 weights would have it, without the targets.
  const { targets: _measured, ...p90 } = weights;
  void _measured;
  assert.equal(
    testWeight(test('a-new-composition', 'default'), 'chromium', weights),
    testWeight(test('a-new-composition', 'default'), 'chromium', p90),
  );
  // The PR's own weights have no measured targets, so a PR shard weighs as it did.
  assert.equal(durations.targets, undefined);
  assert.notEqual(
    testWeight(test('raw-grid', 'default'), 'chromium', durations),
    targets['raw-grid 1440x900 default'],
  );
});

test('a run file without its shards, or a shard without its estimate, fails to fit', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'release-run-'));
  try {
    const file = path.join(dir, 'run.json');
    writeFileSync(file, JSON.stringify({ source: 'x', run: '1', commit: 'a', shards: [] }));
    assert.throws(() => releaseFit.loadShardRun(file), /has its shards/);
    writeFileSync(
      file,
      JSON.stringify({
        source: 'x',
        run: '1',
        commit: 'a',
        shards: [{ shard: 1, jobSeconds: 9, runSeconds: 8 }],
      }),
    );
    assert.throws(() => releaseFit.loadShardRun(file), /shard 1 needs its estimate/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a pace fits the target to its 120 minutes over the margin: a slower pace or a longer fixed part lowers it, and one that leaves no time throws', () => {
  const usable = Math.floor((RELEASE_FIT_MINUTES * 60) / TIMEOUT_MARGIN);
  assert.equal(usable, 4800);
  assert.equal(fitReleaseCeiling({ overheadSeconds: 600, pace: 1.25 }), FULL_FIXED + 3360);
  assert.equal(fitReleaseCeiling({ overheadSeconds: 600, pace: 0.8 }), FULL_FIXED + 5250);
  assert.ok(fitReleaseCeiling({ overheadSeconds: 900, pace: 1 }) < RELEASE_CEILING);
  assert.throws(
    () => fitReleaseCeiling({ overheadSeconds: usable, pace: 1 }),
    /leaves no time within 4800s/,
  );
  assert.throws(() => fitReleaseCeiling({ overheadSeconds: 600, pace: 0 }), /can't fit a shard/);
});

test("given each test's measured time and a shard job's fixed part, the release plan's every shard stays within the 120 minutes it's fitted to over the 1.5x margin, in the fewest shards that do, every test once, and its wall-clock at max-parallel 18 is its shards in matrix order", () => {
  const run = times(600);
  const release = measuredRelease(run);
  assert.equal(release.usable, 4800);
  assert.ok(release.count > RELEASE_PARALLEL, 'more shards than slots, so the run goes in waves');
  for (const [at, seconds] of release.seconds.entries()) {
    assert.ok(seconds <= release.usable, `shard ${at + 1} at ${Math.round(seconds)}s`);
    assert.ok(seconds <= RELEASE_FIT_MINUTES * 60 - 2400, 'a 40-minute margin under the 120');
  }
  // The fewest that fit: one fewer leaves a shard over the target.
  const ceiling = fitReleaseCeiling({ overheadSeconds: run.overheadSeconds, pace: 1 });
  assert.throws(
    () => releasePlan(timedGroups(run.tests), { group: 0 }, release.count - 1, ceiling),
    /^Error: The release plan in \d+ shards leaves a shard/,
  );
  // Every cell test once, and the harness spec whole on one shard.
  const keys = release.shards.flatMap((shard) => shard.groups.flatMap((group) => group.tests));
  assert.deepEqual(
    keys.sort(),
    run.tests
      .filter((each) => each.file === CELL_SPEC)
      .map((each) => each.key!)
      .sort(),
  );
  assert.equal(
    release.shards.flatMap((shard) => shard.groups).filter((group) => group.file !== CELL_SPEC)
      .length,
    1,
  );
  // The run: 19 at a time, each shard taking the next free slot in matrix order.
  assert.deepEqual(
    { wall: release.wall, runner: release.runner },
    releaseWallClock(release.seconds, RELEASE_PARALLEL),
  );
  assert.ok(release.wall >= release.slowest);
  assert.ok(release.wall <= Math.ceil(release.count / RELEASE_PARALLEL) * release.slowest);
  assert.equal(release.pace, null);
  assert.equal(release.ceiling, null);
});

test('the wall-clock starts each shard in matrix order on the first slot to free, and counts every shard’s runner time', () => {
  assert.deepEqual(releaseWallClock([10, 10, 10], 2), { wall: 20, runner: 30 });
  assert.deepEqual(releaseWallClock([50, 10, 10, 10], 2), { wall: 50, runner: 80 });
  assert.deepEqual(releaseWallClock([10, 10, 50], 2), { wall: 60, runner: 70 });
  assert.deepEqual(releaseWallClock([30], RELEASE_PARALLEL), { wall: 30, runner: 30 });
});

test("with the plan's estimates in the times file, the measured pace fits the target that release-fit prints, and a malformed file fails", (t) => {
  const run = times(600, 1.25);
  assert.ok(Math.abs(measuredPace(run.tests)! - 1.25) < 1e-9);
  const release = measuredRelease(run);
  assert.equal(release.ceiling, fitReleaseCeiling({ overheadSeconds: 600, pace: release.pace! }));
  const dir = mkdtempSync(path.join(tmpdir(), 'release-fit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'times.json');
  writeFileSync(file, JSON.stringify(run));
  const lines: string[] = [];
  const errors: string[] = [];
  assert.equal(
    runReleaseFit(
      [file],
      (line) => lines.push(line),
      (line) => errors.push(line),
    ),
    0,
  );
  assert.equal(errors.length, 0, errors.join('\n'));
  assert.match(
    lines[1]!,
    new RegExp(
      `: ${release.count} shards, the slowest \\d+s of 4800s \\(120 minutes over 1\\.5x\\)`,
    ),
  );
  assert.match(
    lines[2]!,
    /^\[release-fit\] at 19 at a time: about \d+\.\d h of wall-clock, \d+ runner-minutes$/,
  );
  assert.match(
    lines[3]!,
    new RegExp(`pace: 1\\.250 \\} fits RELEASE_CEILING at ${release.ceiling}s`),
  );
  const bad = path.join(dir, 'bad.json');
  writeFileSync(
    bad,
    JSON.stringify({ ...run, tests: [{ project: 'chromium s1', file: CELL_SPEC, seconds: 3 }] }),
  );
  assert.equal(
    runReleaseFit(
      [bad],
      () => {},
      (line) => errors.push(line),
    ),
    1,
  );
  assert.match(errors.at(-1)!, /test 1 is a cell test, so it needs its key/);
  assert.equal(
    runReleaseFit(
      [],
      () => {},
      (line) => errors.push(line),
    ),
    1,
  );
});
