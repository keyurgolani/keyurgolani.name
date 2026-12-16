// A view transition the browser dropped, and the one rerun a round trip gets
// for it (#317). Chromium sometimes drops a cross-document view transition a
// page asked for and never skipped, on a loaded CI runner: the old page's
// pageswap has one, and the new page's pagereveal, its page opted in, has
// none (transition-drops.mjs, dropOf). A spec whose check needs that
// transition throws a TransitionDrop when its log shows one, and runs its
// round trip through withDropRerun: once more, from its first load, in a
// fresh browser context, as motion.ts's withStallRerun does for a stall
// (row 60). The rerun is never silent: the test carries one
// view-transition-drop-rerun annotation, whose description's fixed shape,
// `leg=<leg> from=<path> to=<path>`, tests/e2e/flux-wipe-drop.spec.ts pins,
// and failure-reporter.ts gives it a workflow warning. A drop on both runs
// fails, naming both. A skip the page asked for is no drop: it fails as
// itself, as does anything else the body throws.
import { test, type Page } from '@playwright/test';
import { TRANSITION_DROP_RERUN } from './transition-drops.mjs';

export { TRANSITION_DROP_RERUN };

/** How long the first page's close, and the fresh context's, may take: Playwright's close takes a screenshot of each page. */
export const DROP_CLOSE_MS = 2_000;

/** The browser dropped the view transition of one leg of a round trip, from one path to another. */
export class TransitionDrop extends Error {
  constructor(
    readonly leg: string,
    readonly from: string,
    readonly to: string,
    log: string,
  ) {
    super(
      `the browser dropped the view transition on the way ${leg}, ${from} to ${to}, which the page never skipped (swaps and reveals: ${log})`,
    );
    this.name = 'TransitionDrop';
  }

  /** TRANSITION_DROP_RERUN's description: `leg=<leg> from=<path> to=<path>`. */
  get annotation(): string {
    return `leg=${this.leg} from=${this.from} to=${this.to}`;
  }
}

/** `work`, settled or not after `ms`; a call left behind rejects once its page closes, quietly. */
async function within(work: Promise<unknown>, ms: number): Promise<void> {
  work.catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  try {
    await Promise.race([work.then(() => undefined), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs `run`, the round trip from its first load, on `page`. On a TransitionDrop, closes the page
 * and runs it once more, from its start, on the page `fresh` gives: a new page in a fresh browser
 * context, with a session of its own. The rerun is the test's TRANSITION_DROP_RERUN annotation,
 * naming the leg and the two paths. A drop on both runs fails, naming both; any other failure is
 * the body's own, on either run. A `fresh` that gives a page in the first page's own context fails
 * too. Closes the fresh page's context when the rerun ends, bounded.
 */
export async function withDropRerun(
  page: Page,
  run: (page: Page) => Promise<void>,
  fresh: () => Promise<Page>,
): Promise<void> {
  let first: TransitionDrop;
  try {
    await run(page);
    return;
  } catch (error) {
    if (!(error instanceof TransitionDrop)) throw error;
    first = error;
  }
  test.info().annotations.push({ type: TRANSITION_DROP_RERUN, description: first.annotation });
  await within(page.close(), DROP_CLOSE_MS);
  const again = await fresh();
  if (again.context() === page.context()) {
    throw new Error(
      `The rerun after ${first.message} got a page in the first page's own context: it needs a fresh one.`,
    );
  }
  try {
    await run(again);
  } catch (error) {
    if (!(error instanceof TransitionDrop)) throw error;
    throw new Error(
      `The browser dropped the view transition on both runs: first ${first.message}; then, in a fresh context, ${error.message}.`,
    );
  } finally {
    await within(again.context().close(), DROP_CLOSE_MS);
  }
}
