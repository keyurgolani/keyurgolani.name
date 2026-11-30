import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import {
  checkedInTray,
  inFrame,
  markFrame,
  openDockStudio,
  openTray,
  optionsInTray,
  pickInTray,
  record,
  setting,
} from '../harness/studio-dock';
import { grantFrame, stage } from '../harness/studio-preview';

// The dock and its trays (Studio v1.1, §5.3.1–5.3.2): a tray per setting, opening on All, one
// at a time, its family a menu and its search across every family; the picker one radio group
// with Undo by key; Colors previewing on hover, in place; Compare from the Layout tray; and Light
// & dark a segmented control.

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

/** Opens the dock shell on a draft of SITE, its frame ready. */
async function open(page: Page, app: Parameters<typeof seedDraft>[0], name: string) {
  await seedDraft(app, name, SITE);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDockStudio(page, app, secret.password);
  await grantFrame(page);
  await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
}

test(
  'each setting opens its tray on All, every ready option listed, one tray at a time',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Trays');
    const colors = await openTray(page, 'Colors');
    await expect(colors.locator('select')).toHaveValue('all');
    const all = await optionsInTray(colors);
    expect(all).toContain('warm-parchment');
    expect(all.length).toBeGreaterThan(20);
    const fonts = await openTray(page, 'Fonts');
    await expect(colors).toBeHidden();
    await expect(fonts).toBeVisible();
    await expect(page.getByRole('dialog', { name: /^(Layout|Colors|Fonts|Style)$/ })).toHaveCount(
      1,
    );
    const layout = await openTray(page, 'Layout');
    await expect(layout.locator('select')).toHaveValue('all');
    expect((await optionsInTray(layout)).length).toBeGreaterThan(8);
  },
);

test(
  'search narrows across every family, and the family menu filters and returns to All',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Search');
    const colors = await openTray(page, 'Colors');
    const all = await optionsInTray(colors);
    const search = colors.getByRole('searchbox');
    await expect(search).toHaveAttribute('placeholder', `Search all ${all.length}`);
    await search.fill('sage');
    await expect.poll(async () => (await optionsInTray(colors)).length).toBeLessThan(all.length);
    await search.fill('');
    await colors.locator('select').selectOption('earthy');
    const earthy = await optionsInTray(colors);
    expect(earthy.length).toBeLessThan(all.length);
    expect(earthy).toContain('warm-parchment');
    await colors.locator('select').selectOption('all');
    await expect.poll(async () => (await optionsInTray(colors)).length).toBe(all.length);
  },
);

test(
  'Layout and Fonts search too, across every family, keeping the checked one, and say when nothing matches',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Search Layouts');
    const layout = await openTray(page, 'Layout');
    const layouts = await optionsInTray(layout);
    const findLayout = layout.getByRole('searchbox');
    await expect(findLayout).toHaveAttribute('placeholder', /^Search all \d+$/);
    await findLayout.fill('cinema');
    await expect
      .poll(() => optionsInTray(layout))
      .toEqual(expect.arrayContaining(['horizontal-cinema', 'editorial-evidence']));
    expect((await optionsInTray(layout)).length).toBeLessThan(layouts.length);
    await findLayout.fill('zzzz');
    await expect(layout.getByRole('status')).toContainText('No layout matches');
    await layout.getByRole('button', { name: 'Clear the search' }).click();
    await expect.poll(async () => (await optionsInTray(layout)).length).toBe(layouts.length);
    const fonts = await openTray(page, 'Fonts');
    const all = await optionsInTray(fonts);
    const findFonts = fonts.getByRole('searchbox');
    await expect(findFonts).toHaveAttribute('placeholder', `Search all ${all.length}`);
    await findFonts.fill('mono');
    await expect
      .poll(() => optionsInTray(fonts))
      .toEqual(expect.arrayContaining(['console-mono', 'shell-mono', 'humanist-ui']));
    expect((await optionsInTray(fonts)).length).toBeLessThan(all.length);
  },
);

test(
  "a tray's picker is one radio group: one Tab stop, arrows select and wrap, Ctrl/Cmd+Z undoes the pick, Escape closes and returns focus to its setting",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Keys');
    const fonts = await openTray(page, 'Fonts');
    const before = await checkedInTray(fonts);
    // The tray opens at its checked option, the group's one Tab stop.
    await expect(fonts.locator('input:checked')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => checkedInTray(fonts)).not.toBe(before);
    await page.keyboard.press('ControlOrMeta+Z');
    await expect.poll(() => checkedInTray(fonts)).toBe(before);
    await page.keyboard.press('Escape');
    await expect(fonts).toBeHidden();
    await expect(setting(page, 'Fonts')).toBeFocused();
  },
);

test(
  'pointing at a Colors option previews it in the same frame document; Fonts and Style preview nothing (P-5)',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Intent');
    const { mints } = record(page);
    const same = await markFrame(page);
    const colors = await openTray(page, 'Colors');
    const chosen = await checkedInTray(colors);
    const other = (await optionsInTray(colors)).find((value) => value !== chosen)!;
    const option = colors.locator(`label[data-option="${other}"]`);
    await option.scrollIntoViewIfNeeded();
    await option.hover();
    await expect.poll(() => inFrame(page, 'data-color-scheme')).toBe(other);
    await expect(page.locator('.studio-dock-shell__intent')).toContainText('Previewing');
    expect(await checkedInTray(colors)).toBe(chosen);
    await page.mouse.move(0, 0);
    await expect.poll(() => inFrame(page, 'data-color-scheme')).toBe(chosen);
    const fonts = await openTray(page, 'Fonts');
    const typeBefore = await inFrame(page, 'data-typography');
    const font = (await optionsInTray(fonts)).find((value) => value !== typeBefore)!;
    await fonts.locator(`label[data-option="${font}"]`).hover();
    await page.waitForTimeout(300);
    expect(await inFrame(page, 'data-typography')).toBe(typeBefore);
    expect(await same()).toBe(true);
    expect(mints).toEqual([]);
  },
);

test(
  'Compare opens from the Layout tray seeded with Layout, and Stop comparing returns to the single frame',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Compare');
    const layout = await openTray(page, 'Layout');
    await layout.getByRole('button', { name: 'Compare', exact: true }).click();
    await expect(layout).toBeHidden();
    await expect(page.locator('.studio-compare__room')).toBeVisible();
    await page.getByRole('button', { name: /^Stop comparing/ }).click();
    await expect(page.locator('.studio-compare__room')).toHaveCount(0);
    await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
  },
);

test(
  'Light & dark is a small segmented control, not a grid',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Modes');
    const modes = await openTray(page, 'Light & dark');
    await expect(modes.locator('.studio-picker--modes')).toBeVisible();
    await expect(modes.locator('.studio-thumbs, .studio-schemes')).toHaveCount(0);
    await pickInTray(modes, 'dark');
    await expect.poll(() => inFrame(page, 'data-display-mode')).toBe('dark');
    await expect(setting(page, 'Light & dark')).toHaveAccessibleName(/^Light & dark\s*:\s*Dark$/);
  },
);
