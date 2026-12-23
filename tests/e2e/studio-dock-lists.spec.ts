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

/**
 * Three works, Beacon featured inline and named by a chronology entry, a link, a piece of
 * evidence an evidence section names, and a fun-facts section of two lines. `link` is the link's
 * address.
 */
const portfolio = (name: string, link = 'https://github.com/rowan') => `schemaVersion: 3
locale: en
direction: ltr
identity:
  name: ${name}
  tagline: Draws calm maps.
links:
  - platform: github
    url: ${link}
    label: Code
works:
  - id: atlas
    title: Atlas
    medium: software
    highlights:
      - Shipped it
      - Kept it up
  - id: beacon
    title: Beacon
    medium: software
  - id: compass
    title: Compass
    medium: software
featured: [beacon]
evidence:
  - id: prize
    type: award
    title: A prize
    statement: Won it.
chronology:
  - id: first-job
    kind: role
    title: First job
    period:
      start: '2020'
    works: [beacon]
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
  - kind: evidence
    id: proof-points
    title: Proof points
    items: [prize]
  - kind: chronology
    id: experience
    title: Experience
`;

async function open(
  page: Page,
  app: Parameters<typeof seedDraft>[0],
  name: string,
  entry: string,
  size = { width: 1440, height: 900 },
  link?: string,
) {
  const draft = await seedDraft(app, name, SITE, portfolio(name, link));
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

/** Saves now, then waits for the working draft's text to hold `wanted` (or, with `holds` false, not). */
async function saved(page: Page, wanted: string | RegExp, holds = true) {
  await saveNow(page);
  await expect(saveState(page)).toContainText(/Draft saved, version \d+/);
  const text = expect.poll(async () => (await workingPortfolio(page)) ?? '');
  if (typeof wanted === 'string')
    await (holds ? text.toContain(wanted) : text.not.toContain(wanted));
  else await (holds ? text.toMatch(wanted) : text.not.toMatch(wanted));
}

test(
  "a section's text list: Enter adds the next line, Backspace on an empty one removes it, and each change autosaves",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Lines', 'Off the page');
    const items = listIn(page, 'Facts');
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
    const items = listIn(page, 'Facts');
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
  const items = listIn(page, 'Facts');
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
    const items = listIn(page, 'Facts');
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
    // A control under a closed More fields waits there by design.
    if (await control.evaluate((element) => element.closest('details:not([open])') !== null))
      continue;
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

// Item lists (Task 7): rows with a summary, an open row's fields most-used first, nested lists,
// minted ids, a referenced item saying who points at it, findings on their rows.

/** A row of `list` by its summary: its open button. */
const rowButton = (list: Locator, name: string | RegExp) =>
  list.locator(':scope > ol > li > [data-control="open"]', {
    hasText: name,
  });

/** The row of `list` whose open button reads `name`. */
const row = (list: Locator, name: string | RegExp) =>
  list
    .locator(':scope > ol > li')
    .filter({ has: list.page().locator(':scope > [data-control="open"]', { hasText: name }) });

test(
  "a work's highlights: Enter adds the next line, Backspace on an empty one removes it, and each change autosaves",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Highlights', 'Works');
    const works = listIn(page, 'Works');
    await rowButton(works, 'Atlas').click();
    const atlas = row(works, 'Atlas');
    await atlas.locator('details.studio-drawer__more > summary').click();
    const highlights = atlas.getByRole('group', { name: 'Highlights', exact: true });
    expect(await lines(highlights)).toEqual(['Shipped it', 'Kept it up']);
    await highlights.getByRole('textbox', { name: 'Line 1' }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(highlights.getByRole('textbox', { name: 'Line 2' })).toBeFocused();
    await page.keyboard.type('Grew it');
    await saved(page, '      - Shipped it\n      - Grew it\n      - Kept it up\n');
    await highlights.getByRole('textbox', { name: 'Line 2' }).click();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Backspace');
    await expect(highlights.getByRole('textbox', { name: 'Line 2' })).toBeFocused();
    expect(await lines(highlights)).toEqual(['Shipped it', 'Grew it', 'Kept it up']);
    await saved(page, '      - Shipped it\n      - Grew it\n      - Kept it up\n');
  },
);

test(
  'links under You are rows with a summary; opening one shows the fields it holds, and the empty ones behind Add a field',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Links', 'You');
    const links = listIn(page, 'Links');
    const code = rowButton(links, 'Code');
    await expect(code).toHaveAttribute('aria-expanded', 'false');
    await code.click();
    await expect(code).toHaveAttribute('aria-expanded', 'true');
    const link = row(links, 'Code');
    await expect(link.getByLabel(/^Link\b/)).toHaveValue('https://github.com/rowan');
    await expect(link.getByLabel('Label', { exact: true })).toHaveValue('Code');
    // Platform, which it holds, shows with them; it has no id, so no More fields (the review's I9).
    await expect(link.getByLabel('Platform', { exact: true })).toHaveValue('github');
    await expect(link.locator('details.studio-drawer__more')).toHaveCount(0);
    await link.getByLabel('Label', { exact: true }).fill('My code');
    await expect(rowButton(links, 'My code')).toBeVisible();
    await saved(page, '    label: My code\n');
  },
);

test(
  'adding a work opens its row on its title; the title names its id, and the id stays editable under More fields',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan New Work', 'Works');
    const works = listIn(page, 'Works');
    await works.getByRole('button', { name: 'Add to Works', exact: true }).click();
    const fresh = works.locator(':scope > ol > li').nth(3);
    await expect(fresh.getByLabel(/^Title\b/)).toBeFocused();
    await page.keyboard.type('Delta Works');
    await page.keyboard.press('Tab');
    await fresh.locator('details.studio-drawer__more > summary').click();
    const id = fresh.getByLabel(/^Id\b/);
    await expect(id).toHaveValue('delta-works');
    await expect(id).toBeEditable();
    await saved(page, '  - id: delta-works\n    title: Delta Works\n');
  },
);

