import type { BrowserContext, Page, Request } from '@playwright/test';
import { expect, test, type App } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft, signIn } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import { openTask } from '../harness/studio-tasks';
import { editAsFile, loadStudio, saveNow, shellReady } from '../harness/studio-dock';

// Studio's Sign out (#8, Slice 1) can't lose a click (row 88), against the
// built server with the password provider. The server renders the button,
// the shell hydrates from a chunk of its own (studio-entry.tsx), and on main
// 7c524568d only the owner adapter, a chunk the hydrated shell asks for,
// can sign out. CI run 42360159561 clicked once the shell had hydrated and
// before the adapter came: the header said "Couldn't sign out. Try again."
// and sent nothing, and the workspace that took over erased the message.
// Each case holds what it needs to land in its wait every run: the page's
// script chunks, the adapter's alone, the first load's answer, or the
// tab's own way to sign-in. And the guards: Discard clears the journal
// before the request, and another tab's discard is never undone.
const STUDIO = { type: 'route', description: '/studio' };

const secret = ownerSecret();
test.use({ appOptions: ownerApp(secret.hash) });

const SIGNED_OUT = '/studio/sign-in?state=signed_out';
const JOURNAL_KEY = 'portfolio-studio:journal:v1';
/** Next's script chunks; the stylesheets go through, since holding them holds DOMContentLoaded too. */
const SCRIPT_CHUNK = /\/_next\/static\/chunks\/[^?#]+\.js(?:[?#].*)?$/;
/** The owner adapter's chunk, the one script that names its commands (studio-recovery.spec.ts). */
const OWNER_CHUNK = /["']draft\.applyEdits["']/;
/**
 * What Playwright says when a route outlives its page, its context or the test: the closed-target
 * message, or "Test ended." when the test finishes first (#214's plant saw both). Playwright gives
 * no closed state for a context or a finished test, so page.isClosed() and these two are the checks.
 */
const CLOSED = /Target page, context or browser has been closed|Test ended/;
/** How long a click has to land while the chunks are held. */
const LANDS_MS = 1_000;
/**
 * How long W2 looks for "Couldn't sign out" while the owner adapter's chunk is still held: main
 * shows it at once, and it must be read before the adapter loads, since the workspace that takes
 * over then mounts a Sign out of its own, without it. Well under the shell's 5 s BACKEND_TIMEOUT_MS.
 */
const REFUSAL_MS = 1_000;
/** How long a first load's late answer gets to reach a page whose way to sign-in is held. */
const LATE_ANSWER_MS = 1_000;
/**
 * How long a page whose native Sign out the page or the reader stopped gets to reach sign-in on
 * its own, as no answer of the post's ever takes it there: well past OWN_SIGN_OUT_WAIT_MS
 * (own-sign-out.ts, 5 s), after which it asks the server.
 */
const STOPPED_POST_LANDS_MS = 15_000;
/** The shell's first reads, which a 401 answers once the session has ended. */
const FIRST_READS = ['/api/studio/draft.getWorking', '/api/studio/live.get'];
const isFirstRead = (url: string) => FIRST_READS.includes(new URL(url).pathname);
/** What a test's init script asks before it stops the page: nothing the app serves. */
const STOP_PATH = '/__test/stop-the-page';
/**
 * Well past CHOICE_WAIT_MS (session-end.ts, 500 ms), when a plain logout with no choice after it
 * ends a page, so a page timer a busy runner fires late still fires inside the hold.
 */
const PAST_CHOICE_WAIT_MS = 1_500;

/** A promise the test settles when it lets go of what it holds. */
function hold(): { readonly held: Promise<void>; readonly release: () => void } {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { held, release };
}

/** A promise that settles the first time the test calls `signal`. */
function signal(): { readonly seen: Promise<void>; readonly signal: () => void } {
  let fire = () => {};
  const seen = new Promise<void>((resolve) => {
    fire = resolve;
  });
  return { seen, signal: () => fire() };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Every Studio operation the page sends, from now on, by name. */
function studioCallsOf(page: Page): string[] {
  const sent: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/studio/')) sent.push(pathname.slice('/api/studio/'.length));
  });
  return sent;
}

/** Every auth.logout the page sends, from now on. */
function logoutsOf(page: Page): Request[] {
  const sent: Request[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/studio/auth.logout'
    )
      sent.push(request);
  });
  return sent;
}

/** Whether `click` settled within LANDS_MS, recorded on the test: main lands it, a not-ready button waits. */
async function landed(click: Promise<void>, what: string): Promise<void> {
  const settled = await Promise.race([
    click.then(
      () => true,
      () => true,
    ),
    pause(LANDS_MS).then(() => false),
  ]);
  test.info().annotations.push({
    type: 'row 88 click',
    description: settled
      ? `the click landed on the server's Sign out ${what}`
      : `the click waited ${what}, for a Sign out that can act`,
  });
}

/** The dock shell's section link for a classic task, which carries aria-current once it's the section. */
const taskLink = (page: Page, label: string) =>
  page
    .getByRole('navigation', { name: 'Studio sections' })
    .getByRole('link', { name: label === 'Appearance' ? 'Look' : label, exact: true });

const signOutButton = (page: Page) => page.getByRole('button', { name: 'Sign out' });
const couldNotSignOut = (page: Page) => page.getByText("Couldn't sign out. Try again.");

