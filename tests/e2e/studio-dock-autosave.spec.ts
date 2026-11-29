import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { publish, seedDraft, signIn } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import {
  checkedInTray,
  inFrame,
  markFrame,
  openDockStudio,
  openSection,
  openTray,
  optionsInTray,
  pickInTray,
  record,
  saveState,
  status,
} from '../harness/studio-dock';
import { grantFrame, stage } from '../harness/studio-preview';

// Autosave in the dock shell (Studio v1.1, §5.1, §5.4.4): every committed change saves the
// draft by itself, coalesced, one write at a time, the save state reading Saving…, then Draft
// saved, or Not saved · Retry; the frame keeps its document and Undo its steps across this tab's
// own saves; Sign out saves first; and a second tab's stale save overwrites nothing.

const STUDIO = { type: 'route', description: '/studio' };

const secret = ownerSecret();
const SITE = `schemaVersion: 2
appearance:
  variant: editorial-evidence
  designLanguage: platform-neutral
  colorScheme: warm-parchment
  typography: humanist-ui
  displayMode: system
visitorControls:
  variant: locked
  designLanguage: locked
  colorScheme: selectable
  typography: locked
  displayMode: selectable
motionPolicy: respect-os
features:
  feed: false
`;
test.use({ appOptions: { ...ownerApp(secret.hash), siteText: SITE } });
test.describe.configure({ mode: 'serial' });

interface Working {
  readonly version: number;
  readonly documents: { readonly site: { readonly sourceText: string } };
}

/** The working draft, read from the open page as Studio reads it. */
const working = (page: Page) =>
  page.evaluate(async () => {
    const response = await fetch('/api/studio/draft.getWorking');
    return ((await response.json()) as { data: { draft: Working | null } }).data.draft;
  });

/** The site document's appearance value on `axis`, in the working draft. */
async function savedValue(page: Page, axis: string): Promise<string | null> {
  const draft = await working(page);
  return (
    new RegExp(`\\n  ${axis}: ([^\\n]+)\\n`).exec(draft?.documents.site.sourceText ?? '')?.[1] ??
    null
  );
}

/** Opens the dock shell on a draft of SITE, its frame ready. */
async function open(page: Page, app: Parameters<typeof seedDraft>[0], name: string) {
  const draft = await seedDraft(app, name, SITE);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDockStudio(page, app, secret.password);
  await grantFrame(page);
  await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
  return draft;
}

/** Another scheme than the one checked, from the Colors tray. */
async function otherScheme(page: Page) {
  const colors = await openTray(page, 'Colors');
  const chosen = await checkedInTray(colors);
  const other = (await optionsInTray(colors)).find((value) => value !== chosen)!;
  return { colors, chosen: chosen!, other };
}

test(
  'a pick saves the draft by itself: the save state reads Saving…, then Draft saved, version N, and the status region says it once',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Autosave');
    const { colors, other } = await otherScheme(page);
    await pickInTray(colors, other);
    await expect(saveState(page)).toContainText('Saving…');
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    await expect(status(page)).toHaveText(`Draft saved, version ${draft.version + 1}.`);
    expect(await savedValue(page, 'colorScheme')).toBe(other);
    await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0);
  },
);

test(
  'a pick autosaves with one write, mints no grant and keeps the frame document; only a new Layout loads the frame, once',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Same');
    const { writes, mints } = record(page);
    const same = await markFrame(page);
    const { colors, other } = await otherScheme(page);
    await pickInTray(colors, other);
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    await expect.poll(() => inFrame(page, 'data-color-scheme')).toBe(other);
    await page.waitForTimeout(2500);
    expect(writes).toEqual(['draft.applyEdits']);
    expect(mints).toEqual([]);
    expect(await same()).toBe(true);
    // A new Layout needs a load: one grant, then the save keeps that frame.
    const layout = await openTray(page, 'Layout');
    const variant = (await optionsInTray(layout)).find((value) => value !== 'editorial-evidence')!;
    await pickInTray(layout, variant);
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 2}`);
    await expect.poll(() => inFrame(page, 'data-variant')).toBe(variant);
    await page.waitForTimeout(2500);
    expect(mints).toHaveLength(1);
  },
);

test(
  'Undo steps back across autosaves, each step saved',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Undo');
    const { colors, chosen } = await otherScheme(page);
    const [first, second] = (await optionsInTray(colors)).filter((value) => value !== chosen);
    await pickInTray(colors, first!);
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    await pickInTray(colors, second!);
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 2}`);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 3}`);
    expect(await savedValue(page, 'colorScheme')).toBe(first);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 4}`);
    expect(await savedValue(page, 'colorScheme')).toBe(chosen);
  },
);

test(
  'the first change starts the draft by itself: no Start a draft on Look, and the new draft holds the pick',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    // Published, the draft is gone: Studio opens over the live revision.
    await publish(app, await seedDraft(app, 'Rowan First', SITE));
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password);
    expect(await working(page)).toBeNull();
    await expect(page.getByRole('button', { name: 'Start a draft' })).toHaveCount(0);
    await grantFrame(page);
    const { colors, other } = await otherScheme(page);
    await pickInTray(colors, other);
    await expect(saveState(page)).toContainText(/Draft saved, version \d+/);
    expect(await savedValue(page, 'colorScheme')).toBe(other);
  },
);