test(
  "a list inside a new item works at once: a new chronology entry's highlights take lines",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan New Entry', 'Experience');
    const entries = listIn(page, 'Entries');
    await entries.getByRole('button', { name: 'Add to Entries', exact: true }).click();
    const fresh = entries.locator(':scope > ol > li').nth(1);
    await expect(
      fresh.locator('.studio-list__item :is(input, select, textarea)').first(),
    ).toBeFocused();
    // An empty field waits behind Add a field (the review's I9).
    await fresh.getByLabel('Add a field', { exact: true }).selectOption({ label: 'Highlights' });
    const highlights = fresh.getByRole('group', { name: 'Highlights', exact: true });
    await highlights.getByRole('button', { name: 'Add a line to Highlights' }).click();
    await expect(highlights.getByRole('textbox', { name: 'Line 1' })).toBeFocused();
    await page.keyboard.type('Led the team');
    await page.keyboard.press('Enter');
    // The new line takes focus as it renders: typed before, the keys would go nowhere.
    await expect(highlights.getByRole('textbox', { name: 'Line 2' })).toBeFocused();
    await page.keyboard.type('Shipped');
    await saved(
      page,
      // A new entry is a block like its neighbours; a new list of lines is written inline.
      /\n {2}- id: chronology-1\n {4}kind: role\n[\s\S]*\n {4}highlights: \[Led the team, Shipped\]\n/,
    );
  },
);

test(
  'a new item\'s id never clashes: a second "Atlas" becomes atlas-2, and an id typed to one in use is a finding on that row',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Clash', 'Works');
    const works = listIn(page, 'Works');
    await works.getByRole('button', { name: 'Add to Works', exact: true }).click();
    const fresh = works.locator(':scope > ol > li').nth(3);
    await expect(fresh.getByLabel(/^Title\b/)).toBeFocused();
    await page.keyboard.type('Atlas');
    await page.keyboard.press('Tab');
    // Its medium, so the id is all the check has to say of it.
    await expect(fresh.getByLabel(/^Medium\b/)).toBeFocused();
    await page.keyboard.type('software');
    await fresh.locator('details.studio-drawer__more > summary').click();
    const id = fresh.getByLabel(/^Id\b/);
    await expect(id).toHaveValue('atlas-2');
    // An id typed to one in use is kept as typed, and the check marks the row.
    await id.fill('compass');
    await id.press('Enter');
    await saved(page, '  - id: compass\n    title: Atlas\n');
    await expect(fresh.locator(':scope > [data-control="open"]')).toHaveAccessibleName(/1 finding/);
  },
);

test(
  "removing a work that Featured and a chronology entry point at says so inline, with Remove anyway; the findings then flag what's left",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Referenced', 'Works');
    const works = listIn(page, 'Works');
    await works.getByRole('button', { name: 'Remove Beacon', exact: true }).click();
    const notice = works.getByRole('group', { name: 'Remove Beacon?' });
    await expect(notice).toContainText('Featured and a chronology entry point at this work.');
    await expect(notice.getByRole('button', { name: 'Keep it' })).toBeFocused();
    // Nothing has changed yet.
    await expect(rowButton(works, 'Beacon')).toBeVisible();
    await notice.getByRole('button', { name: 'Remove anyway' }).click();
    await expect(rowButton(works, 'Beacon')).toHaveCount(0);
    await saved(page, '  - id: beacon\n', false);
    // Featured still names it: the check flags that row.
    const featured = listIn(page, 'Featured');
    await expect(featured.locator('.studio-list__title')).toContainText('No work named beacon');
    await expect(featured.locator('.studio-drawer__mark')).toHaveText('1');
  },
);