/** The journal's raw text, read from `page`, which shares the origin's localStorage. */
const journalText = (page: Page) => page.evaluate((key) => localStorage.getItem(key), JOURNAL_KEY);

/** Opens Content's source mode on a seeded draft and leaves unsaved text in the journal. */
async function unsavedText(page: Page, saved: string): Promise<void> {
  // Studio v1.1 autosaves text: a save that can't go keeps it unsaved, in the journal.
  await page.route('**/api/studio/draft.save', (route) => route.abort('failed'));
  await openTask(page, 'Content');
  await editAsFile(page);
  const portfolio = page.getByLabel(/^portfolio\.(?:yml|json)$/);
  await expect(portfolio).toHaveValue(saved);
  await portfolio.fill(`${saved}# not saved yet\n`);
  await expect
    .poll(async () => (JSON.parse((await journalText(page)) ?? '[]') as unknown[]).length)
    .toBe(1);
}

test(
  "a Sign out clicked once the shell has hydrated, while its owner adapter is still on its way, signs out, and never says it couldn't (row 88, W2)",
  { annotation: [STUDIO] },
  async ({ page, context, app }) => {
    await signIn(page, app, secret.password);
    const tab = await context.newPage();
    const { held, release } = hold();
    const adapter = signal();
    await tab.route(SCRIPT_CHUNK, async (route) => {
      // Every chunk the tab asks for comes through here, the sign-in page's after it signs out
      // too, so the test can end with one still on its way (#205 and #206 on CI Linux). A page
      // that has gone has nothing left to fetch or answer; any other failure still fails the test.
      const fetched = await route
        .fetch()
        .then(async (response) => ({ response, body: await response.text() }))
        .catch((error: unknown) => {
          if (tab.isClosed() || CLOSED.test(String(error))) return null;
          throw error;
        });
      if (fetched === null) return;
      if (OWNER_CHUNK.test(fetched.body)) {
        adapter.signal();
        await held;
      }
      await route.fulfill(fetched).catch((error: unknown) => {
        if (!tab.isClosed() && !CLOSED.test(String(error))) throw error;
      });
    });
    const logouts = logoutsOf(tab);
    await tab.goto('/studio', { waitUntil: 'domcontentloaded' });
    // Only the hydrated shell's effect asks for the owner adapter (studio-shell.tsx).
    await adapter.seen;
    // And the fresh tab's landing task has taken aria-current from the server's Content (OWN-3).
    await expect(taskLink(tab, 'Appearance')).toHaveAttribute('aria-current', 'page');
    const click = signOutButton(tab).click();
    await landed(click, "while the owner adapter's chunk was held");
    // Still held: nothing may say the sign-out was refused.
    await expect
      .soft(couldNotSignOut(tab), 'nothing refused the sign-out')
      .toBeHidden({ timeout: REFUSAL_MS });
    release();
    await click;
    await expect.soft(tab).toHaveURL(`${app.origin}${SIGNED_OUT}`);
    expect(logouts, 'one auth.logout').toHaveLength(1);
    // The sign-in page's chunks may still be on their way: let them go before the context closes.
    await tab.unrouteAll({ behavior: 'ignoreErrors' });
  },
);

test(
  'a Sign out clicked before the shell hydrates is the native form post, and signs out, once (row 88c-RC2, was row 88 W1)',
  { annotation: [STUDIO] },
  async ({ page, context, app }) => {
    await signIn(page, app, secret.password);
    const tab = await context.newPage();
    const { held, release } = hold();
    const scripts: string[] = [];
    await tab.route(SCRIPT_CHUNK, async (route) => {
      scripts.push(route.request().url());
      await held;
      await route.continue().catch(() => {});
    });
    const calls = studioCallsOf(tab);
    const logouts = logoutsOf(tab);
    // Async chunks don't hold DOMContentLoaded, so the server's markup is all there is.
    await tab.goto('/studio', { waitUntil: 'domcontentloaded' });
    expect(scripts.length, 'a script chunk is held').toBeGreaterThan(0);
    expect(calls, 'no Studio request before the scripts').toEqual([]);
    const button = signOutButton(tab);
    await expect(button).toBeVisible();
    const started = Date.now();
    // Sign out is a form from the first byte (row 88c-RC2): with no script yet, the click is the
    // native post, and it lands while every script chunk is still held.
    const click = button.click();
    await landed(click, 'while every script chunk was held');
    await pause(Math.max(0, LANDS_MS - (Date.now() - started)));
    release();
    await click;
    // Soft, so a run that stays on /studio says how many auth.logout requests went too.
    await expect.soft(tab).toHaveURL(`${app.origin}${SIGNED_OUT}`);
    expect(logouts, 'one auth.logout').toHaveLength(1);
  },
);

