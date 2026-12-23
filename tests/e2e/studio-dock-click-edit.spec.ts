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
import { axeFor } from '../quality/lib/axe';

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
    // The editor, which no quality state's query opens, under axe (Phase 4, B2).
    expect((await axeFor(page).include('.studio-inplace').analyze()).violations).toEqual([]);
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
    for (let step = 0; step < 120 && at !== 'identity.tagline'; step += 1) {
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

// ------------------------------------------- the piece picked, and the page's own controls (I1, I2, M11)

test(
  "a click on a field the page shows more than once outlines the copy clicked, and the editor sits beside it (the review's I1)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Copies');
    const frame = page.frameLocator('iframe.preview-surface__frame');
    const copies = frame.locator('[data-studio-field="sections[contact].title"]');
    expect(await copies.count()).toBeGreaterThan(1);
    const head = frame.locator('.ee-band__head [data-studio-field="sections[contact].title"]');
    await head.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await pickInFrame(page, head);
    const editor = page.locator('.studio-inplace');
    await expect(editor).toBeVisible();
    // The outline sits on the copy clicked: never the first copy, near the frame's top.
    await expect
      .poll(async () => {
        const [box, piece] = [await outline(page).boundingBox(), await head.boundingBox()];
        return box && piece ? Math.abs(box.y - piece.y) + Math.abs(box.x - piece.x) : 1e9;
      })
      .toBeLessThan(12);
    const [box, piece] = [(await editor.boundingBox())!, (await head.boundingBox())!];
    expect(Math.abs(box.y - (piece.y + piece.height))).toBeLessThan(piece.height + 24);
  },
);

test(
  "by keyboard, Escape on a later copy brings focus back to that copy; the running head the page copies at runtime is no stop (the review's I1)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Copy Keys');
    const frame = await grantFrame(page);
    const head = frame.locator('.ee-band__head [data-studio-field="sections[contact].title"]');
    await head.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    // The running head names the band now, as a copy made at runtime: no stop of the frame's.
    const running = frame.locator('[data-studio-copy]');
    await expect(running).toHaveAttribute('data-studio-field', 'sections[contact].title');
    await expect(running).not.toHaveAttribute('tabindex', /.*/);
    await head.focus();
    await expect(status(page)).toContainText(/Title\. Press Enter to edit\./);
    await page.keyboard.press('Enter');
    const editor = page.locator('.studio-inplace');
    await expect(editor.getByRole('textbox')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect
      .poll(() => frame.evaluate(() => Boolean(document.activeElement?.closest('.ee-band__head'))))
      .toBe(true);
  },
);

/** Marks the frame's document, so a test knows when a reload replaced it. */
const markDocument = async (page: Page) =>
  (await grantFrame(page)).evaluate(() => {
    (window as unknown as { kept?: boolean }).kept = true;
  });
/** Whether the frame shows a new document since markDocument. */
const reloaded = async (page: Page) =>
  (await grantFrame(page)).evaluate(() => !(window as unknown as { kept?: boolean }).kept);

test(
  "by keyboard, Done on a later copy of a field brings focus back to that copy once the frame reloads (the fix-pass check's N1, F2)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Copy Done');
    const head = (await grantFrame(page)).locator(
      '.ee-band__head [data-studio-field="sections[contact].title"]',
    );
    await head.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await head.focus();
    await page.keyboard.press('Enter');
    const editor = page.locator('.studio-inplace');
    await expect(editor.getByRole('textbox')).toBeFocused();
    await markDocument(page);
    await page.keyboard.press('End');
    await page.keyboard.type(' us');
    await page.keyboard.press('Enter');
    await holds(page, '    title: Contact us\n');
    await expect.poll(() => reloaded(page), { timeout: 15_000 }).toBe(true);
    await expect
      .poll(async () =>
        (await grantFrame(page)).evaluate(() => {
          const at = document.activeElement;
          return at?.closest('.ee-band__head') ? at.getAttribute('data-studio-field') : at?.tagName;
        }),
      )
      .toBe('sections[contact].title');
  },
);