test(
  "renaming a referenced id says so inline before it's kept",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Rename', 'Works');
    const works = listIn(page, 'Works');
    await rowButton(works, 'Beacon').click();
    const beacon = row(works, 'Beacon');
    await beacon.locator('details.studio-drawer__more > summary').click();
    const id = beacon.getByLabel(/^Id\b/);
    await id.fill('beacon-light');
    await id.press('Enter');
    const notice = beacon.getByRole('group', { name: 'Rename beacon?' });
    await expect(notice).toContainText('Featured and a chronology entry point at this work.');
    expect(await workingPortfolio(page)).not.toContain('beacon-light');
    // The id stays as it was until the owner chooses, and the notice says so (M6).
    await expect(notice).toContainText('The id stays beacon until you choose.');
    // Renaming updates every reference with it (Task 7's ruling, turned by the review).
    await notice.getByRole('button', { name: 'Rename and update 2 references' }).click();
    await expect(notice).toBeHidden();
    await saved(page, '  - id: beacon-light\n');
    await saved(page, '\nfeatured: [beacon-light]\n');
    await saved(page, '    works: [beacon-light]\n');
  },
);

test(
  "an evidence section's rows open the evidence they name, in place, and taking one out of the section leaves the record",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Evidence', 'Proof points');
    const items = listIn(page, 'Evidence');
    await rowButton(items, 'A prize').click();
    const prize = row(items, 'A prize');
    await expect(prize.locator('[data-pointer="/evidence/0/title"] input')).toHaveValue('A prize');
    await prize.getByLabel('Statement', { exact: true }).fill('Won it twice.');
    await saved(page, '    statement: Won it twice.\n');
    await items.getByRole('button', { name: 'Remove A prize', exact: true }).click();
    await saved(page, /items: \[\]\n/);
    expect(await workingPortfolio(page)).toContain('  - id: prize\n');
  },
);

test(
  'a finding marks its row, and Fix in Checks opens that row on its field',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Fix', 'You', undefined, 'ftp://example.com/code');
    const links = listIn(page, 'Links');
    await expect(rowButton(links, 'Code')).toHaveAccessibleName(/1 finding/);
    await page.locator('details.studio-more summary').click();
    await page.getByRole('button', { name: 'Checks', exact: true }).click();
    const checks = page.getByRole('region', { name: 'Checks' });
    await checks.getByRole('button', { name: /^Fix/ }).first().click();
    await expect(
      contentDrawer(page).getByRole('heading', { name: 'You', exact: true }),
    ).toBeVisible();
    await expect(rowButton(listIn(page, 'Links'), 'Code')).toHaveAttribute('aria-expanded', 'true');
    await expect(row(listIn(page, 'Links'), 'Code').getByLabel(/^Link\b/)).toBeFocused();
  },
);

test(
  'Find a field reaches a field inside a list item and opens its row on it',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Find Rows', 'You');
    await contentDrawer(page).getByRole('link', { name: 'All sections' }).click();
    await contentDrawer(page).getByRole('searchbox', { name: 'Find a field' }).fill('won');
    await contentDrawer(page)
      .getByRole('button', { name: /^A prize · Statement/ })
      .click();
    await expect(
      contentDrawer(page).getByRole('heading', { name: 'Proof points', exact: true }),
    ).toBeVisible();
    await expect(
      row(listIn(page, 'Evidence'), 'A prize').getByLabel('Statement', { exact: true }),
    ).toBeFocused();
  },
);

test(
  'item rows on a phone, at 200% text and at 320: rows, their fields and their nested lists all reachable',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Phone Rows', 'Works', { width: 390, height: 844 });
    for (const [width, text] of [
      [390, 1],
      [390, 2],
      [320, 1],
      [320, 2],
    ] as const) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(
        (at) =>
          document.documentElement.style.setProperty('font-size', `${at * 100}%`, 'important'),
        text,
      );
      const works = listIn(page, 'Works');
      const atlas = row(works, 'Atlas');
      if ((await rowButton(works, 'Atlas').getAttribute('aria-expanded')) !== 'true')
        await rowButton(works, 'Atlas').click();
      const more = atlas.locator(':scope > .studio-list__item details.studio-drawer__more').first();
      if ((await more.getAttribute('open')) === null) await more.locator('> summary').click();
      await expect(atlas.getByRole('group', { name: 'Highlights', exact: true })).toBeVisible();
      expect(await outOfReach(page), `at ${width}, text ${text * 100}%`).toEqual([]);
      expect(await sideways(page), `at ${width}, text ${text * 100}%`).toBe(false);
    }
  },
);

