import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import {
  checkedInTray,
  openDockStudio,
  openTray,
  optionsInTray,
  pickInTray,
  setting,
  status,
} from '../harness/studio-dock';
import { grantFrame } from '../harness/studio-preview';

// The dock shell on a phone (Studio v1.1, §5.1, §5.3.1, G7): the bar is the mark, the sections,
// Publish and More, the rest in More; Publish publishes from the phone; the dock is Roll and Looks
// then a scrolling row of settings; a tray is a bottom sheet; a phone on its side keeps the stage
// and the dock; Compare flips; Sign out is in More.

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

const more = (page: Page) => page.locator('details.studio-more');
const bar = (page: Page) => page.locator('header.studio-topbar');

async function open(
  page: Page,
  app: Parameters<typeof seedDraft>[0],
  name: string,
  size = { width: 390, height: 844 },
) {
  const draft = await seedDraft(app, name, SITE);
  await page.setViewportSize(size);
  await openDockStudio(page, app, secret.password);
  await grantFrame(page);
  return draft;
}

test(
  'the phone bar is the mark, Look Content History, Publish and More; More holds Undo, Redo, the widths, the save state and Sign out',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Phone');
    await expect(bar(page).locator('[data-slot]')).toHaveCount(4);
    await expect(bar(page).getByRole('navigation', { name: 'Studio sections' })).toBeVisible();
    await expect(bar(page).locator('[data-slot="publish"] button')).toBeVisible();
    await expect(bar(page).getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0);
    await expect(bar(page).getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
    // No sideways scroll on the bar.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await more(page).locator('summary').click();
    const menu = more(page);
    for (const name of ['Undo', 'Redo', 'Sign out']) {
      await expect(menu.getByRole('button', { name, exact: true })).toBeVisible();
    }
    await expect(
      menu
        .getByRole('radiogroup', { name: 'Device width' })
        .or(menu.getByRole('group', { name: 'Device width' })),
    ).toBeVisible();
    await expect(menu.locator('.studio-save-state')).toBeAttached();
  },
);

test('Publish is on the phone and publishes', { annotation: [STUDIO] }, async ({ page, app }) => {
  const draft = await open(page, app, 'Rowan Phone Publish');
  await page.locator('[data-slot="publish"] button').click();
  const dialog = page.getByRole('dialog', { name: `Publish draft ${draft.version}?` });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /^Publish (?:revision|draft) \d+$/ }).click();
  await expect(status(page)).toHaveText(
    /^Published: the store made revision rev_[0-9a-f]{12} live\./,
  );
});

test(
  "the dock is Roll and Looks, then the five settings in rows (the coordinator, 2026-11-30: never a sideways strip); a setting's tray is a bottom sheet with Close",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Phone Dock');
    const settings = page.getByRole('group', { name: 'Settings' });
    // No scroll region, so no Tab stop of its own.
    await expect(settings).not.toHaveAttribute('tabindex');
    const scrolls = await settings.evaluate((element) => element.scrollWidth > element.clientWidth);
    expect(scrolls).toBe(false);
    const rollBox = (await page.getByRole('button', { name: 'Roll', exact: true }).boundingBox())!;
    expect(rollBox.height).toBeGreaterThanOrEqual(44);
    const colors = await openTray(page, 'Colors');
    const box = (await colors.boundingBox())!;
    expect(Math.round(box.x + box.width)).toBeGreaterThanOrEqual(388);
    expect(box.x).toBeLessThanOrEqual(2);
    expect(Math.round(box.y + box.height)).toBeGreaterThanOrEqual(842);
    await colors.getByRole('button', { name: 'Close' }).click();
    await expect(colors).toBeHidden();
    await expect(setting(page, 'Colors')).toBeFocused();
  },
);

