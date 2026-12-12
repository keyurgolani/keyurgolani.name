import type { Browser, Page } from '@playwright/test';
import { expect } from '../harness/fixtures';
import { TransitionDrop } from '../harness/transition-drop';
import { dropOf } from '../harness/transition-drops.mjs';

// Flux's wipe between home and a work's own page, as flux-wipe.spec.ts checks it and
// flux-wipe-drop.spec.ts pins its one rerun (#317): what each page the tab reveals records of its
// view transition (watch, seen), the way there (there), and the two round trips whose checks need
// the transition, each throwing a TransitionDrop when the browser dropped one the page never
// skipped, so withDropRerun (tests/harness/transition-drop.ts) runs it once more in a fresh context.

export interface Seen {
  readonly has: boolean;
  /** Whether the page left was under the first ink when it went (data-fx-wipe, at pageswap). */
  readonly covered?: string | null;
  /** Whether the transition that revealed this page has finished. */
  readonly done?: boolean;
  readonly anims?: readonly {
    readonly pseudo: string;
    readonly name: string;
    readonly props: readonly string[];
  }[];
}

/** Records, on each page the tab reveals, its view transition and the animations it runs. */
export async function watch(page: Page) {
  await page.addInitScript(() => {
    const seen: { has: boolean; covered?: string | null; done?: boolean; anims?: unknown[] } = {
      has: false,
      covered: sessionStorage.getItem('fx-covered'),
    };
    (window as unknown as { __fxSeen: typeof seen }).__fxSeen = seen;
    // Each page's swap and reveal, for a failure to say what the browser did.
    const note = (what: string) =>
      sessionStorage.setItem(
        'fx-log',
        `${sessionStorage.getItem('fx-log') ?? ''}${Date.now() % 100_000} ${location.pathname} ${what}; `,
      );
    addEventListener('click', () => note('press'), true);
    // A skip the page asks for (Flux's cut on a slow device or on Back), noted before the page goes:
    // without one, a transition the old page had and the new page lacks is the browser's drop (#317).
    if (typeof ViewTransition === 'function') {
      const skipTransition = ViewTransition.prototype.skipTransition;
      ViewTransition.prototype.skipTransition = function (this: ViewTransition) {
        note('skip');
        return skipTransition.call(this);
      };
    }
    (
      window as unknown as {
        navigation: {
          addEventListener(
            type: 'navigate',
            listener: (
              event: Event & { navigationType: string; destination: { sameDocument: boolean } },
            ) => void,
          ): void;
        };
      }
    ).navigation.addEventListener('navigate', (event) => {
      if (!event.destination.sameDocument) note(`navigate ${event.navigationType}`);
    });
    // Whether this document has opted in to cross-document transitions yet.
    const optedIn = () =>
      [...document.styleSheets].some((sheet) => {
        try {
          return [...sheet.cssRules].some((rule) => rule.cssText.startsWith('@view-transition'));
        } catch {
          return false;
        }
      });
    addEventListener('pageswap', (event) => {
      const swap = event as Event & {
        viewTransition?: ViewTransition | null;
        activation?: { navigationType?: string } | null;
      };
      note(
        `pageswap ${swap.activation === null ? 'null' : (swap.activation?.navigationType ?? 'undefined')} vt=${Boolean(swap.viewTransition)} wipe=${document.querySelector<HTMLElement>('.fx')?.dataset.fxWipe ?? 'none'}`,
      );
      swap.viewTransition?.ready.catch((error: Error) =>
        note(`old ready rejected ${error.name}: ${error.message}`),
      );
      const curtain = document.querySelector('.fx-wipe');
      const covered =
        document.querySelector<HTMLElement>('.fx')?.dataset.fxWipe === 'pour' &&
        curtain !== null &&
        getComputedStyle(curtain).clipPath === 'ellipse(140% 140% at 50% 100%)';
      sessionStorage.setItem('fx-covered', String(covered));
    });
    addEventListener('pagereveal', (event) => {
      const transition = (event as Event & { viewTransition?: ViewTransition | null })
        .viewTransition;
      note(
        `pagereveal vt=${Boolean(transition)} optin=${optedIn()} hash=${location.hash} ready=${document.readyState}`,
      );
      if (!transition) return;
      seen.has = true;
      const end = () => {
        seen.done = true;
        note('finished');
      };
      transition.finished.then(end, end);
      transition.ready.then(
        () => {
          seen.anims = document
            .getAnimations()
            .filter((animation) =>
              (animation.effect as KeyframeEffect | null)?.pseudoElement?.startsWith(
                '::view-transition',
              ),
            )
            .map((animation) => {
              const effect = animation.effect as KeyframeEffect;
              const props = new Set(
                effect
                  .getKeyframes()
                  .flatMap((frame) => Object.keys(frame))
                  .filter(
                    (key) => !['offset', 'computedOffset', 'easing', 'composite'].includes(key),
                  ),
              );
              return {
                pseudo: effect.pseudoElement,
                name: (animation as CSSAnimation).animationName ?? '',
                props: [...props],
              };
            });
        },
        () => (seen.anims = []),
      );
    });
  });
}

