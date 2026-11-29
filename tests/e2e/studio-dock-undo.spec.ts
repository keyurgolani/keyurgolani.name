import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { command, seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import {
  checkedInTray,
  contentDrawer,
  listIn,
  openDockStudio,
  openEntry,
  openSection,
  openTray,
  optionsInTray,
  pickInTray,
  saveNow,
  saveState,
} from '../harness/studio-dock';
import { grantFrame, stage } from '../harness/studio-preview';

// One Undo across Look and Content (Studio v1.1, §5.4.3): the top bar's Undo and Redo, and
// Ctrl/Cmd+Z outside a field, walk this tab's steps in the order they happened, a pick in Look,
// a field left in Content, a list's add, remove or move, each step saved as autosave saves. A
// field's typing is the browser's to undo until the field is left. Another tab's version clears
// Undo, so it never writes an old text over theirs.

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

/** Opens the dock shell on a fresh draft, its frame ready. */
async function open(page: Page, app: Parameters<typeof seedDraft>[0], name: string) {
  const draft = await seedDraft(app, name, SITE, portfolio(name));
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDockStudio(page, app, secret.password);
  await grantFrame(page);
  await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
  return draft;
}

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

/** The saved draft's scheme and tagline, once the save state reads version `version`. */
async function savedAt(page: Page, version: number) {
  await expect(saveState(page)).toContainText(`Draft saved, version ${version}`);
  const draft = await working(page);
  return {
    scheme: /\n {2}colorScheme: ([^\n]+)\n/.exec(draft?.documents.site.sourceText ?? '')?.[1],
    tagline: /\n {2}tagline: ([^\n]+)\n/.exec(draft?.documents.portfolio.sourceText ?? '')?.[1],
  };
}

const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const redo = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true });

/** Two schemes other than the one checked, from the Colors tray. */
async function schemes(page: Page) {
  const colors = await openTray(page, 'Colors');
  const chosen = (await checkedInTray(colors))!;
  const [first, second] = (await optionsInTray(colors)).filter((value) => value !== chosen);
  return { colors, chosen, first: first!, second: second! };
}

/** You's Tagline, with the entry open. */
async function tagline(page: Page) {
  await openSection(page, 'Content');
  await openEntry(page, 'You');
  return contentDrawer(page).getByLabel('Tagline', { exact: true });
}

test(
  'one Undo walks Look and Content in the order they happened, each step saved',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan One Undo');
    const { colors, chosen, first, second } = await schemes(page);
    await pickInTray(colors, first);
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    await page.keyboard.press('Escape');
    const field = await tagline(page);
    await field.fill('Step two.');
    await saveNow(page);
    expect(await savedAt(page, draft.version + 2)).toEqual({ scheme: first, tagline: 'Step two.' });
    await openSection(page, 'Look');
    await pickInTray(await openTray(page, 'Colors'), second);
    expect(await savedAt(page, draft.version + 3)).toEqual({
      scheme: second,
      tagline: 'Step two.',
    });
    await page.keyboard.press('Escape');
    await undo(page).click();
    expect(await savedAt(page, draft.version + 4)).toEqual({ scheme: first, tagline: 'Step two.' });
    await undo(page).click();
    expect(await savedAt(page, draft.version + 5)).toEqual({
      scheme: first,
      tagline: 'Draws calm maps.',
    });
    await undo(page).click();
    expect(await savedAt(page, draft.version + 6)).toEqual({
      scheme: chosen,
      tagline: 'Draws calm maps.',
    });
    await expect(undo(page)).toBeDisabled();
  },
);

