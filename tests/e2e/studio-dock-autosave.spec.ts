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
  openEntry,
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
  readonly documents: {
    readonly site: { readonly sourceText: string };
    readonly portfolio: { readonly sourceText: string };
  };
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
    await openEntry(page, 'You');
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
  'text typed in Content and a Look pick right after both reach the draft, neither lost, each write under the version it read (OWN-5)',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Together');
    const { writes } = record(page);
    await openSection(page, 'Content');
    await openEntry(page, 'You');
    await page.getByLabel('Tagline', { exact: true }).fill('Draws maps together.');
    // To Look at once: leaving the field saves the text (its blur), then the pick saves.
    await openSection(page, 'Look');
    const { colors, other } = await otherScheme(page);
    await pickInTray(colors, other);
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 2}`);
    await page.waitForTimeout(1500);
    expect(writes).toHaveLength(2);
    expect(await savedValue(page, 'colorScheme')).toBe(other);
    const saved = await working(page);
    expect(saved?.version).toBe(draft.version + 2);
    expect(JSON.stringify(saved)).toContain('Draws maps together.');
    await expect(page.getByRole('region', { name: /was saved first$/ })).toHaveCount(0);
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
  await page.goto('/studio#content/you');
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

test(
  'a first pick while another tab started the draft first saves nothing over it, says so, and shows that draft',
  { annotation: [STUDIO] },
  async ({ browser, page, app }) => {
    // No working draft: Studio opens over the live revision in both tabs.
    await publish(app, await seedDraft(app, 'Rowan Race', SITE));
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password);
    await grantFrame(page);
    const other = await browser.newContext({
      baseURL: app.origin,
      storageState: await page.context().storageState(),
    });
    try {
      const b = await other.newPage();
      await b.setViewportSize({ width: 1440, height: 900 });
      await b.goto('/studio');
      await grantFrame(b);
      // Tab B starts the draft with a pick of its own.
      const theirs = await otherScheme(b);
      await pickInTray(theirs.colors, theirs.other);
      await expect(saveState(b)).toContainText(/Draft saved, version \d+/);
      // Tab A, which hasn't heard, picks: the store already has a draft.
      const mine = await otherScheme(page);
      const pick = (await optionsInTray(mine.colors)).find(
        (value) => value !== mine.chosen && value !== theirs.other,
      )!;
      await pickInTray(mine.colors, pick);
      await expect(page.locator('.studio-status-region').getByRole('alert')).toContainText(
        'Not saved: a draft was started in another tab first.',
      );
      // Nothing is left unsaved here, so the save state names the draft that shows, not a Retry
      // that has nothing to retry; the alert says what became of the pick.
      await expect(saveState(page)).toContainText(/Draft saved, version \d+/);
      await expect(saveState(page).getByRole('button', { name: 'Retry' })).toHaveCount(0);
      // Nothing written over tab B's draft, and tab A now shows it, its Colors tab B's pick.
      expect(await savedValue(page, 'colorScheme')).toBe(theirs.other);
      await expect.poll(() => checkedInTray(mine.colors)).toBe(theirs.other);
    } finally {
      await other.close();
    }
  },
);

/** The top bar's Publish, whatever count it carries. */
const publishButton = (page: Page) => page.locator('[data-slot="publish"] button');

/** Every applyEdits answers 500 from here on, as a store that's down. */
const failLookSaves = (page: Page) =>
  page.route(/\/api\/studio\/draft\.applyEdits/, (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({
        error: { code: 'internal', message: 'The store had a problem.', requestId: 'req_e2e' },
      }),
    }),
  );

/** Reads the frames' phases for `ms`: true once every one is ready, false if one fails first. */
async function framesLoad(page: Page, scope: string, ms: number): Promise<string> {
  const frames = page.locator(`${scope} .preview-surface__stage`);
  const until = Date.now() + ms;
  let seen: (string | null)[] = [];
  while (Date.now() < until) {
    seen = await frames.evaluateAll((all) => all.map((each) => each.getAttribute('data-phase')));
    if (seen.includes('failed')) return `failed: ${seen.join(', ')}`;
    if (seen.length > 0 && seen.every((phase) => phase === 'ready')) return 'ready';
    await page.waitForTimeout(100);
  }
  return `not ready: ${seen.join(', ')}`;
}

test(
  'Publish holds while a pick is still saving, saying so, then offers the version the preview shows',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Publish Pending');
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/api\/studio\/draft\.applyEdits/, async (route) => {
      await held;
      await route.continue();
    });
    const { colors, other } = await otherScheme(page);
    await pickInTray(colors, other);
    await publishButton(page).click();
    const asked = page.locator('dialog.studio-publish');
    await expect(asked).toBeVisible();
    await expect(asked).toContainText(
      'Not ready to publish: your last Look change is still saving.',
    );
    const go = asked.locator('.studio-publish__actions button').nth(1);
    await expect(go).toHaveAttribute('aria-disabled', 'true');
    release();
    await expect(
      page.getByRole('dialog', { name: `Publish draft ${draft.version + 1}?` }),
    ).toBeVisible();
    await expect(go).not.toHaveAttribute('aria-disabled', 'true');
    expect(await savedValue(page, 'colorScheme')).toBe(other);
  },
);

test(
  "a Look change that didn't save holds Publish, in its dialog and in History, with the reason, and Sign out asks before losing it",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Held');
    await failLookSaves(page);
    const { colors, other } = await otherScheme(page);
    await pickInTray(colors, other);
    await expect(saveState(page)).toContainText('Not saved');
    await publishButton(page).click();
    const asked = page.locator('dialog.studio-publish');
    await expect(asked).toBeVisible();
    await expect(asked).toContainText("Not ready to publish: your last Look change isn't saved.");
    await expect(asked.locator('.studio-publish__actions button').nth(1)).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await page.keyboard.press('Escape');
    await expect(asked).toBeHidden();
    await openSection(page, 'History');
    const history = page.locator('.studio-history__publish');
    await expect(history).toContainText("Not ready to publish: your last Look change isn't saved.");
    await expect(history.getByRole('button')).toHaveAttribute('aria-disabled', 'true');
    await openSection(page, 'Look');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    const leave = page.getByRole('dialog', { name: 'Sign out without your Look change?' });
    await expect(leave).toBeVisible();
    await leave.getByRole('button', { name: 'Cancel' }).click();
    await expect(leave).toBeHidden();
    await expect(page).toHaveURL(/\/studio(?:#.*)?$/);
  },
);

test(
  'a pick, then Compare at once: every compared frame loads, none fails on the version it was kept at',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Compare Soon');
    const { colors, other } = await otherScheme(page);
    await pickInTray(colors, other);
    await expect(saveState(page)).toContainText(/Draft saved, version \d+/);
    const layout = await openTray(page, 'Layout');
    await layout.getByRole('button', { name: 'Compare', exact: true }).click();
    await expect(page.locator('.studio-compare__room')).toBeVisible();
    expect(await framesLoad(page, '.studio-compare__room', 8_000)).toBe('ready');
  },
);

test(
  'back on Look from History right after a pick, the frame loads at once',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Back Soon');
    const { colors, other } = await otherScheme(page);
    await pickInTray(colors, other);
    await expect(saveState(page)).toContainText(/Draft saved, version \d+/);
    await openSection(page, 'History');
    await openSection(page, 'Look');
    expect(await framesLoad(page, '.studio-dock-shell__stage', 6_000)).toBe('ready');
    await expect.poll(() => inFrame(page, 'data-color-scheme')).toBe(other);
  },
);

test(
  "a pick's frame never reloads by itself afterwards",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    test.setTimeout(60_000);
    await open(page, app, 'Rowan Still');
    const { colors, other } = await otherScheme(page);
    await pickInTray(colors, other);
    await expect(saveState(page)).toContainText(/Draft saved, version \d+/);
    const same = await markFrame(page);
    await page.waitForTimeout(14_000);
    expect(await same()).toBe(true);
    await expect.poll(() => inFrame(page, 'data-color-scheme')).toBe(other);
  },
);

test(
  'Keep my changes saves over the newer version, and the save state says Draft saved, the alert cleared',
  { annotation: [STUDIO] },
  async ({ browser, page, app }) => {
    const draft = await open(page, app, 'Rowan Keep Mine');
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
      await expect(panel).toBeFocused();
      await expect(saveState(b.page)).toContainText('Not saved');
      // The newer version is there to read in tab B.
      await panel.getByText(`Show version ${draft.version + 1}`).click();
      await expect(panel.getByLabel(/^portfolio\.(?:yml|json), version \d+$/)).toHaveValue(
        /Tab A was here\./,
      );
      // And tab B's text survives a reload, as the same conflict.
      await b.page.reload();
      await expect(b.page.getByLabel('Tagline', { exact: true })).toHaveValue('Tab B was here.');
      await expect(panel).toBeVisible();
      await panel.getByRole('button', { name: 'Keep my changes' }).click();
      await expect(panel).toBeHidden();
      await expect(saveState(b.page)).toContainText(`Draft saved, version ${draft.version + 2}`);
      await expect(saveState(b.page).getByRole('button', { name: 'Retry' })).toHaveCount(0);
      await expect(b.page.locator('.studio-status-region').getByRole('alert')).toHaveText('');
      const saved = await working(a.page);
      expect(saved?.version).toBe(draft.version + 2);
      expect(saved?.documents.portfolio.sourceText).toContain('Tab B was here.');
      // The other way: Use version N lets this tab's text go.
      await a.page.reload();
      await expect(a.page.getByLabel('Tagline', { exact: true })).toHaveValue('Tab B was here.');
      await a.page.getByLabel('Tagline', { exact: true }).fill('Tab A again.');
      await a.page.getByLabel('Pronouns', { exact: true }).focus();
      await expect(saveState(a.page)).toContainText(`Draft saved, version ${draft.version + 3}`);
      await b.page.getByLabel('Tagline', { exact: true }).fill('Tab B again.');
      await b.page.getByLabel('Pronouns', { exact: true }).focus();
      const again = b.page.getByRole('region', {
        name: `Version ${draft.version + 3} was saved first`,
      });
      await again.getByRole('button', { name: `Use version ${draft.version + 3}` }).click();
      await expect(again).toBeHidden();
      await expect(b.page.getByLabel('Tagline', { exact: true })).toHaveValue('Tab A again.');
      await expect(saveState(b.page)).toContainText(`Draft saved, version ${draft.version + 3}`);
    } finally {
      await a.context.close();
      await b.context.close();
    }
  },
);

test(
  'text this browser kept from before saves by itself once the draft loads',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Journal');
    await page.route('**/api/studio/draft.save', (route) => route.abort('failed'));
    await openSection(page, 'Content');
    await openEntry(page, 'You');
    await page.getByLabel('Tagline', { exact: true }).fill('Kept by this browser.');
    await expect(saveState(page)).toContainText('Not saved');
    await page.unroute('**/api/studio/draft.save');
    await page.reload();
    await expect(page.getByLabel('Tagline', { exact: true })).toHaveValue('Kept by this browser.');
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    const saved = await working(page);
    expect(saved?.version).toBe(draft.version + 1);
  },
);

test(
  'Undo is held on History, by its button and by Ctrl/Cmd+Z, so the hidden Look never changes and nothing saves',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Undo Away');
    const { colors, other } = await otherScheme(page);
    await pickInTray(colors, other);
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    await openSection(page, 'History');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.locator('#studio-main').focus();
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForTimeout(800);
    expect(await savedValue(page, 'colorScheme')).toBe(other);
    expect((await working(page))?.version).toBe(draft.version + 1);
    // Back on Look, Undo is there again.
    await openSection(page, 'Look');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
  },
);

test(
  'a pick made just before the page goes saves as it goes, not a pause later',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Leaving');
    const { colors, other } = await otherScheme(page);
    await pickInTray(colors, other);
    // As the page goes, well inside the 400 ms a pick waits: the save goes at once.
    const sent = page.waitForRequest(/\/api\/studio\/draft\.applyEdits/, { timeout: 200 });
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await (await sent).response();
    await expect.poll(() => savedValue(page, 'colorScheme')).toBe(other);
  },
);

test(
  'a text save sends the text in its JSON body with the version it read, never in the URL',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Request');
    await openSection(page, 'Content');
    await openEntry(page, 'You');
    const save = page.waitForRequest((request) => request.url().endsWith('/api/studio/draft.save'));
    await page.getByLabel('Tagline', { exact: true }).fill('Sent in the body.');
    await page.getByLabel('Pronouns', { exact: true }).focus();
    const sent = await save;
    expect(new URL(sent.url()).search).toBe('');
    expect(sent.url()).not.toContain('Sent');
    expect(sent.headers()['content-type']).toBe('application/json');
    const body = sent.postDataJSON() as {
      expectedVersion: number;
      documents: { portfolio: { sourceText: string } };
    };
    expect(body.expectedVersion).toBe(draft.version);
    expect(body.documents.portfolio.sourceText).toContain('Sent in the body.');
    // And it saves: the test ends once the store has it, not with the write on its way.
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
  },
);

test(
  'text a save left unsaved and a pick after it go in one write, under one version check (OWN-5, the fold)',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Fold');
    // The text's own saves fail, so the text is still unsaved when the pick comes.
    let hold = true;
    await page.route('**/api/studio/draft.save', (route) =>
      hold ? route.abort('failed') : route.continue(),
    );
    await openSection(page, 'Content');
    await openEntry(page, 'You');
    await page.getByLabel('Tagline', { exact: true }).fill('Folded with the look.');
    await page.getByLabel('Pronouns', { exact: true }).focus();
    await expect(saveState(page)).toContainText('Not saved');
    await openSection(page, 'Look');
    await expect(saveState(page)).toContainText('Not saved');
    hold = false;
    const { writes } = record(page);
    const save = page.waitForRequest((request) => request.url().endsWith('/api/studio/draft.save'));
    const { colors, other } = await otherScheme(page);
    await pickInTray(colors, other);
    const body = (await save).postDataJSON() as {
      expectedVersion: number;
      documents: { portfolio: { sourceText: string }; site: { sourceText: string } };
    };
    expect(body.expectedVersion).toBe(draft.version);
    expect(body.documents.portfolio.sourceText).toContain('Folded with the look.');
    expect(body.documents.site.sourceText).toContain(`colorScheme: ${other}`);
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    expect(writes).toEqual(['draft.save']);
    expect(await savedValue(page, 'colorScheme')).toBe(other);
  },
);