test(
  "a reload while the editor is open on a later copy of a field leaves the editor and the outline at that copy (the fix-pass check's N1, F10)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Window');
    await markDocument(page);
    const release = await holdReloads(page);
    // A Done whose save reloads the frame, held until the next editor is open.
    await pickInFrame(page, 'identity.tagline');
    const first = page.locator('.studio-inplace').getByRole('textbox');
    await first.fill('Draws calm charts.');
    await first.press('Enter');
    await expect(page.locator('.studio-inplace')).toHaveCount(0);
    const frame = page.frameLocator('iframe.preview-surface__frame');
    const head = frame.locator('.ee-band__head [data-studio-field="sections[contact].title"]');
    await head.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await pickInFrame(page, head);
    const editor = page.locator('.studio-inplace');
    await expect(editor).toBeVisible();
    await release();
    await expect.poll(() => reloaded(page), { timeout: 15_000 }).toBe(true);
    await expect(editor).toBeVisible();
    // Still beside the band head, and outlined there.
    const near = async (box: { y: number; height: number } | null) => {
      const piece = await head.boundingBox();
      return box && piece ? Math.abs(box.y - (piece.y + piece.height)) : 1e9;
    };
    await expect.poll(async () => near(await editor.boundingBox())).toBeLessThan(24);
    await expect
      .poll(async () => {
        const [box, piece] = [await outline(page).boundingBox(), await head.boundingBox()];
        return box && piece ? Math.abs(box.y - piece.y) : 1e9;
      })
      .toBeLessThan(4);
  },
);

test(
  "the wait for the frame's reload counts a read the reload cuts off as not yet (PR #297's CI run 51453790799, the F10 check above)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Read Race');
    // Reads back to back while the frame reloads, so a read is on its way as the old
    // document goes, as one was on CI's busy runner.
    for (let round = 0; round < 10; round += 1) {
      await markDocument(page);
      await (
        await grantFrame(page)
      ).evaluate(() => {
        setTimeout(() => location.reload(), 0);
      });
      await expect.poll(() => reloaded(page), { intervals: [0], timeout: 15_000 }).toBe(true);
      await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
    }
  },
);

test(
  "the wait for the frame's reload still fails on a frame that never reloads, and on a read that fails for any other reason",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Read Guard');
    await markDocument(page);
    const outcome = await expect
      .poll(() => reloaded(page), { timeout: 2_000 })
      .toBe(true)
      .then(
        () => 'reloaded',
        (error: Error) => error.message,
      );
    expect(outcome).toMatch(/2000ms/);
    await (
      await grantFrame(page)
    ).evaluate(() => {
      Object.defineProperty(window, 'kept', {
        get: () => {
          throw new Error('a read that no reload cut off');
        },
      });
    });
    await expect(reloaded(page)).rejects.toThrow('a read that no reload cut off');
  },
);

test(
  "by keyboard a section is a stop too: it says its name, and Enter opens it in the drawer (the review's M11)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Section Keys');
    const frame = await grantFrame(page);
    const section = () =>
      frame.evaluate(() => {
        const at = document.activeElement;
        return at?.hasAttribute('data-studio-field') ? null : at?.getAttribute('data-section-id');
      });
    // A piece of About's, then the arrows back to the section's own stop.
    await frame.locator('[data-section-id="about"] [data-studio-field]').first().focus();
    for (let step = 0; step < 6 && (await section()) !== 'about'; step += 1) {
      await page.keyboard.press('ArrowUp');
    }
    expect(await section()).toBe('about');
    await expect(status(page)).toContainText('About. Press Enter to open it.');
    await page.keyboard.press('Enter');
    await expect(contentDrawer(page).locator('.studio-drawer__title')).toContainText('About');
    await expect(page.locator('.studio-inplace')).toHaveCount(0);
  },
);