test('Redo walks them back the other way', { annotation: [STUDIO] }, async ({ page, app }) => {
  const draft = await open(page, app, 'Rowan Redo');
  const { colors, first } = await schemes(page);
  await pickInTray(colors, first);
  await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
  await page.keyboard.press('Escape');
  const field = await tagline(page);
  await field.fill('Step two.');
  await saveNow(page);
  await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 2}`);
  await undo(page).click();
  await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 3}`);
  await undo(page).click();
  await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 4}`);
  await redo(page).click();
  expect(await savedAt(page, draft.version + 5)).toEqual({
    scheme: first,
    tagline: 'Draws calm maps.',
  });
  await redo(page).click();
  expect(await savedAt(page, draft.version + 6)).toEqual({ scheme: first, tagline: 'Step two.' });
  await expect(redo(page)).toBeDisabled();
});

test(
  "inside a field the browser undoes the typing; Studio's Undo takes over once the field is left",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Field Undo');
    const { colors, first } = await schemes(page);
    await pickInTray(colors, first);
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    await page.keyboard.press('Escape');
    const field = await tagline(page);
    await field.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' More.');
    // Inside the field, Ctrl+Z is the browser's: Studio's Undo doesn't take the pick back.
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(600);
    expect(
      /\n {2}colorScheme: ([^\n]+)\n/.exec((await working(page))!.documents.site.sourceText)?.[1],
    ).toBe(first);
    // Left, the field's change is one step: Undo takes it back whole, the pick kept.
    await field.fill('Draws calm maps. More.');
    await field.press('Tab');
    expect(await savedAt(page, draft.version + 2)).toEqual({
      scheme: first,
      tagline: 'Draws calm maps. More.',
    });
    await undo(page).click();
    expect(await savedAt(page, draft.version + 3)).toEqual({
      scheme: first,
      tagline: 'Draws calm maps.',
    });
    await expect(field).toHaveValue('Draws calm maps.');
  },
);

test(
  "another tab's version clears Undo, so it never writes over theirs",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Their Version');
    const { colors, first } = await schemes(page);
    await pickInTray(colors, first);
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    await page.keyboard.press('Escape');
    await expect(undo(page)).toBeEnabled();
    // Another tab saves its own text over that version.
    const csrf = await page.evaluate(async () => {
      const response = await fetch('/api/studio/auth.session');
      return ((await response.json()) as { data: { csrfToken: string } }).data.csrfToken;
    });
    const mine = (await working(page))!;
    const saved = await command(page, csrf, 'draft.save', {
      draftId: (mine as unknown as { draftId: string }).draftId,
      expectedVersion: mine.version,
      documents: {
        site: { format: 'yaml', sourceText: mine.documents.site.sourceText },
        portfolio: {
          format: 'yaml',
          sourceText: mine.documents.portfolio.sourceText.replace(
            'Draws calm maps.',
            'Their tagline.',
          ),
        },
      },
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    // This tab's next save meets their version; using it lets this tab's text go, and Undo with it.
    const field = await tagline(page);
    await field.fill('Mine.');
    await saveNow(page);
    const panel = page.getByRole('region', {
      name: `Version ${draft.version + 2} was saved first`,
    });
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: `Use version ${draft.version + 2}` }).click();
    await expect(panel).toBeHidden();
    await expect(field).toHaveValue('Their tagline.');
    await expect(undo(page)).toBeDisabled();
  },
);

test(
  "a list's add, remove and move are one Undo step each, and Undo of a remove brings the item back where it was",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan List Undo');
    await openSection(page, 'Content');
    await openEntry(page, 'Off the page');
    const items = listIn(page, 'Items');
    const lines = () =>
      items
        .getByRole('textbox')
        .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
    await items.getByRole('button', { name: 'Move Bakes bread down' }).click();
    await items.getByRole('button', { name: 'Remove Climbs walls' }).click();
    await items.getByRole('button', { name: 'Add a line to Items' }).click();
    await expect.poll(lines).toEqual(['Bakes bread', '']);
    await undo(page).click();
    await expect.poll(lines).toEqual(['Bakes bread']);
    await undo(page).click();
    await expect.poll(lines).toEqual(['Climbs walls', 'Bakes bread']);
    await undo(page).click();
    await expect.poll(lines).toEqual(['Bakes bread', 'Climbs walls']);
    await expect(undo(page)).toBeDisabled();
    // Back to the text it started as, byte for byte, saved.
    await saveNow(page);
    await expect(saveState(page)).toContainText(/Draft saved, version \d+/);
    await expect
      .poll(async () => (await working(page))?.documents.portfolio.sourceText)
      .toBe(portfolio('Rowan List Undo'));
    expect((await working(page))!.version).toBeGreaterThan(draft.version);
  },
);
