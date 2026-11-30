import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import {
  contentDrawer,
  framePiece,
  inPlaceEditor,
  listIn,
  openDockStudio,
  openEntry,
  pickInFrame,
  saveState,
  status,
  workingPortfolio,
} from '../harness/studio-dock';
import { grantFrame, stage } from '../harness/studio-preview';

// Click to edit in Content (Studio v1.1, §5.4.2): a click on a marked piece of the preview opens
// its editor beside it (a sheet on a phone), Done saves the draft as one Undo step and the frame
// shows it; a click on an item's own space opens its row in the drawer, elsewhere in a section the
// section; a pick the working text has moved past says the preview is catching up. By keyboard,
// the frame is one Tab stop, the arrows move between pieces, and Enter edits. In Look a click
// edits nothing. The site is on Editorial Evidence, which marks its fields.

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
test.describe.configure({ mode: 'default' });

/** The owner's list fixture with a Markdown lede and a flow list of highlights. */
const portfolio = (name: string) => `schemaVersion: 3
locale: en
direction: ltr
identity:
  name: ${name}
  tagline: Draws calm maps.
links:
  - platform: github
    url: https://github.com/rowan
    label: Code
  - platform: website
    url: https://rowan.example.test/
    label: Notes
works:
  - id: atlas
    # The flagship.
    title: Atlas
    slug: atlas
    medium: software
    summary: Charts the coast, one inlet at a time.
    highlights: [Shipped it, Kept it up]
    caseStudy:
      challenge: Chart every inlet.
  - id: beacon
    title: Beacon
    medium: software
    summary: Lights for small harbours.
  - id: compass
    title: Compass
    medium: software
featured: [atlas, beacon]
contact:
  message: Write any time.
sections:
  - kind: hero
    id: top
    tagline: I build calm software.
  - kind: lede
    id: about
    title: About
    body: Some **bold** words.
  - kind: works
    id: selected
    title: Selected work
    items: [atlas, beacon, compass]
  - kind: fun-facts
    id: off-the-page
    title: Off the page
    items:
      - Bakes bread
      - Climbs walls
  - kind: contact
    id: contact
    title: Contact
`;

async function open(
  page: Page,
  app: Parameters<typeof seedDraft>[0],
  name: string,
  { width = 1440, height = 900, hash = '#content' } = {},
) {
  const draft = await seedDraft(app, name, SITE, portfolio(name));
  await page.setViewportSize({ width, height });
  await openDockStudio(page, app, secret.password, hash);
  await grantFrame(page);
  await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
  return draft;
}

/** The working draft's text, once it holds `wanted`. */
const holds = (page: Page, wanted: string) =>
  expect.poll(async () => (await workingPortfolio(page)) ?? '').toContain(wanted);

const outline = (page: Page) => page.getByTestId('preview-edit-outline');
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });

test(
  'a click on the tagline outlines it, tags it Tagline, and opens its editor beside it; Done saves the draft as one Undo step, and the preview shows it after its reload',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const name = 'Rowan Tagline';
    await open(page, app, name);
    await pickInFrame(page, 'identity.tagline');
    const editor = inPlaceEditor(page, 'Tagline');
    await expect(editor).toBeVisible();
    await expect(outline(page)).toBeVisible();
    await expect(outline(page)).toHaveText('Tagline');
    const field = editor.getByRole('textbox', { name: 'Tagline' });
    await expect(field).toHaveValue('Draws calm maps.');
    await expect(field).toBeFocused();
    await field.fill('Draws calm charts.');
    await editor.getByRole('button', { name: 'Done' }).click();
    await expect(editor).toHaveCount(0);
    await expect(outline(page)).toHaveCount(0);
    await holds(page, '  tagline: Draws calm charts.\n');
    await expect(saveState(page)).toContainText(/Draft saved, version \d+/);
    await expect(framePiece(page, 'identity.tagline')).toHaveText('Draws calm charts.');
    // One Undo takes it back whole.
    await undo(page).click();
    await holds(page, '  tagline: Draws calm maps.\n');
  },
);