export const seen = (page: Page) =>
  page.evaluate(() => (window as unknown as { __fxSeen: Seen }).__fxSeen);

/** Home, then a work's own page by the first link to one. */
export async function there(page: Page) {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('main a[href*="/work/"]').first().click();
  await page.waitForURL((url) => url.pathname.startsWith('/work/'));
}

/** The tab's swaps and reveals, as watch() notes them. */
export const swapsAndReveals = (page: Page) =>
  page.evaluate(() => sessionStorage.getItem('fx-log') ?? '');

/**
 * Waits for `arrival` on the page `leg` led to. When it doesn't come, a TransitionDrop if the log
 * shows the browser dropped the transition the page never skipped; else its own failure, with the log.
 */
export async function arrived(page: Page, leg: string, arrival: () => Promise<unknown>) {
  try {
    await arrival();
  } catch (error) {
    const log = await swapsAndReveals(page);
    const drop = dropOf(log);
    if (drop) throw new TransitionDrop(leg, drop.from, drop.to, log);
    throw new Error(`${(error as Error).message}\nswaps and reveals: ${log}`);
  }
}

const pour = (s: Seen) =>
  s.anims?.find((each) => each.pseudo === '::view-transition-new(flux-wipe)');
const hold = (s: Seen) =>
  s.anims?.find((each) => each.pseudo === '::view-transition-old(flux-wipe)');

/** Under no-preference, home to a work and back: the curtain pours its ink both ways. */
export async function pourBothWays(page: Page) {
  await watch(page);
  await there(page);
  await arrived(page, 'there', () =>
    expect.poll(() => seen(page).then((s) => s.anims?.length ?? -1)).toBeGreaterThan(0),
  );
  let state = await seen(page);
  expect(state.has).toBe(true);
  expect(pour(state)?.name).toBe('flux-wipe-pour');
  expect(pour(state)?.props).toContain('clipPath');
  expect(hold(state)?.name).toBe('flux-wipe-hold');
  // The link went at once (pour-first is off, POUR_FIRST): the page left was never under the
  // ink before it went, and the ink plays and clears on the new page.
  expect(state.covered).toBe('false');
  // And back: the way on returns to the sheet that lists the work. Pressed once the arrival's
  // transition is done: a press while it still runs gets no transition (the browser drops it),
  // which isn't what this checks.
  await expect.poll(() => seen(page).then((s) => s.done === true)).toBe(true);
  await page.locator('.fx-case__back a').click();
  await page.waitForURL((url) => url.pathname === '/');
  await arrived(page, 'back', () =>
    expect.poll(() => seen(page).then((s) => s.anims?.length ?? -1)).toBeGreaterThan(0),
  );
  state = await seen(page);
  expect(pour(state)?.name).toBe('flux-wipe-pour');
  expect(state.covered).toBe('false');
}

/** Under reduced motion, home to a work: the transition is an opacity crossfade alone. */
export async function stillCrossfade(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await watch(page);
  await there(page);
  await arrived(page, 'there', () =>
    expect.poll(() => seen(page).then((s) => s.anims !== undefined)).toBe(true),
  );
  const state = await seen(page);
  expect(state.has).toBe(true);
  expect(state.anims!.length).toBeGreaterThan(0);
  expect(state.anims!.filter((each) => each.name === 'flux-wipe-pour')).toEqual([]);
  for (const each of state.anims!)
    expect(each.props, `${each.pseudo} ${each.name}`).toEqual(['opacity']);
}

/**
 * A page in a fresh browser context for withDropRerun: the test's own options (its viewport and
 * the rest) from Playwright's fixtures, as the context fixture takes them, the app as its base
 * URL, and nothing outside the app reached, as the harness's own context routes it.
 */
export function freshPage(browser: Browser, origin: string) {
  return async () => {
    const context = await browser.newContext({ baseURL: origin });
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort('blockedbyclient'),
    );
    return context.newPage();
  };
}