test(
  "on a phone a tap on a folded band's own line opens the fold, and a skill in it then edits in place (the review's I2)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const name = 'Rowan Fold';
    const text = portfolio(name)
      .replace(
        'works:\n',
        'practice:\n  skills:\n    - name: Mapping\n      items: [Charts, Tides]\nworks:\n',
      )
      .replace(
        '  - kind: contact\n',
        '  - kind: practice\n    id: skills\n    title: Skills\n    part: skills\n  - kind: contact\n',
      );
    await seedDraft(app, name, SITE, text);
    await page.setViewportSize({ width: 390, height: 844 });
    await openDockStudio(page, app, secret.password, '#content');
    await grantFrame(page);
    await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
    const frame = page.frameLocator('iframe.preview-surface__frame');
    const fold = frame.locator('[data-section-id="skills"] details.ee-band__fold');
    await expect(fold).toHaveCount(1);
    expect(await fold.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(false);
    const summary = fold.locator('summary');
    // At the frame's top, above the drawer's sheet.
    await summary.evaluate((element) => element.scrollIntoView({ block: 'start' }));
    await pickInFrame(page, summary);
    await expect
      .poll(() => fold.evaluate((element) => (element as HTMLDetailsElement).open))
      .toBe(true);
    // The fold is the page's: no entry opened for it.
    await expect(
      contentDrawer(page).locator('.studio-drawer__title', { hasText: 'Skills' }),
    ).toHaveCount(0);
    const skill = framePiece(page, 'practice.skills[0].name');
    await skill.evaluate((element) => element.scrollIntoView({ block: 'start' }));
    await pickInFrame(page, skill);
    const sheet = page.locator('dialog.studio-inplace--sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('textbox')).toHaveValue('Mapping');
    await sheet.getByRole('textbox').fill('Charting');
    await sheet.getByRole('button', { name: 'Done' }).click();
    await holds(page, '    - name: Charting\n');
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
      // The sheet, under axe (Phase 4, B2).
      expect(
        (await axeFor(page).include('dialog.studio-inplace--sheet').analyze()).violations,
      ).toEqual([]);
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

// ------------------------------------------------- the text moving under an open editor (C1, M3)

/** What Done says when the text under the editor moved: nothing is written, and the text stays. */
const MOVED =
  'This changed while you were editing, so it isn\u2019t saved. Copy your text, then pick it again.';

test(
  "a move in the drawer while the editor is open: Done writes nothing into the link now at that place, says so, and keeps what's typed",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Moved');
    await pickInFrame(page, 'links[0].label');
    const editor = inPlaceEditor(page, 'Label · Code');
    const field = editor.getByRole('textbox', { name: 'Label · Code' });
    await field.fill('Source');
    await openEntry(page, 'You');
    await listIn(page, 'Links').getByRole('button', { name: 'Move Code down' }).click();
    await holds(page, 'links:\n  - platform: website\n');
    await editor.getByRole('button', { name: 'Done' }).click();
    await expect(editor.getByRole('alert')).toHaveText(MOVED);
    await expect(field).toHaveValue('Source');
    const text = (await workingPortfolio(page)) ?? '';
    expect(text).not.toContain('Source');
    expect(text).toContain('    label: Notes\n');
    expect(text).toContain('    label: Code\n');
  },
);

test(
  'an Undo of a list step while the editor is open: Done refuses the same way, the text kept',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Undone');
    await openEntry(page, 'You');
    await listIn(page, 'Links').getByRole('button', { name: 'Move Code down' }).click();
    await holds(page, 'links:\n  - platform: website\n');
    await expect(framePiece(page, 'links[0].label')).toHaveText('Notes');
    await pickInFrame(page, 'links[0].label');
    const editor = inPlaceEditor(page, 'Label · Notes');
    const field = editor.getByRole('textbox', { name: 'Label · Notes' });
    await field.fill('Source');
    await undo(page).click();
    await holds(page, 'links:\n  - platform: github\n');
    await editor.getByRole('button', { name: 'Done' }).click();
    await expect(editor.getByRole('alert')).toHaveText(MOVED);
    await expect(field).toHaveValue('Source');
    expect((await workingPortfolio(page)) ?? '').not.toContain('Source');
  },
);

test(
  "a work's title after the works are reordered under the editor: Done writes into that work, by its id",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Reorder');
    await pickInFrame(page, 'works[atlas].title');
    const editor = page.locator('.studio-inplace');
    const field = editor.getByRole('textbox');
    await expect(field).toHaveValue('Atlas');
    await field.fill('Atlas Two');
    await openEntry(page, 'Works');
    await listIn(page, 'Works').getByRole('button', { name: 'Move Atlas down' }).click();
    await holds(page, 'works:\n  - id: beacon\n');
    await editor.getByRole('button', { name: 'Done' }).click();
    await expect(editor).toHaveCount(0);
    await holds(page, 'title: Atlas Two');
    const text = (await workingPortfolio(page)) ?? '';
    expect(text).toMatch(/- id: beacon\n {4}title: Beacon\n/);
    expect(text).toMatch(/- id: atlas\n {4}# The flagship\.\n {4}title: Atlas Two\n/);
  },
);

test(
  "a second pick while the editor holds typed text commits it first, then opens the new piece's editor",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Second');
    await pickInFrame(page, 'identity.tagline');
    const first = inPlaceEditor(page, 'Tagline');
    await first.getByRole('textbox', { name: 'Tagline' }).fill('Draws calm charts.');
    await pickInFrame(page, 'sections[about].title');
    await holds(page, '  tagline: Draws calm charts.\n');
    const next = page.locator('.studio-inplace');
    await expect(next).toHaveCount(1);
    await expect(next.getByRole('textbox')).toHaveValue('About');
    await expect(next.getByRole('textbox')).toBeFocused();
  },
);

