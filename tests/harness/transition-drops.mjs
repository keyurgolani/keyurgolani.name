// A view transition the browser dropped (#317), and the one rerun a round trip
// gets for it (tests/harness/transition-drop.ts), out of the HTML report: each
// test that carries a view-transition-drop-rerun annotation gets one workflow
// warning, whatever its outcome, as a motion stall rerun does
// (stall-reruns.mjs). The rerun's own pins (tests/e2e/flux-wipe-drop.spec.ts)
// drop one on purpose, so theirs are no warning.
//
// Chromium sometimes drops a cross-document view transition that a page asked
// for and never skipped, on a loaded CI runner: flux-wipe.spec.ts's way back
// on PR #314's run 47475388661 (#317), its way there under reduced motion on
// main's push run for d7c414cc. The old page's pageswap has a transition, and
// the new page's pagereveal, its page opted in, has none. Locally it never
// came back (70 runs, at 1 and at 0.75 of a CPU).
import path from 'node:path';
import { escapeData, REPO_ROOT } from '../../ci/lib/reports.mjs';

/** The annotation's type, which transition-drop.ts writes and this reads. */
export const TRANSITION_DROP_RERUN = 'view-transition-drop-rerun';
/** The rerun's own pins, whose drops are stubbed: their reruns are self-tests, never warned. */
export const TRANSITION_DROP_SPEC = 'tests/e2e/flux-wipe-drop.spec.ts';

/**
 * The drop `log` shows, as `{ from, to }`, the two pages' paths, or null when it shows none. `log`
 * is the swaps-and-reveals log flux-wipe's watch() keeps in the tab's sessionStorage: entries
 * `<ms> <path> <what>`, each ended by `; `, among them `pageswap <type> vt=<bool> …`, `skip` (the
 * page called skipTransition()), and `pagereveal vt=<bool> optin=<bool> …`. A drop is a last
 * reveal with no transition though its page was opted in, after a swap that had one, with no skip
 * the page asked for since.
 */
export function dropOf(log) {
  const entries = String(log ?? '')
    .split('; ')
    .map((entry) => /^(\d+) (\S+) (.*)$/.exec(entry.trim()))
    .filter(Boolean)
    .map(([, , where, what]) => ({ where, what }));
  let reveal = -1;
  for (let at = entries.length - 1; at >= 0; at--) {
    if (entries[at].what.startsWith('pagereveal ')) {
      reveal = at;
      break;
    }
  }
  if (reveal < 0) return null;
  const arrival = entries[reveal].what;
  if (!/(^| )vt=false( |$)/.test(arrival) || !/(^| )optin=true( |$)/.test(arrival)) return null;
  for (let at = reveal - 1; at >= 0; at--) {
    const { where, what } = entries[at];
    if (what === 'skip') return null;
    if (what.startsWith('pagereveal ')) return null;
    if (what.startsWith('pageswap ')) {
      return /(^| )vt=true( |$)/.test(what) ? { from: where, to: entries[reveal].where } : null;
    }
  }
  return null;
}

/**
 * Each test that took a drop rerun, by its record name (`<file> > <title path>`, as
 * failure-reporter.ts names a failure) and its annotation's description, but the pins'.
 */
export function transitionDrops(tests) {
  return tests.flatMap((test) => {
    const file = path.relative(REPO_ROOT, test.location.file);
    if (file === TRANSITION_DROP_SPEC) return [];
    return test.annotations
      .filter(({ type }) => type === TRANSITION_DROP_RERUN)
      .map(({ description }) => ({
        test: `${file} > ${test.titlePath().slice(3).join(' > ') || test.title}`,
        description: description ?? '',
      }));
  });
}

/**
 * Reports every drop rerun in `tests` outside the pins: a `::warning title=view-transition-drop-rerun::`
 * line each in GitHub Actions, a plain warning line elsewhere. Returns them.
 */
export function reportTransitionDrops(tests, { env = process.env, log = console.log } = {}) {
  const reruns = transitionDrops(tests);
  for (const { test, description } of reruns) {
    const message = `${test} ${description}`;
    if (env.GITHUB_ACTIONS === 'true')
      log(`::warning title=${TRANSITION_DROP_RERUN}::${escapeData(message)}`);
    else log(`warning: ${TRANSITION_DROP_RERUN}: ${message}`);
  }
  return reruns;
}
