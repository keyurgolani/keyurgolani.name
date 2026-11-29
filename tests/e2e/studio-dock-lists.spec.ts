import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import {
  contentDrawer,
  listIn,
  openDockStudio,
  openEntry,
  saveNow,
  saveState,
  workingPortfolio,
} from '../harness/studio-dock';

// List editors in the Content drawer (Studio v1.1, §5.4.5): one editor for every list. A text
// list is one line per item, Enter adding the next and Backspace on an empty one removing it; a
// reference list shows the items it names by title and adds from a chooser of those not listed;
// every list has Remove, with no dialog, Move up and Move down, and a drag handle for a pointer.
// Each change autosaves as a field's does.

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

/** Three works, Beacon featured inline, and a fun-facts section of two lines. */
const portfolio = (name: string) => `schemaVersion: 3
locale: en
direction: ltr
identity:
  name: ${name}
  tagline: Draws calm maps.
works:
  - id: atlas
    title: Atlas
    medium: software
  - id: beacon
    title: Beacon
    medium: software
  - id: compass
    title: Compass
    medium: software
featured: [beacon]
sections:
  - kind: hero
    id: top
    tagline: I build calm software.
  - kind: fun-facts
    id: off-the-page
    title: Off the page
    items:
      - Bakes bread
      - Climbs walls
`;

async function open(
  page: Page,
  app: Parameters<typeof seedDraft>[0],
  name: string,
  entry: string,
  size = { width: 1440, height: 900 },
) {
  const draft = await seedDraft(app, name, SITE, portfolio(name));
  await page.setViewportSize(size);
  await openDockStudio(page, app, secret.password, '#content');
  await expect(contentDrawer(page)).toBeVisible();
  await openEntry(page, entry);
  return draft;
}

/** A text list's lines, as typed. */
const lines = (list: Locator) =>
  list
    .getByRole('textbox')
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));

/** What a reference list names, by title. */
const titles = (list: Locator) => list.locator('.studio-list__title');

/** A chooser's offers, its prompt left out. */
const offers = (chooser: Locator) => chooser.locator('option:not([value=""])').allTextContents();

/** Saves now, then waits for the working draft's text to hold `wanted`. */
async function saved(page: Page, wanted: string | RegExp, holds = true) {
  await saveNow(page);
  await expect(saveState(page)).toContainText(/Draft saved, version \d+/);
  await expect
    .poll(async () => {
      const text = (await workingPortfolio(page)) ?? '';
      return typeof wanted === 'string' ? text.includes(wanted) : wanted.test(text);
    })
    .toBe(holds);
}

test(
  "a section's text list: Enter adds the next line, Backspace on an empty one removes it, and each change autosaves",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Lines', 'Off the page');
    const items = listIn(page, 'Items');
    expect(await lines(items)).toEqual(['Bakes bread', 'Climbs walls']);
    await items.getByRole('textbox', { name: 'Line 1' }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(items.getByRole('textbox')).toHaveCount(3);
    await expect(items.getByRole('textbox', { name: 'Line 2' })).toBeFocused();
    await page.keyboard.type('Reads maps');
    await saved(page, '      - Bakes bread\n      - Reads maps\n      - Climbs walls\n');
    // Enter, then Backspace on the empty line: it goes, and focus is back on the one before.
    await items.getByRole('textbox', { name: 'Line 2' }).click();
    await page.keyboard.press('Enter');
    await expect(items.getByRole('textbox')).toHaveCount(4);
    await page.keyboard.press('Backspace');
    await expect(items.getByRole('textbox')).toHaveCount(3);
    await expect(items.getByRole('textbox', { name: 'Line 2' })).toBeFocused();
    expect(await lines(items)).toEqual(['Bakes bread', 'Reads maps', 'Climbs walls']);
    await saved(page, '      - Bakes bread\n      - Reads maps\n      - Climbs walls\n');
  },
);

test(
  "Featured lists works by title; Add chooses from the works not featured and can't add an id that doesn't exist",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Featured', 'Works');
    const featured = listIn(page, 'Featured');
    await expect(titles(featured)).toHaveText(['Beacon']);
    await expect(featured).not.toContainText('beacon');
    const add = featured.getByRole('combobox', { name: 'Add to Featured' });
    expect(await offers(add)).toEqual(['Atlas', 'Compass']);
    await add.selectOption('atlas');
    await expect(titles(featured)).toHaveText(['Beacon', 'Atlas']);
    expect(await offers(add)).toEqual(['Compass']);
    // Nothing to type an id into: the chooser offers only works the document holds.
    await expect(featured.getByRole('textbox')).toHaveCount(0);
    // The owner's inline list stays inline.
    await saved(page, '\nfeatured: [beacon, atlas]\n');
  },
);