test(
  'five picks in quick succession write one version',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Five');
    const { writes } = record(page);
    await openTray(page, 'Fonts');
    for (let at = 0; at < 5; at++) await page.keyboard.press('ArrowRight');
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    await page.waitForTimeout(1500);
    expect(writes).toEqual(['draft.applyEdits']);
    expect((await working(page))?.version).toBe(draft.version + 1);
  },
);

test(
  'a pick during an in-flight save is saved next, under the new version',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Flight');
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let first = true;
    await page.route(/\/api\/studio\/draft\.applyEdits/, async (route) => {
      if (first) {
        first = false;
        await held;
      }
      await route.continue();
    });
    const { colors, chosen } = await otherScheme(page);
    const [a, b] = (await optionsInTray(colors)).filter((value) => value !== chosen);
    await pickInTray(colors, a!);
    await expect(saveState(page)).toContainText('Saving…');
    await page.waitForTimeout(600);
    await pickInTray(colors, b!);
    release();
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 2}`);
    expect(await savedValue(page, 'colorScheme')).toBe(b);
    expect((await working(page))?.version).toBe(draft.version + 2);
  },
);

test(
  'a failed save reads Not saved · Retry, is announced assertively, and Retry saves',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Retry');
    let fail = true;
    await page.route(/\/api\/studio\/draft\.applyEdits/, async (route) => {
      if (!fail) return route.continue();
      fail = false;
      return route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'internal', message: 'The store had a problem.', requestId: 'req_e2e' },
        }),
      });
    });
    const { colors, other } = await otherScheme(page);
    await pickInTray(colors, other);
    await expect(saveState(page)).toContainText('Not saved');
    await expect(page.locator('.studio-status-region').getByRole('alert')).toContainText(
      /^Not saved: /,
    );
    await saveState(page).getByRole('button', { name: 'Retry' }).click();
    await expect(saveState(page)).toContainText(/Draft saved, version \d+/);
    expect(await savedValue(page, 'colorScheme')).toBe(other);
    expect((await working(page))?.version).toBeGreaterThan(draft.version);
  },
);

test(
  "Content's text saves after a pause and on blur, and the editor has no Save draft button",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Text');
    await openSection(page, 'Content');
    await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0);
    const tagline = page.getByLabel('Tagline', { exact: true });
    await tagline.fill('Draws calmer maps.');
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`, {
      timeout: 8000,
    });
    await tagline.fill('Draws the calmest maps.');
    await page.getByLabel('Pronouns', { exact: true }).focus();
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 2}`);
  },
);

test(
  'sign out flushes a pending autosave first',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Leave');
    const { colors, other } = await otherScheme(page);
    await pickInTray(colors, other);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL(/\/studio\/sign-in\?state=signed_out/);
    await signIn(page, app, secret.password);
    expect(await savedValue(page, 'colorScheme')).toBe(other);
  },
);

/** A context signed in as the owner, and its page on the dock shell's Content. */
async function tab(
  browser: Browser,
  origin: string,
  state: Awaited<ReturnType<BrowserContext['storageState']>>,
) {
  const context = await browser.newContext({ baseURL: origin, storageState: state });
  const page = await context.newPage();
  await page.goto('/studio?shell=dock#content');
  await expect(page.getByLabel('Tagline', { exact: true })).toBeVisible();
  return { context, page };
}

test(
  "a second tab's stale autosave meets the newer version, overwrites nothing, and keeps both",
  { annotation: [STUDIO] },
  async ({ browser, page, app }) => {
    const draft = await open(page, app, 'Rowan Tabs');
    const signedIn = await page.context().storageState();
    const a = await tab(browser, app.origin, signedIn);
    const b = await tab(browser, app.origin, signedIn);
    try {
      await a.page.getByLabel('Tagline', { exact: true }).fill('Tab A was here.');
      await a.page.getByLabel('Pronouns', { exact: true }).focus();
      await expect(saveState(a.page)).toContainText(`Draft saved, version ${draft.version + 1}`);
      await b.page.getByLabel('Tagline', { exact: true }).fill('Tab B was here.');
      await b.page.getByLabel('Pronouns', { exact: true }).focus();
      const panel = b.page.getByRole('region', {
        name: `Version ${draft.version + 1} was saved first`,
      });
      await expect(panel).toBeVisible();
      await expect(b.page.locator('.studio-status-region').getByRole('alert')).toContainText(
        `Not saved: version ${draft.version + 1} was saved first.`,
      );
      // Nothing was overwritten: the store holds tab A's, and tab B still its own.
      const saved = await working(a.page);
      expect(saved?.version).toBe(draft.version + 1);
      await expect(b.page.getByLabel('Tagline', { exact: true })).toHaveValue('Tab B was here.');
    } finally {
      await a.context.close();
      await b.context.close();
    }
  },
);
