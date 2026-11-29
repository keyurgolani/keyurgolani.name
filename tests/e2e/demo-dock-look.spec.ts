import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { openDemoDock, openMore, query, SAMPLE_HOSTS } from '../harness/demo-dock';
import { DEMO_APP } from '../harness/profile-matrix';
import { checkedInTray, openTray, optionsInTray, pickInTray, status } from '../harness/studio-dock';

// Demo's Look in the dock shell (Studio v1.1, §5.7): the owner's dock over Demo's own catalog,
// trays opening on All, Looks and Roll over Demo's looks and modes, locks kept under Demo's own
// key, which Reset demo clears, the URL following every change, and Compare from Layout.

const DEMO = { type: 'profile', description: 'demo' };
const STUDIO = { type: 'route', description: '/studio' };

test.use({ appOptions: DEMO_APP, blockedHosts: SAMPLE_HOSTS });

const lock = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Settings' }).getByRole('button', { name: `Lock ${name}` });

async function open(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDemoDock(page);
}

test(
  'each tray opens on All, and a pick moves the URL and the frame',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page);
    const colors = await openTray(page, 'Colors');
    await expect(colors.locator('select')).toHaveValue('all');
    const chosen = await checkedInTray(colors);
    const other = (await optionsInTray(colors)).find((value) => value !== chosen)!;
    const frame = page.locator('iframe').first();
    await expect(frame).toBeAttached();
    await pickInTray(colors, other);
    await expect.poll(() => query(page).scheme).toBe(other);
    expect(query(page).shell).toBe('dock');
    await expect(status(page)).toContainText(/is now/);
    const layout = await openTray(page, 'Layout');
    await expect(layout.locator('select')).toHaveValue('all');
  },
);

test(
  'Looks lists the offered looks and applies one, keeping locks',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page);
    const typeBefore = query(page).type;
    await lock(page, 'Fonts').click();
    await page.getByRole('button', { name: 'Looks', exact: true }).click();
    const looks = page.getByRole('dialog', { name: 'Looks' });
    const cards = looks.locator('.studio-look__name');
    await expect(cards.first()).toHaveText('Your look');
    expect(await cards.count()).toBeGreaterThanOrEqual(4);
    const name = (await cards.nth(1).textContent())!;
    await looks.getByRole('button', { name, exact: true }).click();
    await expect(status(page)).toContainText(`${name} applied.`);
    await expect.poll(() => query(page).type).toBe(typeBefore);
  },
);

test(
  "Roll keeps Demo's locks and the URL follows it; Reset demo clears them",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page);
    const before = query(page);
    await lock(page, 'Layout').click();
    await expect(lock(page, 'Layout')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Roll', exact: true }).click();
    await expect(status(page)).toContainText(/^Rolled: /);
    const rolled = query(page);
    expect(rolled.variant ?? null).toBe(before.variant ?? null);
    expect(rolled).not.toEqual(before);
    // Demo's locks, kept under its own key, survive a reload.
    expect(await page.evaluate(() => localStorage.getItem('portfolio-demo:v1:locks'))).toBe(
      '["variant"]',
    );
    await page.reload();
    await expect(lock(page, 'Layout')).toHaveAttribute('aria-pressed', 'true');
    // Reset demo clears them with the rest.
    const more = await openMore(page);
    await more.getByRole('button', { name: 'Reset demo', exact: true }).click();
    await expect(lock(page, 'Layout')).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => localStorage.getItem('portfolio-demo:v1:locks'))).toBeNull();
  },
);

test(
  "Demo's locks live in the tab when storage throws",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await page.addInitScript(() => {
      const refuse = () => {
        throw new DOMException('Blocked', 'SecurityError');
      };
      Storage.prototype.setItem = refuse;
      Storage.prototype.getItem = refuse;
    });
    await open(page);
    await lock(page, 'Colors').click();
    await expect(lock(page, 'Colors')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Roll', exact: true }).click();
    await expect(status(page)).toContainText(/^Rolled: /);
    await expect(lock(page, 'Colors')).toHaveAttribute('aria-pressed', 'true');
  },
);

test('Compare opens from the Layout tray', { annotation: [DEMO, STUDIO] }, async ({ page }) => {
  await open(page);
  const layout = await openTray(page, 'Layout');
  await layout.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page.locator('.studio-compare__room')).toBeVisible();
});

test(
  'pointing at Fonts or Style fetches no font (P-5)',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page);
    const fonts: string[] = [];
    page.on('request', (request) => {
      if (/\.(woff2?|ttf|otf)(\?|$)/.test(request.url())) fonts.push(request.url());
    });
    for (const name of ['Fonts', 'Style'] as const) {
      const tray = await openTray(page, name);
      const cards = tray.locator('label[data-option]');
      for (let at = 0; at < Math.min(4, await cards.count()); at += 1) await cards.nth(at).hover();
    }
    await page.waitForTimeout(500);
    expect(fonts).toEqual([]);
  },
);
