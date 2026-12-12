import { contractFixture } from '../../packages/variant-contract/src/node/fixtures';
import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { TRANSITION_DROP_RERUN, TransitionDrop, withDropRerun } from '../harness/transition-drop';
import { appFor } from './flux-shared';
import { freshPage, pourBothWays, stillCrossfade } from './flux-wipe-watch';

// The pins of the one rerun a round trip gets when the browser drops its view transition (#317,
// tests/harness/transition-drop.ts). withDropRerun's own are pinned on bodies that throw a
// TransitionDrop when told to, so a drop the browser makes on its own can't move them. How a drop
// is known is pinned on one leg of flux-wipe.spec.ts's own round trips, the way there under
// reduced motion: a drop is stubbed as the browser makes one, two elements sharing a
// view-transition-name as the old page goes, so its capture fails, and the new page's reveal comes
// with no transition though it opted in, with no skip the page asked for. The reruns these pins
// take are no workflow warning (tests/harness/transition-drops.mjs, TRANSITION_DROP_SPEC). On the
// complete fixture, under read-only.

const annotation = [
  { type: 'route', description: '/' },
  { type: 'route', description: '/work/[slug]' },
  { type: 'profile', description: 'read-only' },
];

test.use({
  viewport: { width: 1440, height: 900 },
  appOptions: appFor(contractFixture('complete')),
});

/** Every page `page` loads from now drops the transition it goes by when it leaves `from` (a path's start). */
async function dropLeaving(page: Page, from: string) {
  await page.addInitScript((from) => {
    if (!location.pathname.startsWith(from)) return;
    addEventListener('pageswap', () => {
      for (let twin = 0; twin < 2; twin++) {
        const twinned = document.body.appendChild(document.createElement('div'));
        twinned.style.cssText = 'view-transition-name: zz-twin; inline-size: 1px; block-size: 1px';
      }
    });
  }, from);
}

/** The test's drop reruns, as its annotations hold them. */
const reruns = () => test.info().annotations.filter(({ type }) => type === TRANSITION_DROP_RERUN);

/** #317's way back, as a body throws it. */
const back = () => new TransitionDrop('back', '/work/project-name', '/', '<the log>');

test(
  'a drop gets one rerun of the whole body, from its start, on a page in a fresh context, as an annotation',
  { annotation },
  async ({ page, browser, app }) => {
    const runs: Page[] = [];
    await withDropRerun(
      page,
      async (each) => {
        runs.push(each);
        await each.goto('/');
        if (runs.length === 1) throw back();
      },
      freshPage(browser, app.origin),
    );
    expect(reruns()).toEqual([
      { type: TRANSITION_DROP_RERUN, description: 'leg=back from=/work/project-name to=/' },
    ]);
    expect(runs).toHaveLength(2);
    expect(runs[0]!.isClosed(), 'the first page is closed').toBe(true);
    expect(runs[1]!.context()).not.toBe(page.context());
    expect(runs[1]!.isClosed(), "the fresh page's context is closed when the rerun ends").toBe(
      true,
    );
    // The fresh context has the test's own options, as the context fixture does.
    expect(runs[1]!.viewportSize()).toEqual({ width: 1440, height: 900 });
  },
);

test(
  'a body that drops nothing runs once, with no annotation',
  { annotation },
  async ({ page }) => {
    let count = 0;
    await withDropRerun(
      page,
      async () => {
        count++;
      },
      async () => {
        throw new Error('no fresh page is asked for');
      },
    );
    expect(count).toBe(1);
    expect(reruns()).toEqual([]);
  },
);

test(
  'a drop on both runs fails, naming both, after one rerun',
  { annotation },
  async ({ page, browser, app }) => {
    let count = 0;
    const run = withDropRerun(
      page,
      async () => {
        count++;
        throw back();
      },
      freshPage(browser, app.origin),
    );
    await expect(run).rejects.toThrow(
      'The browser dropped the view transition on both runs: first the browser dropped the view transition on the way back, /work/project-name to /, which the page never skipped (swaps and reveals: <the log>); then, in a fresh context, the browser dropped the view transition on the way back, /work/project-name to /, which the page never skipped (swaps and reveals: <the log>).',
    );
    expect(reruns()).toHaveLength(1);
    expect(count).toBe(2);
  },
);

test(
  "a body's own failure stands as itself, on the first run with no rerun, and on the rerun",
  { annotation },
  async ({ page, browser, app }) => {
    await expect(
      withDropRerun(
        page,
        async () => {
          throw new Error('the body’s own');
        },
        freshPage(browser, app.origin),
      ),
    ).rejects.toThrow(/^the body’s own$/);
    expect(reruns()).toEqual([]);
    let count = 0;
    const second = await browser.newContext();
    try {
      await expect(
        withDropRerun(
          await second.newPage(),
          async () => {
            count++;
            if (count === 1) throw back();
            throw new Error('the rerun’s own');
          },
          freshPage(browser, app.origin),
        ),
      ).rejects.toThrow(/^the rerun’s own$/);
    } finally {
      await second.close();
    }
    expect(reruns()).toHaveLength(1);
    expect(count).toBe(2);
  },
);

test(
  "a fresh() that gives a page in the first page's own context fails, rather than rerun there",
  { annotation },
  async ({ page, context }) => {
    let count = 0;
    const run = withDropRerun(
      page,
      async () => {
        count++;
        throw back();
      },
      () => context.newPage(),
    );
    await expect(run).rejects.toThrow(
      "The rerun after the browser dropped the view transition on the way back, /work/project-name to /, which the page never skipped (swaps and reveals: <the log>) got a page in the first page's own context: it needs a fresh one.",
    );
    expect(count).toBe(1);
  },
);

test(
  'a reveal with no transition, its page opted in, after a swap that had one the page never skipped, is a drop that names its leg and both paths',
  { annotation },
  async ({ page }) => {
    await dropLeaving(page, '/');
    const run = stillCrossfade(page);
    await expect(run).rejects.toBeInstanceOf(TransitionDrop);
    const drop = (await run.catch((error: unknown) => error)) as TransitionDrop;
    expect([drop.leg, drop.from, drop.to]).toEqual(['there', '/', '/work/project-name']);
    expect(drop.message).toMatch(
      /swaps and reveals: .*\/ pageswap push vt=true [^;]*; .*\/work\/project-name pagereveal vt=false optin=true /s,
    );
  },
);

test(
  "a skip the page asks for is no drop: Flux's cut on a slow device fails as itself, its log with it",
  { annotation },
  async ({ page }) => {
    // Two cores: Flux's slowDevice() holds, so its pageswap skips the transition (FX-M5).
    await page.addInitScript(() =>
      Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 2 }),
    );
    const error = await pourBothWays(page).then(
      () => null,
      (error: unknown) => error as Error,
    );
    expect(error).not.toBeNull();
    expect(error).not.toBeInstanceOf(TransitionDrop);
    expect(error!.message).toMatch(
      /\nswaps and reveals: .* \/ pageswap push vt=true [^;]*; \d+ \/ skip; /s,
    );
  },
);
