import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import { inPlaceEditor, openDockStudio, openSection, pickInFrame } from '../harness/studio-dock';
import { grantFrame, markDocument, reloaded, stage } from '../harness/studio-preview';

// Click to edit over a page that copies its own marked words at runtime (Studio v1.1, §5.4.2):
// Pull Request's split view copies each diff's cells into a split table, and every marked word
// it copies says it's a copy (data-studio-copy). A copy is no stop for the arrows and no piece
// Studio's lookups land on, but a committed text shows in it at once, as in the line it copies.
// The site is on Pull Request; studio-dock-click-edit.spec.ts is Editorial Evidence's.

const STUDIO = { type: 'route', description: '/studio' };
const secret = ownerSecret();
const SITE = `schemaVersion: 2
appearance:
  variant: pull-request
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
test.describe.configure({ mode: 'default' });

/**
 * One work as a changed file, a before and an after, so the split view pairs its lines; two
 * sections list it, so it's a file in each, and its fields have a later copy of the page's own.
 */
const portfolio = (name: string) => `schemaVersion: 3
locale: en
direction: ltr
identity:
  name: ${name}
  tagline: Draws calm maps.
works:
  - id: atlas
    title: Atlas
    slug: atlas
    medium: software
    summary: Charts the coast, one inlet at a time.
    highlights: [Shipped it]
    links:
      - url: https://atlas.example.test/
        label: Atlas live
    caseStudy:
      challenge: Charts took a week to draw by hand.
      outcomes: Charts took an hour to draw by machine.
sections:
  - kind: hero
    id: top
    tagline: I build calm software.
  - kind: works
    id: selected
    title: Selected work
    items: [atlas]
  - kind: works
    id: again
    title: Again
    items: [atlas]