test(
  'a Markdown field opens a larger editor, and its Markdown is kept as typed',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Markdown');
    await pickInFrame(page, 'sections[about].body');
    const editor = inPlaceEditor(page, 'Body');
    const field = editor.getByRole('textbox', { name: 'Body' });
    await expect(field).toHaveValue('Some **bold** words.');
    expect(Number(await field.getAttribute('rows'))).toBeGreaterThanOrEqual(8);
    await field.press('End');
    // Enter is a newline in a long field; Ctrl+Enter is Done.
    await field.press('Enter');
    await field.press('Enter');
    await field.pressSequentially('More *here*.');
    await expect(editor).toBeVisible();
    await field.press('Control+Enter');
    await expect(editor).toHaveCount(0);
    // As the drawer's own edit writes it: the same Markdown, its paragraphs kept.
    await holds(page, '    body: "Some **bold** words.\\n\\nMore *here*."\n');
  },
);

test(
  'a highlight edits in place as one line; its flow list stays inline, byte for byte elsewhere',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const name = 'Rowan Lines';
    await open(page, app, name);
    const before = (await workingPortfolio(page)) ?? portfolio(name);
    await pickInFrame(page, 'works[atlas].highlights[1]');
    const editor = inPlaceEditor(page, 'Highlights, line 2');
    const field = editor.getByRole('textbox', { name: 'Highlights, line 2' });
    await expect(field).toHaveValue('Kept it up');
    await field.fill('Kept it going');
    await field.press('Enter');
    await expect(editor).toHaveCount(0);
    await expect
      .poll(async () => (await workingPortfolio(page)) ?? '')
      .toBe(before.replace('[Shipped it, Kept it up]', '[Shipped it, Kept it going]'));
  },
);

test(
  "a click on a work card's own space opens Works on that row; a click elsewhere in a section opens that section",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Rows');
    const frame = page.frameLocator('iframe.preview-surface__frame');
    // A plate's index is the composition's own word, inside the work's card: the row opens.
    await frame.locator('[data-studio-item="works[beacon]"] .ee-plate__index').first().click();
    const drawer = contentDrawer(page);
    await expect(drawer.locator('.studio-drawer__title')).toContainText('Selected work');
    await expect(drawer.locator('li[data-pointer="/sections/2/items/1"]')).toBeVisible();
    // A click on the section's own space, as on its frame's margin: the section opens.
    await frame.locator('[data-section-id="off-the-page"]').dispatchEvent('click');
    await expect(drawer.locator('.studio-drawer__title')).toContainText('Off the page');
    await expect(page.locator('.studio-inplace')).toHaveCount(0);
  },
);

test(
  "a link's label edits in place, and its row in the drawer keeps the URL",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Links');
    await pickInFrame(page, 'links[0].label');
    const editor = inPlaceEditor(page, 'Label · Code');
    const field = editor.getByRole('textbox', { name: 'Label · Code' });
    await expect(field).toHaveValue('Code');
    await field.fill('Source');
    await field.press('Enter');
    await holds(page, '    label: Source\n');
    await holds(page, '    url: https://github.com/rowan\n');
    await openEntry(page, 'You');
    await expect(listIn(page, 'Links')).toContainText('Source');
  },
);

test(
  'a click on a field the owner is typing in opens on the typed text, and Done and Undo keep every keystroke',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Typing');
    await openEntry(page, 'You');
    const drawerField = contentDrawer(page).getByLabel('Tagline', { exact: true });
    await drawerField.click();
    await drawerField.press('End');
    await drawerField.pressSequentially(' and coasts');
    // The frame still shows the saved text; the editor opens on the typed one.
    await pickInFrame(page, 'identity.tagline');
    const editor = inPlaceEditor(page, 'Tagline');
    const field = editor.getByRole('textbox', { name: 'Tagline' });
    await expect(field).toHaveValue('Draws calm maps. and coasts');
    await field.press('End');
    await field.pressSequentially(', too');
    await field.press('Enter');
    // Quoted as the drawer's own edit writes it, for its comma.
    await expect
      .poll(async () => (await workingPortfolio(page)) ?? '')
      .toMatch(/ {2}tagline: "?Draws calm maps\. and coasts, too"?\n/);
    await expect(drawerField).toHaveValue('Draws calm maps. and coasts, too');
    // Undo takes back Done's edit, then the typing.
    await undo(page).click();
    await holds(page, '  tagline: Draws calm maps. and coasts\n');
    await undo(page).click();
    await holds(page, '  tagline: Draws calm maps.\n');
  },
);