// The Phase 2 review's fix pass: span edits read back (I2, M3), blank lines and dividers kept
// (I1, M4), every record reachable (I3), and an open row's fields by what applies (I9).

/** Opens Content's `entry` on a draft holding `text` as its portfolio. */
async function openOn(
  page: Page,
  app: Parameters<typeof seedDraft>[0],
  name: string,
  text: string,
  entry: string,
) {
  await seedDraft(app, name, SITE, text);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDockStudio(page, app, secret.password, '#content');
  await expect(contentDrawer(page)).toBeVisible();
  await openEntry(page, entry);
}

test(
  "a move the list's text can't take safely changes nothing, and the entry says so with Edit as file",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const text = portfolio('Rowan Unsafe').replace(
      'featured: [beacon]\n',
      'featured: [beacon, # the flagship\n  compass]\n',
    );
    await openOn(page, app, 'Rowan Unsafe', text, 'Works');
    const featured = listIn(page, 'Featured');
    await featured.getByRole('button', { name: 'Move Compass up' }).click();
    const refusal = contentDrawer(page).locator('.studio-drawer__refusal');
    await expect(refusal).toContainText("can't change without touching other text");
    expect(await workingPortfolio(page)).toBe(text);
    await refusal.getByRole('button', { name: 'Edit as file' }).click();
    await expect(page.getByRole('region', { name: 'Edit as file' })).toBeVisible();
  },
);

test(
  'in works set apart by blank lines, Move down then Move up gives the file back byte for byte',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const text = portfolio('Rowan Blank Lines')
      .replace('\n  - id: beacon\n', '\n\n  - id: beacon\n')
      .replace('\n  - id: compass\n', '\n\n  - id: compass\n');
    await openOn(page, app, 'Rowan Blank Lines', text, 'Works');
    const works = listIn(page, 'Works');
    await works.getByRole('button', { name: 'Move Beacon down' }).click();
    await saved(page, /- id: compass\n[\s\S]*\n\n {2}- id: beacon\n/);
    await works.getByRole('button', { name: 'Move Beacon up' }).click();
    await saveNow(page);
    await expect.poll(() => workingPortfolio(page)).toBe(text);
  },
);

test(
  'Evidence lists every record: one no section names says Not on the page, Find a field finds it, and Remove takes it out',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const text = portfolio('Rowan Records').replace(
      'chronology:\n',
      '  - id: quiet-quote\n    type: testimonial\n    visibility: private\n    statement: Eager to learn, and kind.\nchronology:\n',
    );
    await openOn(page, app, 'Rowan Records', text, 'Evidence');
    const all = listIn(page, 'Evidence');
    await expect(rowButton(all, 'A prize')).not.toContainText('Not on the page');
    await expect(rowButton(all, 'Eager to learn')).toContainText('Not on the page');
    await contentDrawer(page).getByRole('link', { name: 'All sections' }).click();
    await contentDrawer(page).getByRole('searchbox', { name: 'Find a field' }).fill('eager');
    await contentDrawer(page)
      .getByRole('button', { name: /Statement/ })
      .first()
      .click();
    await expect(
      contentDrawer(page).getByRole('heading', { name: 'Evidence', exact: true }),
    ).toBeVisible();
    await listIn(page, 'Evidence')
      .getByRole('button', { name: /^Remove Eager to learn/ })
      .click();
    await saved(page, 'quiet-quote', false);
  },
);

test(
  'an open software work shows the fields it holds and offers only those that apply to it: no music or audio field',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Fields', 'Works');
    const works = listIn(page, 'Works');
    await rowButton(works, 'Atlas').click();
    const atlas = row(works, 'Atlas');
    // Highlights, which it holds, shows without opening anything.
    await expect(atlas.getByRole('group', { name: 'Highlights', exact: true })).toBeVisible();
    for (const never of ['Artist', 'Tracks', 'Label', 'Duration (minutes)', 'Series'])
      await expect(atlas.getByLabel(never, { exact: true })).toHaveCount(0);
    const add = atlas.getByLabel('Add a field', { exact: true });
    const offered = await add.locator('option').allTextContents();
    expect(offered).toContain('Role');
    for (const never of ['Artist', 'Tracks', 'Label', 'Duration (minutes)', 'Series'])
      expect(offered).not.toContain(never);
    await add.selectOption({ label: 'Role' });
    await expect(atlas.getByLabel('Role', { exact: true })).toBeFocused();
    await page.keyboard.type('Lead');
    await page.keyboard.press('Tab');
    await saved(page, '    role: Lead\n');
  },
);