`;

/** Opens Studio in Look on the seeded draft, the frame ready. */
async function open(page: Page, app: Parameters<typeof seedDraft>[0], name: string) {
  await seedDraft(app, name, SITE, portfolio(name));
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDockStudio(page, app, secret.password, '#look');
  await grantFrame(page);
  await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
}

/**
 * The split view, in Look, where a click is the page's: the files panel, then Split. Edit mode
 * then starts in Content with the copies already there, so its stops are read with them.
 */
async function split(page: Page) {
  const frame = await grantFrame(page);
  await frame.locator('a[data-pr-tab="files"]').click();
  await frame.locator('[data-pr-view-as="split"]').click();
  await expect(frame.locator('table[data-pr-split-of]').first()).toBeVisible();
  return frame;
}

/** Holds every new grant mint, so the frame keeps its document until the test lets it go. */
async function holdReloads(page: Page) {
  const held: Array<() => Promise<void>> = [];
  let released = false;
  await page.route('**/api/studio/preview.grant.mint', async (route) => {
    if (released) await route.continue();
    else held.push(() => route.continue());
  });
  return async () => {
    released = true;
    for (const go of held.splice(0)) await go();
  };
}

/** Whether the frame's focus is on a copy the split view made, or inside its table. */
const focusOnCopy = (frame: Awaited<ReturnType<typeof grantFrame>>) =>
  frame.evaluate(() => {
    const at = document.activeElement;
    return Boolean(at?.closest('table[data-pr-split-of]') || at?.hasAttribute('data-studio-copy'));
  });

test(
  "the split view's copies of marked words say they're copies, and the arrows never stop on one",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Split Stops');
    const frame = await split(page);
    const copies = frame.locator('table[data-pr-split-of] [data-studio-field]');
    expect(await copies.count()).toBeGreaterThan(0);
    expect(
      await copies.evaluateAll(
        (elements) => elements.filter((each) => !each.hasAttribute('data-studio-copy')).length,
      ),
      'every marked word the split view copied is marked a copy',
    ).toBe(0);
    await openSection(page, 'Content');
    // Still the same document: edit mode read its stops over the split view.
    await expect(frame.locator('table[data-pr-split-of]').first()).toBeVisible();
    // From the file's own stop, the next the arrows reach is past its split tables: the unified
    // lines are hidden, and their copies are no stops.
    const file = frame.locator('article[data-pr-file="atlas"]').first();
    await file.focus();
    await expect
      .poll(() => file.evaluate((element) => element === document.activeElement))
      .toBe(true);
    await page.keyboard.press('ArrowDown');
    expect(await focusOnCopy(frame)).toBe(false);
    await expect(copies.first()).not.toHaveAttribute('tabindex', /.*/);
  },
);

test(
  "a click on a copy edits its field, and Done's text shows at once in every copy and every line copied",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Split Show');
    const frame = await split(page);
    await openSection(page, 'Content');
    const title = 'table[data-pr-split-of] [data-studio-field="works[atlas].title"]';
    const copy = frame.locator(title).first();
    await expect(copy).toBeVisible();
    // Done's text shows at once, before any reload: the mint is held.
    const release = await holdReloads(page);
    await pickInFrame(page, copy);
    const editor = inPlaceEditor(page, 'Title · Atlas');
    await expect(editor.getByRole('textbox', { name: 'Title · Atlas' })).toHaveValue('Atlas');
    await editor.getByRole('textbox', { name: 'Title · Atlas' }).fill('Atlas charts');
    await editor.getByRole('button', { name: 'Done' }).click();
    await expect(copy).toHaveText('Atlas charts');
    expect(
      await frame
        .locator('[data-studio-field="works[atlas].title"]')
        .evaluateAll((elements) => elements.every((each) => each.textContent === 'Atlas charts')),
      'every copy and every line shows the new title',
    ).toBe(true);
    await release();
  },
);

test(
  "Studio's lookups count no copy: Done by keyboard on the second file's title, with the split tables' copies between the files, brings focus back to that title once the frame reloads",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Split Lookup');
    const frame = await split(page);
    // Back to Unified: the split tables stay in the page, their copies with them, between the
    // files' own tables.
    await frame.locator('[data-pr-view-as="unified"]').click();
    await expect(
      frame.locator('article[data-pr-file="atlas"] table:not([data-pr-split-of])').first(),
    ).toBeVisible();
    await openSection(page, 'Content');
    const files = frame.locator('article[data-pr-file="atlas"]');
    await expect(files).toHaveCount(2);
    const later = files
      .nth(1)
      .locator('table:not([data-pr-split-of]) [data-studio-field="works[atlas].title"]');
    await later.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await later.focus();
    await page.keyboard.press('Enter');
    const editor = page.locator('.studio-inplace');
    await expect(editor.getByRole('textbox')).toBeFocused();
    await markDocument(page);
    await page.keyboard.press('End');
    await page.keyboard.type(' charts');
    await page.keyboard.press('Enter');
    await expect.poll(() => reloaded(page), { timeout: 15_000 }).toBe(true);
    // Read once the new document's own script has set up its tabs, which shows one panel alone:
    // before that every panel shows, and a focus there can still be lost.
    await expect(frame.locator('[data-pr-tabbed]')).toHaveCount(1);
    // The pick's index counted the field's own pieces, not the split view's copies: after the
    // reload, which has no copies, the same index is the second file's title again.
    await expect
      .poll(async () =>
        (await grantFrame(page)).evaluate(() => {
          const at = document.activeElement;
          const files = [...document.querySelectorAll('article[data-pr-file="atlas"]')];
          return at?.getAttribute('data-studio-field') === 'works[atlas].title'
            ? files.findIndex((file) => file.contains(at))
            : at?.tagName;
        }),
      )
      .toBe(1);
  },
);

test(
  "a save's reload keeps the tab the owner was on: after Done on a file's title in Files changed, the frame shows Files changed again",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Files Kept');
    const frame = await grantFrame(page);
    await frame.locator('a[data-pr-tab="files"]').click();
    const files = frame.locator('[data-pr-panel="files"]');
    await expect(files).toBeVisible();
    await openSection(page, 'Content');
    await markDocument(page);
    await pickInFrame(page, files.locator('[data-studio-field="works[atlas].title"]').first());
    const editor = inPlaceEditor(page, 'Title · Atlas');
    await editor.getByRole('textbox', { name: 'Title · Atlas' }).fill('Atlas charts');
    await editor.getByRole('button', { name: 'Done' }).click();
    await expect.poll(() => reloaded(page), { timeout: 15_000 }).toBe(true);
    // Once the new document's own script has set up its tabs, Files changed is the one shown.
    await expect(frame.locator('[data-pr-tabbed]')).toHaveCount(1);
    await expect(frame.locator('a[data-pr-tab="files"]')).toHaveAttribute('aria-selected', 'true');
    await expect(files).toBeVisible();
    await expect(files.locator('[data-studio-field="works[atlas].title"]').first()).toHaveText(
      'Atlas charts',
    );
  },
);