test(
  'by keyboard alone: Tab reaches the frame once, arrows move, the label is said, Enter edits, Escape returns focus to the piece, and after Done it returns once the frame reloads',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Keys');
    const frame = await grantFrame(page);
    const focusedIn = () =>
      frame.evaluate(() => document.activeElement?.getAttribute('data-studio-field') ?? null);
    // The skip link before the frame, then Tab: the frame's one stop, its first piece.
    await page.getByRole('link', { name: /^Skip/ }).first().focus();
    await page.keyboard.press('Tab');
    await expect.poll(focusedIn).toBe('identity.name');
    await expect(status(page)).toContainText('Name. Press Enter to edit.');
    // Tab again leaves the frame: it's one stop.
    await page.keyboard.press('Tab');
    await expect.poll(focusedIn).not.toBe('identity.name');
    await page.keyboard.press('Shift+Tab');
    await expect.poll(focusedIn).toBe('identity.name');
    // The arrows move to the next piece, which says its label.
    let at = 'identity.name';
    for (let step = 0; step < 60 && at !== 'identity.tagline'; step += 1) {
      await page.keyboard.press('ArrowDown');
      await expect.poll(focusedIn).not.toBe(at);
      at = (await focusedIn()) ?? '';
    }
    expect(at).toBe('identity.tagline');
    await expect(status(page)).toContainText('Tagline. Press Enter to edit.');
    await page.keyboard.press('Enter');
    const editor = inPlaceEditor(page, 'Tagline');
    await expect(editor.getByRole('textbox', { name: 'Tagline' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect.poll(focusedIn).toBe('identity.tagline');
    await page.keyboard.press('Enter');
    await expect(editor.getByRole('textbox', { name: 'Tagline' })).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' by keyboard');
    await page.keyboard.press('Enter');
    await holds(page, '  tagline: Draws calm maps. by keyboard\n');
    await expect(framePiece(page, 'identity.tagline')).toHaveText('Draws calm maps. by keyboard');
    await expect.poll(focusedIn).toBe('identity.tagline');
  },
);

for (const [width, scale] of [
  [390, 1],
  [320, 2],
] as const) {
  test(
    `on a phone a tap opens the editor as a sheet, with Done and Cancel in reach at ${width}${scale > 1 ? ' and at 200% text' : ''}, nothing clipped, nothing sideways`,
    { annotation: [STUDIO] },
    async ({ page, app }) => {
      // Tapped at a phone's width, where the frame shows above the drawer's sheet; then the
      // editor's sheet at the width and text size asked for.
      await open(page, app, `Rowan Phone ${width}`, { width: 390, height: 844 });
      await pickInFrame(page, 'identity.name');
      const sheet = page.locator('dialog.studio-inplace--sheet');
      await expect(sheet).toBeVisible();
      await page.setViewportSize({ width, height: 740 });
      await page.evaluate(
        (at) =>
          document.documentElement.style.setProperty('font-size', `${at * 100}%`, 'important'),
        scale,
      );
      for (const name of ['Done', 'Cancel']) {
        await expect(sheet.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      ).toBe(true);
      const cut = await sheet.evaluate((element) =>
        // A text field scrolls its own text; a label, a button or an alert must never be cut.
        [...element.querySelectorAll<HTMLElement>('label, button, p')]
          .filter((part) => part.scrollWidth > part.clientWidth + 1)
          .map((part) => part.textContent),
      );
      expect(cut).toEqual([]);
      await sheet.getByRole('button', { name: 'Cancel' }).click();
      await expect(sheet).toHaveCount(0);
    },
  );
}

test(
  'a work with no summary opens its row; emptying a summary in place leaves it out, and Undo brings it back',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Empty');
    const frame = page.frameLocator('iframe.preview-surface__frame');
    // Compass has no summary: a click on its row's own space opens it in the drawer.
    await frame.locator('[data-studio-item="works[compass]"]').first().dispatchEvent('click');
    await expect(
      contentDrawer(page).locator('li[data-pointer="/sections/2/items/2"]'),
    ).toBeVisible();
    // Beacon's summary, emptied in place, is left out.
    await pickInFrame(page, 'works[beacon].summary');
    const editor = inPlaceEditor(page, 'Summary · Beacon');
    const field = editor.getByRole('textbox', { name: 'Summary · Beacon' });
    await field.fill('');
    await editor.getByRole('button', { name: 'Done' }).click();
    await expect
      .poll(async () => (await workingPortfolio(page)) ?? '')
      .not.toContain('Lights for small harbours.');
    await undo(page).click();
    await holds(page, '    summary: Lights for small harbours.\n');
  },
);

test(
  'after a move in the drawer, a click before the frame reloads edits nothing and says the preview is catching up',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Behind');
    await openEntry(page, 'You');
    const links = listIn(page, 'Links');
    // Hold the frame's reload: nothing new mints until the click is in.
    await page.route('**/api/studio/preview.grant.mint', () => {});
    await links.getByRole('button', { name: 'Move Code down' }).click();
    await holds(page, '  - platform: website\n');
    await pickInFrame(page, 'links[0].label');
    await expect(status(page)).toContainText('The preview is catching up. Try again in a moment.');
    await expect(page.locator('.studio-inplace')).toHaveCount(0);
  },
);

