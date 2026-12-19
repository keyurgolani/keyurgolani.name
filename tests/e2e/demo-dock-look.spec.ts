import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { openDemoDock, openMore, query, SAMPLE_HOSTS } from '../harness/demo-dock';
import { DEMO_APP } from '../harness/profile-matrix';
import { checkedInTray, openTray, optionsInTray, pickInTray, status } from '../harness/studio-dock';
import { DEMO_FRAME, pick, picker } from '../harness/studio-tasks';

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
  'pointing at Fonts or Style changes nothing and fetches no font; only a click commits, and the frame loads its fonts then (P-5)',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page);
    const fonts: string[] = [];
    page.on('request', (request) => {
      if (/\.(woff2?|ttf|otf)(\?|$)/.test(request.url())) fonts.push(request.url());
    });
    const iframe = page.locator(DEMO_FRAME).first();
    await expect(iframe).toHaveAttribute('src', /^\/sample\?/);
    const src = await iframe.getAttribute('src');
    const type = await openTray(page, 'Fonts');
    const chosen = await checkedInTray(type);
    const target = (await optionsInTray(type)).find((value) => value !== chosen)!;
    for (const name of ['Fonts', 'Style'] as const) {
      const tray = await openTray(page, name);
      const cards = tray.locator('label[data-option]');
      for (let at = 0; at < Math.min(4, await cards.count()); at += 1) await cards.nth(at).hover();
    }
    await page.waitForTimeout(500);
    // Pointing changed nothing: the pick, the frame's document, and no line says it previews.
    expect(fonts).toEqual([]);
    expect(await iframe.getAttribute('src')).toBe(src);
    expect(await checkedInTray(await openTray(page, 'Fonts'))).toBe(chosen);
    await expect(page.locator('.studio-dock-shell__intent')).toHaveCount(0);
    // The positive control: a click takes the pack in the same document, and loads its fonts.
    await pickInTray(await openTray(page, 'Fonts'), target);
    const frame = await (await iframe.elementHandle())!.contentFrame();
    await expect(frame!.locator('[data-variant]').first()).toHaveAttribute(
      'data-typography',
      target,
    );
    expect(await iframe.getAttribute('src')).toBe(src);
    await expect.poll(() => fonts.length).toBeGreaterThan(0);
  },
);

test(
  "the bar's device widths set Demo's frame's true width, scaled to fit the stage and never cropped",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    for (const [width, height] of [
      [1440, 900],
      [1024, 768],
      [1280, 720],
    ] as const) {
      await page.setViewportSize({ width, height });
      await openDemoDock(page);
      const iframe = page.locator(DEMO_FRAME).first();
      await expect(iframe).toHaveAttribute('src', /^\/sample\?/);
      const widths = picker(page, 'Device width');
      for (const [id, wide] of [
        ['mobile', 390],
        ['tablet', 1024],
        ['desktop', 1440],
      ] as const) {
        await pick(widths, id);
        await expect(iframe).toHaveCSS('width', `${wide}px`);
        const [frame, room] = await Promise.all([
          iframe.boundingBox(),
          page.locator('.studio-dock-shell__room').boundingBox(),
        ]);
        const at = `${id} in ${width}x${height}`;
        expect(frame!.x, at).toBeGreaterThanOrEqual(room!.x - 1);
        expect(frame!.x + frame!.width, at).toBeLessThanOrEqual(room!.x + room!.width + 1);
        expect(frame!.y + frame!.height, at).toBeLessThanOrEqual(room!.y + room!.height + 1);
      }
    }
  },
);

test(
  "the Fonts tray shows web-font packs as Studio's own stills, each a small hashed PNG, and Studio's document loads no font (the review's M11)",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    const fonts: string[] = [];
    page.context().on('request', (request) => {
      if (request.resourceType() === 'font' || /\.woff2?(?:$|\?)/.test(request.url()))
        fonts.push(request.url());
    });
    const stills: { url: string; bytes: number; type: string }[] = [];
    page.on('response', async (response) => {
      if (new URL(response.url()).pathname.startsWith('/_portfolio/studio/')) {
        const body = await response.body().catch(() => Buffer.alloc(0));
        stills.push({
          url: response.url(),
          bytes: body.length,
          type: response.headers()['content-type'] ?? '',
        });
      }
    });
    await open(page);
    const tray = await openTray(page, 'Fonts');
    await expect(tray.locator('img.studio-still').first()).toBeVisible();
    await expect.poll(() => stills.length).toBeGreaterThan(0);
    for (const still of stills) {
      expect(still.type).toBe('image/png');
      expect(still.bytes).toBeGreaterThan(0);
      expect(still.bytes).toBeLessThanOrEqual(4096);
      expect(new URL(still.url).pathname).toMatch(
        /^\/_portfolio\/studio\/[a-z0-9-]+-(?:aa|line)\.[0-9a-f]{12}\.png$/,
      );
    }
    // The frame's own pack fonts aside, nothing in Studio's document is a font.
    expect(fonts.filter((url) => !url.includes('/_portfolio/font/'))).toEqual([]);
    expect(
      await page.evaluate(() =>
        performance
          .getEntriesByType('resource')
          .filter((entry) => /\.woff2?(?:$|\?)/.test(entry.name))
          .map((entry) => entry.name),
      ),
    ).toEqual([]);
  },
);