test(
  'a Sign out clicked before the shell hydrates lands on signed out, though the shell hydrates while the post is on its way and its first reads answer 401 (row 88c-RC2)',
  { annotation: [STUDIO] },
  async ({ page, context, app }) => {
    await signIn(page, app, secret.password);
    // The tab is the one Studio page: none other hears the session end and says so on the channel.
    await page.goto('about:blank');
    const tab = await context.newPage();
    const scripts = hold();
    await tab.route(SCRIPT_CHUNK, async (route) => {
      await scripts.held;
      await route.continue().catch(() => {});
    });
    // The server takes the post, and the session ends; its 303 to sign-in waits, so the page is
    // still there when its script runs. #323's run 48981830450 met this by chance.
    const answer = hold();
    const signedOut = signal();
    const answers: number[] = [];
    await tab.route('**/api/studio/auth.logout', async (route) => {
      // As the browser sends it: auth.logout takes a form on the exact Origin with Sec-Fetch-Site
      // same-origin, which the browser adds past the point a route sees the request.
      const headers = {
        ...(await route.request().allHeaders()),
        origin: app.origin,
        'sec-fetch-site': 'same-origin',
      };
      const response = await route.fetch({ headers, maxRedirects: 0 });
      answers.push(response.status());
      signedOut.signal();
      await answer.held;
      // A navigation a later one replaced has no request left to answer.
      await route.fulfill({ response }).catch(() => {});
    });
    const signIns: string[] = [];
    tab.on('request', (request) => {
      const url = new URL(request.url());
      if (request.resourceType() === 'document' && url.pathname === '/studio/sign-in')
        signIns.push(url.search);
    });
    // The shell's first reads: the first answer is enough, as a tab that leaves on it cancels the other.
    const firstRead = tab.waitForResponse((response) =>
      ['/api/studio/draft.getWorking', '/api/studio/live.get'].includes(
        new URL(response.url()).pathname,
      ),
    );
    // Async chunks don't hold DOMContentLoaded, so the server's markup is all there is.
    await tab.goto('/studio', { waitUntil: 'domcontentloaded' });
    // With no script yet, the click is the native post.
    const click = signOutButton(tab).click();
    await signedOut.seen;
    expect(answers, "the post's answer").toEqual([303]);
    scripts.release();
    expect((await firstRead).status(), 'a first read').toBe(401);
    await pause(LATE_ANSWER_MS);
    answer.release();
    await click;
    await expect.soft(tab).toHaveURL(`${app.origin}${SIGNED_OUT}`);
    expect(signIns, 'one way to sign-in, as signed out').toEqual(['?state=signed_out']);
    await tab.unrouteAll({ behavior: 'ignoreErrors' });
  },
);

/**
 * The tab of a native Sign out whose post the server took, and whose answer is held: the page's
 * script chunks wait for the post, and every sign-in the tab goes to is recorded.
 */
async function signedOutPostHeld({
  page,
  context,
  app,
}: {
  readonly page: Page;
  readonly context: BrowserContext;
  readonly app: App;
}) {
  await signIn(page, app, secret.password);
  // The tab is the one Studio page: none other hears the session end and says so on the channel.
  await page.goto('about:blank');
  const tab = await context.newPage();
  const scripts = hold();
  await tab.route(SCRIPT_CHUNK, async (route) => {
    await scripts.held;
    await route.continue().catch(() => {});
  });
  const answer = hold();
  const signedOut = signal();
  const answers: number[] = [];
  await tab.route('**/api/studio/auth.logout', async (route) => {
    // As the browser sends it (the first-read race's case above).
    const headers = {
      ...(await route.request().allHeaders()),
      origin: app.origin,
      'sec-fetch-site': 'same-origin',
    };
    const response = await route.fetch({ headers, maxRedirects: 0 });
    answers.push(response.status());
    signedOut.signal();
    await answer.held;
    // A navigation the page stopped, or a later one replaced, has no request left to answer.
    await route.fulfill({ response }).catch(() => {});
  });
  const signIns: string[] = [];
  tab.on('request', (request) => {
    const url = new URL(request.url());
    if (request.resourceType() === 'document' && url.pathname === '/studio/sign-in')
      signIns.push(url.search);
  });
  return { tab, scripts, answer, signedOut, answers, signIns };
}

test(
  'a Sign out clicked before the shell hydrates lands on signed out, though the page stops its post once the shell has hydrated and a read then answers 401 (row 88c-RC2)',
  { annotation: [STUDIO] },
  async ({ page, context, app }) => {
    const { tab, scripts, answer, signedOut, answers, signIns } = await signedOutPostHeld({
      page,
      context,
      app,
    });
    // The first reads are on their way when the page stops, and the stop takes them with it.
    const reads = hold();
    await tab.route(
      (url) => isFirstRead(url.href),
      async (route) => {
        await reads.held;
        await route.continue().catch(() => {});
      },
    );
    const sent = new Set<string>();
    tab.on('request', (request) => {
      if (isFirstRead(request.url())) sent.add(new URL(request.url()).pathname);
    });
    // Whatever the page asks of auth.session waits for the read's 401, so the read comes first.
    const read401 = signal();
    await tab.route('**/api/studio/auth.session', async (route) => {
      await read401.seen;
      await route.continue().catch(() => {});
    });
    // The page stops its own way to sign-in, as a script of its own may: window.stop(). Nothing
    // evaluates in a page whose navigation is on its way, so an init script calls it once the
    // test answers its request.
    const stop = hold();
    await tab.route(`**${STOP_PATH}`, async (route) => {
      await stop.held;
      await route.fulfill({ status: 204 }).catch(() => {});
    });
    await tab.addInitScript(
      ({ path, at }) => {
        if (location.pathname === at)
          void fetch(path).then(
            () => window.stop(),
            () => {},
          );
      },
      { path: STOP_PATH, at: '/studio' },
    );
    await tab.goto('/studio', { waitUntil: 'domcontentloaded' });
    // With no script yet, the click is the native post. A click whose navigation stops may settle
    // either way.
    const click = signOutButton(tab)
      .click()
      .catch(() => {});
    await signedOut.seen;
    expect(answers, "the post's answer").toEqual([303]);
    scripts.release();
    await expect.poll(() => sent.size, { message: 'both first reads on their way' }).toBe(2);
    stop.release();
    const failed = tab.getByRole('alert').filter({ hasText: "Studio couldn't read the draft." });
    await expect(failed).toBeVisible();
    reads.release();
    const answered = tab.waitForResponse(
      (response) => isFirstRead(response.url()) && response.status() === 401,
    );
    await failed.getByRole('button', { name: 'Try again' }).click();
    await answered;
    read401.signal();
    await expect(tab).toHaveURL(`${app.origin}${SIGNED_OUT}`, { timeout: STOPPED_POST_LANDS_MS });
    expect(signIns, 'one way to sign-in, as signed out').toEqual(['?state=signed_out']);
    answer.release();
    await click;
    await tab.unrouteAll({ behavior: 'ignoreErrors' });
  },
);