test(
  'the desktop editor goes with its piece as the frame scrolls',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Scrolls');
    const piece = framePiece(page, 'sections[about].title');
    await piece.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await pickInFrame(page, 'sections[about].title');
    const editor = page.locator('.studio-inplace');
    await expect(editor).toBeVisible();
    const before = { piece: (await piece.boundingBox())!, editor: (await editor.boundingBox())! };
    const frame = await grantFrame(page);
    await frame.evaluate(() => window.scrollBy(0, 80));
    await expect.poll(async () => (await piece.boundingBox())!.y).toBeLessThan(before.piece.y - 10);
    const moved = before.piece.y - (await piece.boundingBox())!.y;
    await expect
      .poll(async () => Math.abs(before.editor.y - (await editor.boundingBox())!.y - moved))
      .toBeLessThan(2);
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
    // The blur's save, which the test waits for rather than ending with it on its way.
    await holds(page, '  tagline: Draws the coast.\n');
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
  "a Done whose save fails in the store keeps the new text shown, Not saved in the bar: only a conflict or the findings put the saved text back (the review's M1)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Storage');
    await page.route('**/api/studio/draft.save', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: false,
          error: { code: 'storage_unavailable', message: 'Unavailable.' },
        }),
      }),
    );
    await pickInFrame(page, 'identity.tagline');
    const editor = inPlaceEditor(page, 'Tagline');
    await editor.getByRole('textbox', { name: 'Tagline' }).fill('Draws kept maps.');
    await editor.getByRole('button', { name: 'Done' }).click();
    await expect(saveState(page)).toContainText('Not saved');
    await expect(framePiece(page, 'identity.tagline')).toHaveText('Draws kept maps.');
  },
);

test(
  "text the composition derives from the value (a sentence's full stop) waits for the reload with the cue, never showing what the reload changes (the review's I3)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const name = 'Rowan Derived';
    const text = portfolio(name)
      .replace(
        'contact:\n',
        "evidence:\n  - id: grant\n    type: award\n    title: Coast Grant\n    organization: Acme Inc.\n    receivedAt: '2023'\ncontact:\n",
      )
      .replace(
        '  - kind: contact\n',
        '  - kind: evidence\n    id: grants\n    title: Grants\n    items: [grant]\n  - kind: contact\n',
      );
    await seedDraft(app, name, SITE, text);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password, '#content');
    await grantFrame(page);
    await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
    const piece = framePiece(page, 'evidence[grant].organization');
    await expect(piece).toHaveText('Acme Inc.');
    const release = await holdReloads(page);
    await pickInFrame(page, 'evidence[grant].organization');
    const editor = page.locator('.studio-inplace');
    await editor.getByRole('textbox').fill('Globex');
    await editor.getByRole('textbox').press('Enter');
    await holds(page, '    organization: Globex\n');
    await expect(cue(page)).toBeVisible();
    await expect(piece).toHaveText('Acme Inc.');
    await release();
    await expect(piece).toHaveText('Globex.');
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