test(
  'in Look a click edits nothing, and a link moves the preview with the page menu following (§5.1.1)',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Look', { hash: '#look' });
    await pickInFrame(page, 'identity.tagline');
    await expect(page.locator('.studio-inplace')).toHaveCount(0);
    await expect(outline(page)).toHaveCount(0);
    // A work's page, by its own link in the frame: the frame goes there under its grant.
    const frame = page.frameLocator('iframe.preview-surface__frame');
    await frame.locator('a[href*="/work/"]').first().click();
    await expect.poll(async () => (await grantFrame(page)).url()).toMatch(/\/work\//);
    await expect(page.locator('.studio-inplace')).toHaveCount(0);
  },
);

// ---------------------------------------------------------------- committed text shows at once

/** The "Updating the preview…" cue over the frame. */
const cue = (page: Page) => page.locator('.studio-dock-shell__updating');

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

test(
  'after Done the frame shows the new text within 300 ms',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Quick');
    const frame = await grantFrame(page);
    await pickInFrame(page, 'identity.tagline');
    const editor = inPlaceEditor(page, 'Tagline');
    await editor.getByRole('textbox', { name: 'Tagline' }).fill('Draws calm charts.');
    // The frame notes when every tagline reads the new text, by the clock both windows share.
    await frame.evaluate(() => {
      const pieces = [...document.querySelectorAll('[data-studio-field="identity.tagline"]')];
      const done = () => pieces.every((piece) => piece.textContent === 'Draws calm charts.');
      const observer = new MutationObserver(() => {
        if (!done()) return;
        (window as unknown as { shownAt?: number }).shownAt = Date.now();
        observer.disconnect();
      });
      for (const piece of pieces)
        observer.observe(piece, { characterData: true, subtree: true, childList: true });
    });
    const clicked = await page.evaluate(() => {
      const button = [
        ...document.querySelectorAll<HTMLButtonElement>('.studio-inplace button'),
      ].find((each) => each.textContent === 'Done')!;
      const at = Date.now();
      button.click();
      return at;
    });
    await expect
      .poll(() => frame.evaluate(() => (window as unknown as { shownAt?: number }).shownAt ?? null))
      .not.toBeNull();
    const shownAt = await frame.evaluate(
      () => (window as unknown as { shownAt?: number }).shownAt!,
    );
    expect(shownAt - clicked).toBeLessThan(300);
  },
);

test(
  'a drawer field left shows its text at once in the frame, where the field is marked',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Drawer');
    const release = await holdReloads(page);
    await openEntry(page, 'You');
    const field = contentDrawer(page).getByLabel('Tagline', { exact: true });
    await field.fill('Draws the coast.');
    await field.press('Tab');
    // Before any reload: the mint is held.
    await expect(framePiece(page, 'identity.tagline')).toHaveText('Draws the coast.');
    await release();
  },
);

test(
  'Done then Undo before the reload shows the old text at once, and the reload agrees',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Back');
    const release = await holdReloads(page);
    await pickInFrame(page, 'identity.tagline');
    const editor = inPlaceEditor(page, 'Tagline');
    await editor.getByRole('textbox', { name: 'Tagline' }).fill('Draws calm charts.');
    await editor.getByRole('button', { name: 'Done' }).click();
    await expect(framePiece(page, 'identity.tagline')).toHaveText('Draws calm charts.');
    await undo(page).click();
    await expect(framePiece(page, 'identity.tagline')).toHaveText('Draws calm maps.');
    await holds(page, '  tagline: Draws calm maps.\n');
    await release();
    await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
    await expect(framePiece(page, 'identity.tagline')).toHaveText('Draws calm maps.');
  },
);