test(
  'a Sign out clicked before the shell hydrates lands on signed out, though the reader stops its post after the first reads answered 401, and nothing reads after (row 88c-RC2)',
  { annotation: [STUDIO] },
  async ({ page, context, app }) => {
    const { tab, scripts, answer, signedOut, answers, signIns } = await signedOutPostHeld({
      page,
      context,
      app,
    });
    const firstRead = tab.waitForResponse((response) => isFirstRead(response.url()));
    await tab.goto('/studio', { waitUntil: 'domcontentloaded' });
    const click = signOutButton(tab)
      .click()
      .catch(() => {});
    await signedOut.seen;
    expect(answers, "the post's answer").toEqual([303]);
    scripts.release();
    expect((await firstRead).status(), 'a first read').toBe(401);
    // The reader presses Stop, or Esc: the browser stops the page's navigation.
    const cdp = await context.newCDPSession(tab);
    await cdp.send('Page.stopLoading');
    await expect(tab).toHaveURL(`${app.origin}${SIGNED_OUT}`, { timeout: STOPPED_POST_LANDS_MS });
    expect(signIns, 'one way to sign-in, as signed out').toEqual(['?state=signed_out']);
    answer.release();
    await click;
    await tab.unrouteAll({ behavior: 'ignoreErrors' });
  },
);

/** What the page's ask of auth.session meets: the server, a failed connection, or no answer. */
type Ask = 'answered' | 'fails' | 'unanswered';

/**
 * A Sign out clicked before the shell hydrates (the keep or the discard submit), whose post the
 * reader stops before the server takes it, so the session goes on. The page's scripts run once the
 * post is on its way, its first reads answer 200, the reader stops the post (Page.stopLoading, as
 * Stop or Esc does), and the shell is ready. Every ask of auth.session is recorded and meets `ask`.
 */
async function stoppedBeforeTheServer({
  page,
  context,
  app,
  ask,
  submit = 'Sign out',
  signedIn = false,
  asking,
}: {
  readonly page: Page;
  readonly context: BrowserContext;
  readonly app: App;
  readonly ask: Ask;
  readonly submit?: 'Sign out' | 'Discard unsaved changes and sign out';
  /** `page` has signed in already. */
  readonly signedIn?: boolean;
  /** Runs as the page asks, before its ask goes on to the server. */
  readonly asking?: () => Promise<unknown>;
}) {
  if (!signedIn) await signIn(page, app, secret.password);
  // The tab is the one Studio page: none other hears the session end and says so on the channel.
  await page.goto('about:blank');
  const tab = await context.newPage();
  const scripts = hold();
  await tab.route(SCRIPT_CHUNK, async (route) => {
    await scripts.held;
    await route.continue().catch(() => {});
  });
  // The post never reaches the server.
  const post = hold();
  const posted = signal();
  await tab.route('**/api/studio/auth.logout', async (route) => {
    posted.signal();
    await post.held;
    await route.abort().catch(() => {});
  });
  const asks: string[] = [];
  const asked = signal();
  const unanswered = hold();
  await tab.route('**/api/studio/auth.session', async (route) => {
    asks.push(new URL(route.request().url()).search);
    asked.signal();
    if (ask === 'fails') return route.abort('failed').catch(() => {});
    if (ask === 'unanswered') await unanswered.held;
    await asking?.();
    await route.continue().catch(() => {});
  });
  const signIns: string[] = [];
  tab.on('request', (request) => {
    const url = new URL(request.url());
    if (request.resourceType() === 'document' && url.pathname === '/studio/sign-in')
      signIns.push(url.search);
  });
  const firstRead = tab.waitForResponse((response) => isFirstRead(response.url()));
  await tab.goto('/studio', { waitUntil: 'domcontentloaded' });
  const click = tab
    .getByRole('button', { name: submit, exact: true })
    .click()
    .catch(() => {});
  await posted.seen;
  scripts.release();
  expect((await firstRead).status(), 'a first read: still signed in').toBe(200);
  // Nothing reads a page whose navigation is on its way, so the shell's readiness is checked after.
  const cdp = await context.newCDPSession(tab);
  await cdp.send('Page.stopLoading');
  await shellReady(tab);
  /** Lets go of what the test holds, once it's done with the tab. */
  const done = async () => {
    unanswered.release();
    post.release();
    await click;
    await tab.unrouteAll({ behavior: 'ignoreErrors' });
  };
  return { tab, asks, asked, signIns, done };
}