test(
  'a phone on its side, at 844x390, keeps the stage and the dock and shows a whole option in an open tray',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Side', { width: 844, height: 390 });
    await expect(page.locator('.studio-dock-shell__stage')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Look' })).toBeVisible();
    const layout = await openTray(page, 'Layout');
    const whole = await layout.locator('label[data-option]').evaluateAll((labels) =>
      labels.some((label) => {
        const box = label.getBoundingClientRect();
        return (
          box.height > 0 &&
          box.top >= 0 &&
          box.bottom <= innerHeight + 1 &&
          box.left >= 0 &&
          box.right <= innerWidth + 1
        );
      }),
    );
    expect(whole).toBe(true);
  },
);

test(
  'Compare on a phone flips between A and B, from the Layout sheet',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Flip');
    const layout = await openTray(page, 'Layout');
    await layout.getByRole('button', { name: 'Compare', exact: true }).click();
    const flip = page.locator('.studio-compare--flip');
    await expect(flip).toBeVisible();
    await flip.locator('label[data-option="a"]').click();
    await expect(flip.getByRole('radio', { name: 'A, pinned' })).toBeChecked();
    await page.getByRole('button', { name: /^Stop comparing/ }).click();
    await expect(flip).toHaveCount(0);
  },
);

test(
  'Sign out from More works with script, and without script the phone bar still posts its form',
  { annotation: [STUDIO] },
  async ({ page, app, browser }) => {
    await open(page, app, 'Rowan Phone Out');
    const context = await browser.newContext({
      javaScriptEnabled: false,
      baseURL: app.origin,
      viewport: { width: 390, height: 844 },
      storageState: await page.context().storageState(),
    });
    try {
      const bare = await context.newPage();
      await bare.goto('/studio');
      await bare.getByRole('button', { name: 'Sign out', exact: true }).click();
      await expect(bare).toHaveURL(/\/studio\/sign-in\?state=signed_out/);
    } finally {
      await context.close();
    }
    await openDockStudio(page, app, secret.password);
    await more(page).locator('summary').click();
    await more(page).getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL(/\/studio\/sign-in\?state=signed_out/);
  },
);

test(
  'a tray on a phone has its search, as on a desktop (§5.3.2, G7): Layout, Colors, Fonts and Style',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Phone Search');
    for (const name of ['Layout', 'Colors', 'Fonts', 'Style'] as const) {
      const tray = await openTray(page, name);
      const search = tray.getByRole('searchbox');
      await expect(search, name).toBeVisible();
      await expect(search, name).toHaveAttribute('placeholder', /^Search all \d+$/);
      const box = (await search.boundingBox())!;
      expect(box.width, name).toBeGreaterThan(200);
      await page.keyboard.press('Escape');
    }
  },
);

test(
  'the Page switch is in More only on a phone; on a desktop it sits over the frame alone',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Page Switch', { width: 1440, height: 900 });
    await expect(page.getByRole('radiogroup', { name: 'Page', includeHidden: true })).toHaveCount(
      1,
    );
    await expect(
      more(page).getByRole('radiogroup', { name: 'Page', includeHidden: true }),
    ).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await more(page).locator('summary').click();
    await expect(more(page).getByRole('radiogroup', { name: 'Page' })).toBeVisible();
  },
);