test(
  'two quick Dones on different fields both show at once and both survive the reload',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Twice');
    // No reload until both show: each must show at once.
    const release = await holdReloads(page);
    for (const [address, label, text] of [
      ['identity.tagline', 'Tagline', 'Draws calm charts.'],
      ['works[atlas].highlights[1]', 'Highlights, line 2', 'Kept it going'],
    ] as const) {
      await pickInFrame(page, address);
      const editor = inPlaceEditor(page, label);
      await editor.getByRole('textbox', { name: label }).fill(text);
      await editor.getByRole('button', { name: 'Done' }).click();
      await expect(framePiece(page, address)).toHaveText(text);
    }
    await holds(page, '  tagline: Draws calm charts.\n');
    await holds(page, '[Shipped it, Kept it going]');
    await release();
    await page.reload();
    await grantFrame(page);
    await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
    await expect(framePiece(page, 'identity.tagline')).toHaveText('Draws calm charts.');
    await expect(framePiece(page, 'works[atlas].highlights[1]')).toHaveText('Kept it going');
  },
);

test(
  'a Done the store refuses puts the saved text back; one that fails to reach it keeps the new text, Not saved in the bar',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Refused');
    await page.route('**/api/studio/draft.save', (route) =>
      route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: false,
          error: { code: 'validation_failed', message: 'Refused.' },
        }),
      }),
    );
    await pickInFrame(page, 'identity.tagline');
    let editor = inPlaceEditor(page, 'Tagline');
    await editor.getByRole('textbox', { name: 'Tagline' }).fill('Draws refused maps.');
    await editor.getByRole('button', { name: 'Done' }).click();
    await expect(framePiece(page, 'identity.tagline')).toHaveText('Draws calm maps.');
    await page.unroute('**/api/studio/draft.save');
    await page.route('**/api/studio/draft.save', (route) => route.abort());
    await undo(page).click();
    await pickInFrame(page, 'identity.tagline');
    editor = inPlaceEditor(page, 'Tagline');
    await editor.getByRole('textbox', { name: 'Tagline' }).fill('Draws offline maps.');
    await editor.getByRole('button', { name: 'Done' }).click();
    await expect(saveState(page)).toContainText('Not saved');
    await expect(framePiece(page, 'identity.tagline')).toHaveText('Draws offline maps.');
  },
);

test(
  'a marked element whose text is split shows the cue, never a flattened guess',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Split');
    const frame = await grantFrame(page);
    await frame.evaluate(() => {
      for (const piece of document.querySelectorAll('[data-studio-field="identity.tagline"]')) {
        const text = piece.textContent ?? '';
        piece.innerHTML = `${text.slice(0, 5)}<b>${text.slice(5)}</b>`;
      }
    });
    await pickInFrame(page, 'identity.tagline');
    const editor = inPlaceEditor(page, 'Tagline');
    await editor.getByRole('textbox', { name: 'Tagline' }).fill('Draws calm charts.');
    await editor.getByRole('button', { name: 'Done' }).click();
    await expect(cue(page)).toBeVisible();
    // Nothing flattened: the split stays until the reload.
    expect(await frame.locator('[data-studio-field="identity.tagline"] b').count()).toBeGreaterThan(
      0,
    );
  },
);

test(
  'a Markdown field waits for the reload with the cue, and never shows its Markdown raw',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Wait');
    const release = await holdReloads(page);
    await pickInFrame(page, 'sections[about].body');
    const editor = inPlaceEditor(page, 'Body');
    const field = editor.getByRole('textbox', { name: 'Body' });
    await field.fill('Some *other* words.');
    await field.press('Control+Enter');
    await holds(page, 'Some *other* words.');
    await expect(cue(page)).toBeVisible();
    await expect(framePiece(page, 'sections[about].body')).not.toContainText('*');
    await expect(framePiece(page, 'sections[about].body')).toContainText('Some bold words.');
    await release();
    await expect(framePiece(page, 'sections[about].body')).toContainText('Some other words.');
  },
);

test("a list's move waits for the reload", { annotation: [STUDIO] }, async ({ page, app }) => {
  await open(page, app, 'Rowan Move');
  const release = await holdReloads(page);
  await openEntry(page, 'You');
  const links = listIn(page, 'Links');
  await links.getByRole('button', { name: 'Move Code down' }).click();
  await holds(page, '  - platform: website\n');
  // The frame still shows the links where they were.
  await expect(framePiece(page, 'links[0].label')).toHaveText('Code');
  await release();
  await expect(framePiece(page, 'links[0].label')).toHaveText('Notes');
});