/** Past the page's wait and its bound on the ask's answer (own-sign-out.ts, 5 s each). */
const PAST_THE_ASK_MS = 2 * 5_000 + LATE_ANSWER_MS;
/** A test that waits out the page's wait and the ask's bound, on a runner at 1 CPU. */
const OUTLASTS_THE_ASK_MS = 90_000;

test(
  'a Sign out clicked before the shell hydrates, whose post the reader stops before the server takes it, leaves the tab signed in once the page has asked, and Studio goes on (row 88c-RC2)',
  { annotation: [STUDIO] },
  async ({ page, context, app }) => {
    await signIn(page, app, secret.password);
    await page.goto('about:blank');
    const tab = await context.newPage();
    const scripts = hold();
    await tab.route(SCRIPT_CHUNK, async (route) => {
      await scripts.held;
      await route.continue().catch(() => {});
    });
    // The post never reaches the server, so the session goes on.
    const post = hold();
    const posted = signal();
    await tab.route('**/api/studio/auth.logout', async (route) => {
      posted.signal();
      await post.held;
      await route.abort().catch(() => {});
    });
    const signIns: string[] = [];
    tab.on('request', (request) => {
      const url = new URL(request.url());
      if (request.resourceType() === 'document' && url.pathname === '/studio/sign-in')
        signIns.push(url.search);
    });
    const firstRead = tab.waitForResponse((response) => isFirstRead(response.url()));
    const asked = tab.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/studio/auth.session',
      { timeout: STOPPED_POST_LANDS_MS },
    );
    await tab.goto('/studio', { waitUntil: 'domcontentloaded' });
    const click = signOutButton(tab)
      .click()
      .catch(() => {});
    await posted.seen;
    scripts.release();
    expect((await firstRead).status(), 'a first read: still signed in').toBe(200);
    // The reader presses Stop, or Esc. Nothing reads a page whose navigation is on its way, so the
    // shell's readiness is checked after.
    const cdp = await context.newCDPSession(tab);
    await cdp.send('Page.stopLoading');
    await shellReady(tab);
    expect((await asked).status(), 'the page asked, once its wait was over').toBe(200);
    await pause(LATE_ANSWER_MS);
    await expect(tab).toHaveURL(`${app.origin}/studio`);
    expect(signIns, 'no way to sign-in').toEqual([]);
    // Studio goes on: its own Sign out signs out, as it would have.
    await tab.unroute('**/api/studio/auth.logout');
    await signOutButton(tab).click();
    await expect(tab).toHaveURL(`${app.origin}${SIGNED_OUT}`);
    expect(signIns, 'one way to sign-in, as signed out').toEqual(['?state=signed_out']);
    post.release();
    await click;
    await tab.unrouteAll({ behavior: 'ignoreErrors' });
  },
);

test(
  "a Sign out whose post the reader stops before the server takes it, and whose page can't reach the server when it asks, stays on Studio and never says signed out: Studio goes on, and its own Sign out signs out (row 88c-RC2)",
  { annotation: [STUDIO] },
  async ({ page, context, app }) => {
    test.setTimeout(OUTLASTS_THE_ASK_MS);
    const { tab, asks, asked, signIns, done } = await stoppedBeforeTheServer({
      page,
      context,
      app,
      ask: 'fails',
    });
    await asked.seen;
    await pause(PAST_THE_ASK_MS);
    // Only a 401 is the server's word that the session is over: a failed ask says nothing.
    await expect(tab).toHaveURL(`${app.origin}/studio`);
    expect(signIns, 'no way to sign-in').toEqual([]);
    expect(asks, 'one ask for the post').toHaveLength(1);
    await tab.unroute('**/api/studio/auth.logout');
    await signOutButton(tab).click();
    await expect(tab).toHaveURL(`${app.origin}${SIGNED_OUT}`);
    expect(signIns, 'one way to sign-in, as signed out').toEqual(['?state=signed_out']);
    await done();
  },
);

test(
  "a Sign out whose post the reader stops before the server takes it, and whose page's ask never answers, stops holding what the session channel says once the ask's bound is over (row 88c-RC2)",
  { annotation: [STUDIO] },
  async ({ page, context, app }) => {
    test.setTimeout(OUTLASTS_THE_ASK_MS);
    const { tab, asks, asked, signIns, done } = await stoppedBeforeTheServer({
      page,
      context,
      app,
      ask: 'unanswered',
    });
    // Another tab of the site, which hears nothing on the channel and says what it's told.
    const other = await context.newPage();
    await other.goto('/studio/sign-in');
    await asked.seen;
    // A plain logout, as another tab's 401 posts: heard once the page has stopped waiting for its
    // answer, and never while the post counts.
    await expect(async () => {
      await other.evaluate(() => new BroadcastChannel('studio-session').postMessage('logout'));
      await expect(tab).toHaveURL(/\/studio\/sign-in\?state=signed_out/, { timeout: 1_000 });
    }).toPass({ timeout: STOPPED_POST_LANDS_MS });
    expect(signIns, 'one way to sign-in, as signed out').toHaveLength(1);
    expect(asks, 'one ask for the post').toHaveLength(1);
    await done();
  },
);