test(
  'Move up and Move down reorder by keyboard, focus following the item, and the draft keeps the new order',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Moves', 'Off the page');
    const items = listIn(page, 'Items');
    await items.getByRole('button', { name: 'Move Bakes bread down' }).focus();
    await page.keyboard.press('Enter');
    expect(await lines(items)).toEqual(['Climbs walls', 'Bakes bread']);
    await expect(items.getByRole('button', { name: 'Move Bakes bread down' })).toBeFocused();
    // The row's own Move up is the control before it.
    await page.keyboard.press('Shift+Tab');
    await expect(items.getByRole('button', { name: 'Move Bakes bread up' })).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await lines(items)).toEqual(['Bakes bread', 'Climbs walls']);
    await expect(items.getByRole('button', { name: 'Move Bakes bread up' })).toBeFocused();
    // At the top, Move up does nothing and keeps focus.
    await page.keyboard.press('Enter');
    expect(await lines(items)).toEqual(['Bakes bread', 'Climbs walls']);
    await expect(items.getByRole('button', { name: 'Move Bakes bread up' })).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await saved(page, '      - Climbs walls\n      - Bakes bread\n');
  },
);

test("dragging a row's handle reorders it", { annotation: [STUDIO] }, async ({ page, app }) => {
  await open(page, app, 'Rowan Drag', 'Off the page');
  const items = listIn(page, 'Items');
  await items
    .locator('.studio-list__handle')
    .first()
    .dragTo(items.locator('.studio-list__row').nth(1));
  await expect.poll(() => lines(items)).toEqual(['Climbs walls', 'Bakes bread']);
  await saved(page, '      - Climbs walls\n      - Bakes bread\n');
});

test(
  'Remove has no dialog, focus goes to the next row, and the draft holds the removal',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Remove', 'Off the page');
    let dialogs = 0;
    page.on('dialog', (dialog) => {
      dialogs += 1;
      void dialog.dismiss();
    });
    const items = listIn(page, 'Items');
    await items.getByRole('button', { name: 'Remove Bakes bread' }).click();
    await expect.poll(() => lines(items)).toEqual(['Climbs walls']);
    await expect(items.getByRole('button', { name: 'Remove Climbs walls' })).toBeFocused();
    expect(dialogs).toBe(0);
    await saved(page, 'Bakes bread', false);
  },
);

/** Every list control in the open entry that sits outside the viewport across, once scrolled to. */
async function outOfReach(page: Page): Promise<string[]> {
  const controls = contentDrawer(page).locator(
    '.studio-list :is(button, input, select):not([aria-hidden="true"])',
  );
  const out: string[] = [];
  for (const control of await controls.all()) {
    await control.scrollIntoViewIfNeeded();
    const box = await control.boundingBox();
    const width = page.viewportSize()!.width;
    if (!box || box.x < -1 || box.x + box.width > width + 1)
      out.push((await control.getAttribute('aria-label')) ?? (await control.innerText()));
  }
  return out;
}

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > innerWidth);

test(
  'on a phone, at 200% text and at 320, every list control is reachable and nothing scrolls sideways',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Phone Lists', 'Off the page', { width: 390, height: 844 });
    for (const [width, text] of [
      [390, 1],
      [390, 2],
      [320, 1],
      [320, 2],
    ] as const) {
      await page.setViewportSize({ width, height: 844 });
      for (const entry of ['Off the page', 'Works']) {
        await page.goto(
          `/studio#content/${encodeURIComponent(entry === 'Works' ? 'works' : 'section:off-the-page')}`,
        );
        await expect(
          contentDrawer(page).getByRole('heading', { name: entry, exact: true }),
        ).toBeVisible();
        await page.evaluate(
          (at) =>
            document.documentElement.style.setProperty('font-size', `${at * 100}%`, 'important'),
          text,
        );
        await expect(contentDrawer(page).locator('.studio-list').first()).toBeVisible();
        expect(await outOfReach(page), `${entry} at ${width}, text ${text * 100}%`).toEqual([]);
        expect(await sideways(page), `${entry} at ${width}, text ${text * 100}%`).toBe(false);
      }
    }
  },
);