test(
  "on a phone a failed save keeps Not saved · Retry in the bar while it holds, and Retry there saves it (the review's M13)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Phone Fails');
    const saves = ['**/api/studio/draft.applyEdits**', '**/api/studio/draft.save**'];
    for (const at of saves) await page.route(at, (route) => route.abort());
    const colors = await openTray(page, 'Colors');
    const chosen = await checkedInTray(colors);
    const other = (await optionsInTray(colors)).find((value) => value !== chosen)!;
    await pickInTray(colors, other);
    await page.keyboard.press('Escape');
    const slot = bar(page).locator('[data-slot="save"]');
    await expect(slot).toContainText('Not saved', { timeout: 15_000 });
    await expect(slot.getByRole('button', { name: /Retry/ })).toBeVisible();
    // Shown once: the alert box, with no toast over it saying it again (the status region still
    // announces it, for a reader alone), and one full stop.
    await expect(
      page.locator('.studio-alert').filter({ hasText: "Couldn't reach the server" }),
    ).toBeVisible();
    const toast = page.locator('.studio-status-region__line--alert > span');
    await expect(toast).toContainText(/^Not saved: Couldn't reach the server\./);
    expect((await toast.boundingBox())!.width).toBeLessThanOrEqual(1);
    expect(await page.locator('body').innerText()).not.toContain('browser..');
    expect(await toast.textContent()).not.toContain('..');
    for (const at of saves) await page.unroute(at);
    await slot.getByRole('button', { name: /Retry/ }).click();
    // Saved, the state goes back under More, and the bar to its four slots.
    await expect(bar(page).locator('[data-slot="save"]')).toHaveCount(0, { timeout: 15_000 });
    await expect(bar(page).locator('[data-slot]')).toHaveCount(4);
    // And Retry saved it. The slot leaves the bar as the state leaves Not saved, with Retry's write
    // still on its way, so the test waits for the version it saved as. A test that ended there left
    // the write to land in the next test's seed, which failed draft_conflict (PR #337's run
    // 50578113542).
    await expect(status(page)).toHaveText(`Draft saved, version ${draft.version + 1}.`, {
      timeout: 15_000,
    });
  },
);

test(
  'on a phone the five settings wrap into rows, each wholly in view with its value whole, no sideways scroll, and the frame keeps most of the screen (Phase 4, B2: the focus perimeter cell)',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Rows', { width: 390, height: 844 });
    const strip = page.getByRole('group', { name: 'Settings' });
    await expect(strip).toBeVisible();
    const sideways = await strip.evaluate(
      (element) => element.scrollWidth > element.clientWidth + 1,
    );
    expect(sideways, 'the settings scroll sideways').toBe(false);
    const viewport = page.viewportSize()!;
    for (const setting of await strip.locator('.studio-dock__setting').all()) {
      const box = (await setting.boundingBox())!;
      expect(box.x, 'a setting past the left edge').toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, 'a setting past the right edge').toBeLessThanOrEqual(
        viewport.width,
      );
      // Its value is whole: no ellipsis cuts it.
      const cut = await setting
        .locator('.studio-dock__value')
        .evaluate((element) => element.scrollWidth > element.clientWidth + 1);
      expect(cut, 'a value cut short').toBe(false);
    }
    // The frame keeps most of the screen: 550 of 844 px at 390 with the settings in rows (648 with
    // the old sideways strip).
    const frame = (await page.locator('iframe.preview-surface__frame').boundingBox())!;
    expect(frame.height, 'the frame keeps its room').toBeGreaterThan(viewport.height * 0.6);
  },
);

for (const size of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
]) {
  test(
    `on a phone More opens over Content's sheet, so every item in it takes a tap with the drawer open, at ${size.width}x${size.height} (B4a: found reaching Edit as file from Content)`,
    { annotation: [STUDIO] },
    async ({ page, app }) => {
      await open(page, app, 'Rowan Over', size);
      await page.evaluate(() => {
        window.location.hash = 'content';
      });
      await expect(page.locator('aside.studio-drawer')).toBeVisible();
      await more(page).locator(':scope > summary').click();
      await expect(more(page)).toHaveAttribute('open', '');
      const items = more(page).locator('.studio-more__list').locator('button, a, summary');
      expect(await items.count()).toBeGreaterThan(0);
      for (const item of await items.all()) {
        // Undo and Redo with nothing to undo can't act, so they take no tap to test.
        if (!(await item.isVisible()) || (await item.isDisabled())) continue;
        // A trial click acts on nothing, but fails if the drawer is what a tap would reach.
        await item.click({ trial: true, timeout: 3000 });
      }
    },
  );
}
