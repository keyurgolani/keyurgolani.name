import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { fixtureSiteSelecting } from '../../packages/variant-contract/src/contract-fixtures';
import { contractFixture } from '../../packages/variant-contract/src/node/fixtures';
import { expect, test } from '../harness/fixtures';

// Aurora Glass serves its Index as a plain link to a contents list. When the
// sky's enhancement runs it marks the page live, which hides that link and
// shows the popover's button in its place. A reader who had tabbed to the
// link by then keeps their place: focus goes to the button. Focus anywhere
// else, or nowhere, stays as it is. The sky's chunk is held back until focus
// is where the test puts it, as a slow connection holds it.

const FIXTURE = contractFixture('complete');
const DIR = path.dirname(FIXTURE.files.portfolio);
const annotation = [
  { type: 'route', description: '/' },
  { type: 'profile', description: 'read-only' },
];
const PLAIN = '.ag-capsule__index--plain';
const LIVE = '.ag-capsule__index--live';

test.use({
  appOptions: {
    portfolio: FIXTURE.files.portfolio,
    siteText: fixtureSiteSelecting(readFileSync(FIXTURE.files.site, 'utf8'), 'aurora-glass'),
    sourceFiles: Object.fromEntries(
      FIXTURE.unitFiles.map((file) => [file, readFileSync(path.join(DIR, file), 'utf8')]),
    ),
  },
});

/** Opens the home page with every script its HTML doesn't load itself, the sky's among them, held until the answer is called. */
async function openHeld(page: Page): Promise<() => void> {
  let release!: () => void;
  const released = new Promise<void>((done) => (release = done));
  let own: ReadonlySet<string> = new Set();
  await page.route('**/', async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    own = new Set(
      [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(
        (match) => new URL(match[1]!, 'http://app.test').pathname,
      ),
    );
    await route.fulfill({ response, body: html });
  });
  await page.route('**/_next/static/chunks/**', async (route) => {
    const request = route.request();
    if (request.resourceType() === 'script' && !own.has(new URL(request.url()).pathname)) {
      await released;
    }
    await route.fallback();
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.ag-capsule')).toBeVisible();
  await expect(page.locator('.ag[data-ag-live]')).toHaveCount(0);
  return release;
}

/** Tabs until `selector` has focus. */
async function tabTo(page: Page, selector: string): Promise<void> {
  for (let press = 0; press < 20; press += 1) {
    await page.keyboard.press('Tab');
    if (await page.locator(selector).evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error(`Tab never reached ${selector}`);
}

for (const [width, height, name] of [
  [1440, 900, 'Index'],
  [390, 844, 'Menu'],
] as const) {
  test.describe(`at ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    test(
      'the page going live moves focus from the plain Index link to the button that takes its place',
      { annotation },
      async ({ page }) => {
        const release = await openHeld(page);
        await tabTo(page, PLAIN);
        const link = (await page.locator(PLAIN).boundingBox())!;
        release();
        await expect(page.locator('.ag[data-ag-live]')).toHaveCount(1);
        await expect(page.locator(PLAIN)).toBeHidden();
        const button = page.locator(LIVE);
        await expect(button).toBeFocused();
        await expect(button).toHaveAccessibleName(name);
        // Its ring shows, as the link's did, and it stands where the link stood: nothing scrolled.
        expect(await button.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
        const box = (await button.boundingBox())!;
        expect(Math.abs(box.x - link.x), 'where the link stood').toBeLessThanOrEqual(1);
        expect(Math.abs(box.y - link.y), 'where the link stood').toBeLessThanOrEqual(1);
        expect(await page.evaluate(() => scrollY)).toBe(0);
        // The control is the Index's: Enter opens it.
        await page.keyboard.press('Enter');
        await expect(page.locator('.ag-index:popover-open')).toHaveCount(1);
      },
    );

    test(
      'the page going live leaves focus anywhere else where it is',
      { annotation },
      async ({ page }) => {
        const release = await openHeld(page);
        await tabTo(page, '.ag-capsule__name');
        release();
        await expect(page.locator('.ag[data-ag-live]')).toHaveCount(1);
        await expect(page.locator('.ag-capsule__name')).toBeFocused();
      },
    );

    test(
      'the page going live takes no focus when nothing has it',
      { annotation },
      async ({ page }) => {
        const release = await openHeld(page);
        release();
        await expect(page.locator('.ag[data-ag-live]')).toHaveCount(1);
        expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
      },
    );
  });
}
