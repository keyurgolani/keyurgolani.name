import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { REPO_ROOT } from '../../ci/lib/reports.mjs';
import {
  dropOf,
  reportTransitionDrops,
  TRANSITION_DROP_RERUN,
  TRANSITION_DROP_SPEC,
} from './transition-drops.mjs';

// #317's way back, as flux-wipe.spec.ts's swaps-and-reveals log had it on PR #314's run
// 47475388661 (browser 1/4): the work page's swap had a transition, the page skipped none, and
// home's reveal came with none, opted in all the same.
const PR_314 =
  '58652 / pagereveal vt=false optin=true hash= ready=loading; 59526 / press; 59526 / navigate push; ' +
  '59563 / pageswap push vt=true wipe=none; ' +
  '59700 /work/project-name pagereveal vt=true optin=true hash= ready=loading; ' +
  '60151 /work/project-name finished; 60331 /work/project-name press; ' +
  '60332 /work/project-name navigate push; 60411 /work/project-name pageswap push vt=true wipe=none; ' +
  '60520 / pagereveal vt=false optin=true hash=#fx--sheet-work ready=loading; ';

test("the browser dropped the transition when the swap had one, the page skipped none, and the arrival, opted in, got none: #317's way back", () => {
  assert.deepEqual(dropOf(PR_314), { from: '/work/project-name', to: '/' });
});

test("an old ready that rejected is still the browser's drop: the page asked for no skip", () => {
  const log = PR_314.replace(
    '60411 /work/project-name pageswap push vt=true wipe=none; ',
    '60411 /work/project-name pageswap push vt=true wipe=none; 60420 /work/project-name old ready rejected InvalidStateError: Transition was aborted because of invalid state; ',
  );
  assert.deepEqual(dropOf(log), { from: '/work/project-name', to: '/' });
});

test("a skip the page asked for is no drop: Flux's own cut, a slow device's or Back's", () => {
  const log = PR_314.replace(
    '60411 /work/project-name pageswap push vt=true wipe=none; ',
    '60411 /work/project-name pageswap push vt=true wipe=none; 60411 /work/project-name skip; ',
  );
  assert.equal(dropOf(log), null);
});

test('an arrival with a transition is no drop, nor is an arrival that never opted in, nor a swap with none', () => {
  assert.equal(
    dropOf(
      PR_314.replace(
        '/ pagereveal vt=false optin=true hash=#',
        '/ pagereveal vt=true optin=true hash=#',
      ),
    ),
    null,
  );
  assert.equal(
    dropOf(
      PR_314.replace(
        '/ pagereveal vt=false optin=true hash=#',
        '/ pagereveal vt=false optin=false hash=#',
      ),
    ),
    null,
  );
  assert.equal(
    dropOf(
      PR_314.replace(
        '60411 /work/project-name pageswap push vt=true',
        '60411 /work/project-name pageswap push vt=false',
      ),
    ),
    null,
  );
});

test('a first load, an empty log, or none at all is no drop: no swap came before the reveal', () => {
  assert.equal(dropOf('58652 / pagereveal vt=false optin=true hash= ready=loading; '), null);
  assert.equal(dropOf(''), null);
  assert.equal(dropOf(null), null);
});

test('only the last reveal counts: an earlier drop that a later transition followed is no drop now', () => {
  const later =
    '60600 / press; 60600 / navigate push; 60650 / pageswap push vt=true wipe=none; ' +
    '60800 /work/project-name pagereveal vt=true optin=true hash= ready=loading; ';
  assert.equal(dropOf(PR_314 + later), null);
});

/** A test as Playwright's reporter API gives it, with what reportTransitionDrops reads. */
const testCase = (title, annotations, outcome = 'expected', file = 'flux-wipe.spec.ts') => ({
  title,
  annotations,
  location: { file: path.join(REPO_ROOT, 'tests/e2e', file), line: 152 },
  titlePath: () => ['', 'chromium', file, title],
  outcome: () => outcome,
});
const RERUN = {
  type: TRANSITION_DROP_RERUN,
  description: 'leg=back from=/work/project-name to=/',
};

/** What reportTransitionDrops prints, as GitHub Actions has it, or elsewhere. */
function run(tests, env = { GITHUB_ACTIONS: 'true' }) {
  const lines = [];
  const reruns = reportTransitionDrops(tests, { env, log: (line) => lines.push(line) });
  return { lines, reruns };
}

test('a test that took a drop rerun gives one warning, whatever its outcome, and one without gives none', () => {
  for (const outcome of ['expected', 'unexpected', 'flaky', 'skipped']) {
    const { lines, reruns } = run([
      testCase('under no-preference the curtain pours its ink', [RERUN], outcome),
      testCase('a click on a link goes at once', [{ type: 'route', description: '/' }]),
    ]);
    assert.deepEqual(
      lines,
      [
        '::warning title=view-transition-drop-rerun::tests/e2e/flux-wipe.spec.ts > under no-preference the curtain pours its ink leg=back from=/work/project-name to=/',
      ],
      outcome,
    );
    assert.equal(reruns.length, 1, outcome);
  }
  assert.deepEqual(run([testCase('t', [RERUN])], {}).lines, [
    'warning: view-transition-drop-rerun: tests/e2e/flux-wipe.spec.ts > t leg=back from=/work/project-name to=/',
  ]);
});

test("the drop rerun's own pins drop a transition on purpose: theirs give no warning", () => {
  const pin = testCase(
    'a drop on the way back gets one rerun',
    [RERUN],
    'expected',
    'flux-wipe-drop.spec.ts',
  );
  assert.equal(TRANSITION_DROP_SPEC, 'tests/e2e/flux-wipe-drop.spec.ts');
  const { lines, reruns } = run([pin, testCase('t', [RERUN])]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /flux-wipe\.spec\.ts > t /);
  assert.equal(reruns.length, 1);
});

test('the reporter reports the drop reruns beside the stall reruns, inside a try, before it looks for a gate', () => {
  const reporter = readFileSync(path.join(REPO_ROOT, 'tests/harness/failure-reporter.ts'), 'utf8');
  assert.match(reporter, /import \{ reportTransitionDrops \} from '\.\/transition-drops\.mjs';/);
  const onEnd = reporter.slice(reporter.indexOf('onEnd()'));
  const call = onEnd.indexOf('reportTransitionDrops(');
  assert.ok(call > 0, 'onEnd reports them');
  assert.ok(onEnd.lastIndexOf('try {', call) > 0, 'inside a try');
  const caught = onEnd.indexOf('} catch', call);
  assert.ok(
    caught > call && caught < onEnd.indexOf('currentGate()'),
    'caught before the gate check',
  );
});