for (const ask of ['answered', 'fails'] as const) {
  test(
    `a discard Sign out whose post the reader stops before the server takes it, and whose page's ask ${ask === 'answered' ? 'says the session goes on' : "can't reach the server"}, drops nothing: the journal stays, and a 401 after keeps it, as session ended (row 88c-RC2)`,
    { annotation: [STUDIO] },
    async ({ page, context, app }) => {
      test.setTimeout(OUTLASTS_THE_ASK_MS);
      const draft = await seedDraft(app, `Rowan Discard ${ask}`);
      await signIn(page, app, secret.password);
      const saved = draft.documents.portfolio.sourceText;
      await unsavedText(page, saved);
      // The journal's entry, read from a page of the origin: no Studio page, so none hears the channel.
      const reader = await context.newPage();
      await reader.goto('/studio/sign-in');
      const journal = async () => (await journalText(reader)) ?? '';
      expect(await journal(), 'the unsaved text, in the journal').toContain('# not saved yet');
      // Its saves fail as the first page's did, until the test has them answer 401.
      let unauthorized = false;
      await context.route('**/api/studio/draft.save', (route) =>
        unauthorized
          ? route.fulfill({ status: 401, contentType: 'application/json', body: '{}' })
          : route.abort('failed'),
      );
      const { tab, asks, asked, signIns, done } = await stoppedBeforeTheServer({
        page,
        context,
        app,
        ask,
        submit: 'Discard unsaved changes and sign out',
        signedIn: true,
      });
      await asked.seen;
      await pause(PAST_THE_ASK_MS);
      await expect(tab).toHaveURL(`${app.origin}/studio`);
      expect(signIns, 'no way to sign-in').toEqual([]);
      expect(asks, 'one ask for the post').toHaveLength(1);
      // The reader asked for a discard, but the post never signed out: the text stays.
      expect(await journal(), 'nothing dropped').toContain('# not saved yet');
      // A 401 after: session ended, the journal kept, as for any tab.
      unauthorized = true;
      await openTask(tab, 'Content');
      await editAsFile(tab);
      const portfolio = tab.getByLabel(/^portfolio\.(?:yml|json)$/);
      await portfolio.fill(`${await portfolio.inputValue()}# and a 401\n`);
      await saveNow(tab);
      await expect(tab).toHaveURL(/\/studio\/sign-in\?state=session_ended/, {
        timeout: STOPPED_POST_LANDS_MS,
      });
      expect(signIns, 'one way to sign-in, as session ended').toHaveLength(1);
      expect(signIns[0]).toMatch(/^\?state=session_ended/);
      expect(await journal(), 'the journal kept').toContain('# not saved yet');
      await context.unroute('**/api/studio/draft.save');
      await done();
    },
  );
}

