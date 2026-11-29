import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { ownerApp } from '../harness/profile-matrix';
import { saveNow, saveState, shellReady } from '../harness/studio-dock';

// The Owner Studio shell over #3's working draft (#8, Slice 1), against the
// built server with the password provider: the seven tasks and the textual
// state model, source mode saving a draft version, a stale save from a
// second tab meeting the newer version with both kept until the owner
// chooses, the local journal across a reload and at sign-out, and a 401
// keeping unsaved text and going to sign-in. One sign-in, kept as storage
// state, serves every context, so the spec stays under sign-in's rate limit.
const STUDIO = { type: 'route', description: '/studio' };
const JOURNAL_KEY = 'portfolio-studio:journal:v1';

const secret = ownerSecret();
test.use({ appOptions: ownerApp(secret.hash) });
// Written while Studio opened on Content: each tab starts where the owner last left it, in
// Content, and a task link still moves it on (OWN-3 lands a fresh tab on Appearance).
test.use({ studioLastTask: 'content' });
test.describe.configure({ mode: 'serial' });

let signedIn: Awaited<ReturnType<BrowserContext['storageState']>> | undefined;

/** A context signed in as the owner, from the one sign-in this spec makes. */
async function owner(browser: Browser, origin: string): Promise<BrowserContext> {
  if (!signedIn) {
    const context = await browser.newContext({ baseURL: origin });
    const page = await context.newPage();
    await page.goto('/studio/sign-in');
    await page.getByLabel('Password').fill(secret.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(`${origin}/studio`);
    signedIn = await context.storageState();
    await context.close();
  }
  return browser.newContext({ baseURL: origin, storageState: signedIn });
}

/** The working draft's version, read as Studio reads it, or null with none. */
const workingVersion = (page: Page) =>
  page.evaluate(async () => {
    const response = await fetch('/api/studio/draft.getWorking');
    return (
      ((await response.json()) as { data: { draft: { version: number } | null } }).data.draft
        ?.version ?? null
    );
  });

/**
 * Opens Content, starting the working draft when there is none. This spec is the journal's:
 * Studio v1.1 autosaves text, so the page's own draft.save is held off, and what's typed stays
 * unsaved, in this browser's journal, as it did until Save draft.
 */
async function content(page: Page): Promise<number> {
  await page.route('**/api/studio/draft.save', (route) => route.abort('failed'));
  await page.goto('/studio#content');
  await shellReady(page);
  if ((await workingVersion(page)) === null) {
    await page.getByRole('button', { name: 'Start a draft' }).click();
  }
  await expect.poll(() => workingVersion(page)).not.toBeNull();
  // This spec edits the text: source mode, which the tab keeps across a reload.
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  return (await workingVersion(page))!;
}

const portfolio = (page: Page) => page.getByLabel(/^portfolio\.(?:yml|json)$/);

/** The portfolio's text with a comment of its own at the end, a change that keeps it valid YAML. */
async function edit(page: Page, marker: string): Promise<string> {
  const field = portfolio(page);
  const text = `${(await field.inputValue()).replace(/\n# studio-drafts .*\n?$/, '\n')}# studio-drafts ${marker}\n`;
  await field.fill(text);
  return text;
}

test(
  'unsaved text survives a reload from the journal, and sign-out asks whether to keep or discard it',
  { annotation: [STUDIO] },
  async ({ browser, app }) => {
    const context = await owner(browser, app.origin);
    try {
      const page = await context.newPage();
      await content(page);
      const text = await edit(page, 'kept');
      await expect
        .poll(() => page.evaluate((key) => localStorage.getItem(key), JOURNAL_KEY))
        .toContain('studio-drafts kept');
      await page.reload();
      await expect(portfolio(page)).toHaveValue(text);
      // Sign-out asks first, and Cancel signs nothing out.
      await page.getByRole('button', { name: 'Sign out' }).click();
      const dialog = page.getByRole('dialog', { name: 'Keep your unsaved changes?' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toBeHidden();
      await page.getByRole('button', { name: 'Sign out' }).click();
      await dialog.getByRole('button', { name: 'Discard them and sign out' }).click();
      await expect(page).toHaveURL(`${app.origin}/studio/sign-in?state=signed_out`);
      expect(await page.evaluate((key) => localStorage.getItem(key), JOURNAL_KEY)).toBeNull();
      // The sign-in page shows nothing of the journal, and the session is over.
      await expect(page.locator('body')).not.toContainText('studio-drafts');
    } finally {
      await context.close();
      // That sign-out ended the spec's session: the next test signs in again.
      signedIn = undefined;
    }
  },
);

test(
  'a 401 keeps the unsaved text in the journal, drops the draft from the page, and goes to sign-in with returnTo',
  { annotation: [STUDIO] },
  async ({ browser, app }) => {
    const context = await owner(browser, app.origin);
    try {
      const page = await context.newPage();
      await content(page);
      await edit(page, 'before the 401');
      await page.route('**/api/studio/draft.save', (route) =>
        route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({
            error: { code: 'session_required', message: 'Sign in.', requestId: 'stub' },
          }),
        }),
      );
      await saveNow(page);
      await expect(page).toHaveURL(
        `${app.origin}/studio/sign-in?state=session_ended&returnTo=%2Fstudio%23content`,
      );
      await expect(page).toHaveTitle(/Portfolio Studio/);
      expect(await page.evaluate((key) => localStorage.getItem(key), JOURNAL_KEY)).toContain(
        'studio-drafts before the 401',
      );
      await expect(page.locator('body')).not.toContainText('studio-drafts');
      // Signed in again, the text comes back from the journal.
      await page.unrouteAll();
      await page.getByLabel('Password').fill(secret.password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(`${app.origin}/studio#content`);
      await expect(portfolio(page)).toHaveValue(/# studio-drafts before the 401\n$/);
    } finally {
      await context.close();
      // Signing in again there replaced the spec's session: the next test signs in afresh.
      signedIn = undefined;
    }
  },
);

/** Every entry the journal holds, as a page in the context reads it. */
async function journal(
  page: Page,
): Promise<{ tabId: string; savedAt: number; documents: { portfolio: { sourceText: string } } }[]> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]'), JOURNAL_KEY);
}

test(
  "two pages in one browser: a page with no edits leaves the other's entry alone, and a later page takes it once its page is gone",
  { annotation: [STUDIO] },
  async ({ browser, app }) => {
    const context = await owner(browser, app.origin);
    try {
      const a = await context.newPage();
      await content(a);
      const text = await edit(a, 'page a only');
      await expect.poll(async () => (await journal(a)).length).toBe(1);
      const [mine] = await journal(a);

      // B opens while A is open: A's text stays A's, and B has none of its own.
      const b = await context.newPage();
      await content(b);
      await expect(saveState(b)).toContainText('Draft saved');
      await expect(portfolio(b)).not.toHaveValue(text);
      await b.reload();
      await expect(saveState(b)).toContainText('Draft saved');
      await b.close({ runBeforeUnload: true });
      await expect
        .poll(async () => (await journal(a)).map((entry) => entry.tabId))
        .toEqual([mine!.tabId]);
      expect((await journal(a))[0]!.documents.portfolio.sourceText).toBe(text);

      // Once A is gone, a page that opens takes its text, as from a closed tab.
      await a.close({ runBeforeUnload: true });
      const c = await context.newPage();
      await content(c);
      await expect(portfolio(c)).toHaveValue(text);
      await expect
        .poll(async () => (await journal(c)).map((entry) => entry.tabId))
        .not.toContain(mine!.tabId);
      // Saved, it leaves the journal empty.
      await c.unroute('**/api/studio/draft.save');
      await saveNow(c);
      await expect(saveState(c)).toContainText('Draft saved');
      await expect.poll(async () => (await journal(c)).length).toBe(0);
    } finally {
      await context.close();
    }
  },
);

test(
  'an entry is dated by its last edit, so opening Studio never extends it, and the sign-in page removes one past 7 days',
  { annotation: [STUDIO] },
  async ({ browser, app }) => {
    const context = await owner(browser, app.origin);
    try {
      const page = await context.newPage();
      await content(page);
      const working = await page.request.get('/api/studio/draft.getWorking');
      const { draft } = (await working.json()).data as {
        draft: {
          draftId: string;
          version: number;
          documents: Record<string, { format: string; sourceText: string }>;
        };
      };
      const hour = 60 * 60 * 1000;
      const seed = (savedAt: number) => [
        {
          tabId: 'seededtab1',
          draftId: draft.draftId,
          baseVersion: draft.version,
          documents: {
            portfolio: {
              format: draft.documents.portfolio!.format,
              sourceText: `${draft.documents.portfolio!.sourceText}# studio-drafts seeded\n`,
            },
            site: draft.documents.site,
            ...(draft.documents.media ? { media: draft.documents.media } : {}),
          },
          savedAt,
        },
      ];
      const savedAt = Date.now() - 165 * hour;
      await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
        JOURNAL_KEY,
        JSON.stringify(seed(savedAt)),
      ] as const);
      // A page that opens restores it, and keeps its date.
      const later = await context.newPage();
      await content(later);
      await expect(portfolio(later)).toHaveValue(/# studio-drafts seeded\n$/);
      await expect.poll(async () => (await journal(later)).length).toBe(1);
      // Past the shell's pause, its own write keeps the date, and so does a reload's.
      await later.waitForTimeout(1_000);
      expect((await journal(later))[0]!.savedAt).toBe(savedAt);
      await later.reload();
      await expect(portfolio(later)).toHaveValue(/# studio-drafts seeded\n$/);
      await later.waitForTimeout(1_000);
      expect((await journal(later))[0]!.savedAt).toBe(savedAt);
      await later.close();
      await page.close();

      // Past 7 days, the sign-in page drops it before anyone signs in. The
      // entry goes in from a page that isn't Studio, so no shell prunes it first.
      const outside = await context.newPage();
      await outside.goto('/api/health');
      await outside.evaluate(([key, value]) => localStorage.setItem(key, value), [
        JOURNAL_KEY,
        JSON.stringify(seed(Date.now() - 7 * 24 * hour - 60_000)),
      ] as const);
      await outside.goto('/studio/sign-in');
      await expect
        .poll(() => outside.evaluate((key) => localStorage.getItem(key), JOURNAL_KEY))
        .toBeNull();
    } finally {
      await context.close();
    }
  },
);

test(
  'two pages in one browser: discarding at sign-out empties the journal, though the other page had unsaved text too',
  { annotation: [STUDIO] },
  async ({ browser, app }) => {
    const context = await owner(browser, app.origin);
    try {
      const a = await context.newPage();
      const b = await context.newPage();
      await content(a);
      await content(b);
      await edit(a, 'discard a');
      await edit(b, 'discard b');
      await expect.poll(async () => (await journal(a)).length).toBe(2);
      await a.getByRole('button', { name: 'Sign out' }).click();
      await a
        .getByRole('dialog', { name: 'Keep your unsaved changes?' })
        .getByRole('button', { name: 'Discard them and sign out' })
        .click();
      await expect(a).toHaveURL(`${app.origin}/studio/sign-in?state=signed_out`);
      await expect(b).toHaveURL(`${app.origin}/studio/sign-in?state=signed_out`);
      // B wrote nothing back as it left.
      await a.waitForTimeout(500);
      expect(await a.evaluate((key) => localStorage.getItem(key), JOURNAL_KEY)).toBeNull();
      await expect(b.locator('body')).not.toContainText('studio-drafts');
    } finally {
      await context.close();
      signedIn = undefined;
    }
  },
);