test(
  'a Sign out clicked before the shell hydrates whose post is only slow: the page asks at 5 s and hears the session goes on, then the post lands and the tab is on signed out, once (row 88c-RC2, guard)',
  { annotation: [STUDIO] },
  async ({ page, context, app }) => {
    test.setTimeout(OUTLASTS_THE_ASK_MS);
    await signIn(page, app, secret.password);
    await page.goto('about:blank');
    const tab = await context.newPage();
    const scripts = hold();
    await tab.route(SCRIPT_CHUNK, async (route) => {
      await scripts.held;
      await route.continue().catch(() => {});
    });
    // The post reaches the server only once the page has asked and heard the session goes on.
    const post = hold();
    const posted = signal();
    const answers: number[] = [];
    await tab.route('**/api/studio/auth.logout', async (route) => {
      posted.signal();
      await post.held;
      const headers = {
        ...(await route.request().allHeaders()),
        origin: app.origin,
        'sec-fetch-site': 'same-origin',
      };
      const response = await route.fetch({ headers, maxRedirects: 0 });
      answers.push(response.status());
      await route.fulfill({ response }).catch(() => {});
    });
    const asks: number[] = [];
    tab.on('response', (response) => {
      if (new URL(response.url()).pathname === '/api/studio/auth.session')
        asks.push(response.status());
    });
    const signIns: string[] = [];
    tab.on('request', (request) => {
      const url = new URL(request.url());
      if (request.resourceType() === 'document' && url.pathname === '/studio/sign-in')
        signIns.push(url.search);
    });
    const firstRead = tab.waitForResponse((response) => isFirstRead(response.url()));
    const asked = tab.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/studio/auth.session',
      { timeout: STOPPED_POST_LANDS_MS },
    );
    await tab.goto('/studio', { waitUntil: 'domcontentloaded' });
    const click = signOutButton(tab)
      .click()
      .catch(() => {});
    await posted.seen;
    scripts.release();
    expect((await firstRead).status(), 'a first read: still signed in').toBe(200);
    expect((await asked).status(), 'the page asked: still signed in').toBe(200);
    post.release();
    await expect(tab).toHaveURL(`${app.origin}${SIGNED_OUT}`, { timeout: STOPPED_POST_LANDS_MS });
    expect(answers, "the post's answer").toEqual([303]);
    await pause(LATE_ANSWER_MS);
    await expect(tab).toHaveURL(`${app.origin}${SIGNED_OUT}`);
    expect(signIns, 'one way to sign-in, as signed out').toEqual(['?state=signed_out']);
    expect(asks, 'one ask for the post').toEqual([200]);
    await click;
    await tab.unrouteAll({ behavior: 'ignoreErrors' });
  },
);
test(
  "a Sign out whose post the reader stops before the server takes it, and whose session ends on the server before the page asks, goes to sign-in as signed out on the ask's 401 (row 88c-RC2, guard)",
  { annotation: [STUDIO] },
  async ({ page, context, app }) => {
    test.setTimeout(OUTLASTS_THE_ASK_MS);
    const csrf = await signIn(page, app, secret.password);
    // The session ends as the page asks, with no word to the page: no Studio page hears it.
    const ended: number[] = [];
    const { tab, asks, asked, signIns, done } = await stoppedBeforeTheServer({
      page,
      context,
      app,
      ask: 'answered',
      signedIn: true,
      asking: async () => {
        const out = await context.request.post(`${app.origin}/api/studio/auth.logout`, {
          headers: {
            origin: app.origin,
            'sec-fetch-site': 'same-origin',
            'content-type': 'application/json',
            'x-csrf-token': csrf,
          },
          data: {},
        });
        ended.push(out.status());
      },
    });
    await asked.seen;
    await expect(tab).toHaveURL(`${app.origin}${SIGNED_OUT}`, { timeout: PAST_THE_ASK_MS });
    expect(ended, 'the session ended on the server').toEqual([200]);
    expect(asks, 'one ask for the post').toHaveLength(1);
    expect(signIns, 'one way to sign-in, as signed out').toEqual(['?state=signed_out']);
    await done();
  },
);
test(
  "/studio's HTML renders Sign out as a form post to auth.logout, ready before scripts run, and the live page takes it over with no hydration mismatch (row 88c-RC2, was row 88)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await signIn(page, app, secret.password);
    const html = await (await page.request.get('/studio')).text();
    const form =
      /<form[^>]*action="\/api\/studio\/auth\.logout"[^>]*>[\s\S]*?<\/form>/.exec(html)?.[0] ?? '';
    expect(form, 'the server renders Sign out as a form').not.toBe('');
    expect.soft(form, 'a post').toMatch(/^<form[^>]*\smethod="post"/);
    const tag = /<button[^>]*>Sign out<\/button>/.exec(form)?.[0] ?? '';
    expect.soft(tag, 'a submit').toMatch(/\stype="submit"/);
    expect.soft(tag, 'ready before scripts run').not.toContain('aria-disabled');
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/studio');
    await shellReady(page);
    await expect(signOutButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    // React reports a hydration mismatch as a console error (#418, #423 or #425 in production).
    expect(errors.filter((text) => /hydrat|#41[89]|#42[35]/i.test(text))).toEqual([]);
  },
);

test(
  'a sign-out that fails says so, and still says so once the workspace takes over from the header; a second Sign out then works (row 88)',
  { annotation: [STUDIO] },
  async ({ page, context, app }) => {
    await signIn(page, app, secret.password);
    const tab = await context.newPage();
    const draft = hold();
    const draftAsked = signal();
    // The first load's answer is held, so the shell isn't ready and the header stays.
    await tab.route(/\/api\/studio\/draft\.getWorking/, async (route) => {
      const response = await route.fetch();
      draftAsked.signal();
      await draft.held;
      await route.fulfill({ response }).catch(() => {});
    });
    const LOGOUT = '**/api/studio/auth.logout';
    await tab.route(LOGOUT, (route) => route.abort('failed'));
    await tab.goto('/studio');
    // The load is out, so the owner adapter is in (main signs out only through it).
    await draftAsked.seen;
    await expect(taskLink(tab, 'Appearance')).toHaveAttribute('aria-current', 'page');
    // Still loading: the shell is there, Sign out in its bar, the draft not yet read.
    await expect(tab.locator('.studio-state__waiting')).toBeVisible();
    await signOutButton(tab).click();
    await expect(couldNotSignOut(tab)).toBeVisible();
    draft.release();
    await expect(tab.locator('.studio-state__waiting')).toHaveCount(0);
    await expect
      .soft(couldNotSignOut(tab), 'the failure survives the swap to the workspace')
      .toBeVisible();
    await tab.unroute(LOGOUT);
    await signOutButton(tab).click();
    await expect(tab).toHaveURL(`${app.origin}${SIGNED_OUT}`);
  },
);

test(
  "a first load's answer that comes after the sign-out shows nothing of the draft as the tab leaves (row 88)",
  { annotation: [STUDIO] },
  async ({ page, context, app }) => {
    const NAME = 'Rowan Late Answer';
    await seedDraft(app, NAME);
    await signIn(page, app, secret.password);
    const tab = await context.newPage();
    const draft = hold();
    const draftAsked = signal();
    await tab.route(/\/api\/studio\/draft\.getWorking/, async (route) => {
      // Answered by the server while the session still counts, and given to the page later.
      const response = await route.fetch();
      draftAsked.signal();
      await draft.held;
      await route.fulfill({ response }).catch(() => {});
    });
    const way = hold();
    const navigating = signal();
    await tab.route(
      (url) => url.pathname === '/studio/sign-in',
      async (route) => {
        if (route.request().resourceType() === 'document') {
          navigating.signal();
          await way.held;
        }
        await route.continue().catch(() => {});
      },
    );
    await tab.goto('/studio');
    await draftAsked.seen;
    // What the page showed as it left, recorded by the document itself (studio-appearance.spec.ts).
    await tab.evaluate((name) => {
      addEventListener(
        'pagehide',
        () => {
          sessionStorage.setItem(
            'kgn-e2e:left',
            JSON.stringify({
              frames: document.querySelectorAll('iframe.preview-surface__frame').length,
              draftShown: document.body.innerText.includes(name),
            }),
          );
        },
        { capture: true },
      );
    }, NAME);
    const logout = tab.waitForResponse((response) =>
      response.url().endsWith('/api/studio/auth.logout'),
    );
    await signOutButton(tab).click();
    expect((await logout).status()).toBe(200);
    await navigating.seen;
    // The late answer, after the logout's, while the page is still there to take it.
    draft.release();
    await pause(LATE_ANSWER_MS);
    way.release();
    await expect(tab).toHaveURL(`${app.origin}${SIGNED_OUT}`);
    expect(
      JSON.parse((await tab.evaluate(() => sessionStorage.getItem('kgn-e2e:left'))) ?? 'null'),
    ).toEqual({ frames: 0, draftShown: false });
  },
);

test(
  'Discard clears the journal before auth.logout goes (row 88, guard)',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await seedDraft(app, 'Rowan Discard Order');
    await signIn(page, app, secret.password);
    await unsavedText(page, draft.documents.portfolio.sourceText);
    let atRequest: string | null | undefined;
    await page.route('**/api/studio/auth.logout', async (route) => {
      atRequest = await journalText(page);
      await route.continue();
    });
    await signOutButton(page).click();
    await page
      .getByRole('dialog', { name: 'Keep your unsaved changes?' })
      .getByRole('button', { name: 'Discard them and sign out' })
      .click();
    await expect(page).toHaveURL(`${app.origin}${SIGNED_OUT}`);
    expect(atRequest, 'the journal as auth.logout went').toBeNull();
  },
);

test(
  'a tab whose own sign-out is on its way to sign-in goes there once, whatever another tab says on the session channel meanwhile (row 88, F4)',
  { annotation: [STUDIO] },
  async ({ page, context, app }) => {
    await signIn(page, app, secret.password);
    await loadStudio(page, '#appearance');
    // Loaded: the state lines come once the owner adapter has read the draft.
    await shellReady(page);
    // Another tab of the site, which hears nothing on the channel and says what it's told.
    const other = await context.newPage();
    await other.goto('/studio/sign-in');
    const { held, release } = hold();
    const signIns: string[] = [];
    const navigating = signal();
    await page.route(
      (url) => url.pathname === '/studio/sign-in',
      async (route) => {
        if (route.request().resourceType() === 'document') {
          signIns.push(new URL(route.request().url()).search);
          navigating.signal();
          await held;
        }
        // A navigation a later one replaced has no request left to go on with.
        await route.continue().catch(() => {});
      },
    );
    await signOutButton(page).click();
    await navigating.seen;
    // A plain logout, as a 401 elsewhere posts, while this tab's own way to sign-in is held.
    await other.evaluate(() => new BroadcastChannel('studio-session').postMessage('logout'));
    await pause(PAST_CHOICE_WAIT_MS);
    release();
    await expect.soft(page).toHaveURL(`${app.origin}${SIGNED_OUT}`);
    expect(signIns, 'one way to sign-in, with no returnTo').toEqual(['?state=signed_out']);
  },
);

test(
  "a tab that signed out keeping its text still drops it when another tab's sign-out says discard (row 88, F4 guard)",
  { annotation: [STUDIO] },
  async ({ page, context, app }) => {
    const draft = await seedDraft(app, 'Rowan Keep Then Discard');
    await signIn(page, app, secret.password);
    await unsavedText(page, draft.documents.portfolio.sourceText);
    const other = await context.newPage();
    await other.goto('/studio/sign-in');
    const { held, release } = hold();
    const navigating = signal();
    await page.route(
      (url) => url.pathname === '/studio/sign-in',
      async (route) => {
        if (route.request().resourceType() === 'document') {
          navigating.signal();
          await held;
        }
        await route.continue().catch(() => {});
      },
    );
    await signOutButton(page).click();
    await page
      .getByRole('dialog', { name: 'Keep your unsaved changes?' })
      .getByRole('button', { name: 'Keep them and sign out' })
      .click();
    await navigating.seen;
    expect(await journalText(other), 'Keep left the text in the journal').not.toBeNull();
    // Another tab's sign-out chose discard while this one's way to sign-in is held.
    await other.evaluate(() =>
      new BroadcastChannel('studio-session').postMessage('logout:discard'),
    );
    await expect.poll(() => journalText(other), 'the discard reached this tab').toBeNull();
    release();
    await expect(page).toHaveURL(/\/studio\/sign-in\?state=signed_out/);
  },
);
