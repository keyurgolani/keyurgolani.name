import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { ownerApp } from '../harness/profile-matrix';
import { contrastOn } from '../harness/studio-dock';

// Sign-in and Studio's 404 in the dock shell's look (Studio v1.1, §5.8): its tokens, light and
// dark, Studio's mark, a filled primary button that stands 3:1 on its ground, and a focus ring
// 3:1 on it. A restyle only: the text, the order and the no-JS sign-in are the release tests'.

const STUDIO = { type: 'route', description: '/studio/sign-in' };

/** The page's ground: the body's computed background. */
const ground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

/** The dock shell's own ground token, as the page's main reads it. */
const token = (main: Locator, name: string) =>
  main.evaluate(
    (element, property) => getComputedStyle(element).getPropertyValue(property).trim(),
    name,
  );

/** The focused element's outline: its colour and width, once Tab has put focus on it. */
const ring = (page: Page) =>
  page.evaluate(() => {
    const style = getComputedStyle(document.activeElement!);
    return { color: style.outlineColor, width: Number.parseFloat(style.outlineWidth) };
  });

test.use({ appOptions: ownerApp(ownerSecret().hash) });

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme}`, () => {
    test.use({ colorScheme: scheme });
    test(
      `sign-in and Studio's 404 wear the dock shell's tokens, light and dark: the mark, a filled primary button 3:1 on its ground, and a 3:1 focus ring (sign-in, ${scheme})`,
      { annotation: [STUDIO] },
      async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto('/studio/sign-in');
        const main = page.locator('main.studio-sign-in');
        // The dock shell's ground, on the page.
        expect(await token(main, '--st-bg')).not.toBe('');
        const page_ground = await ground(page);
        expect(
          await main.evaluate(
            (element) =>
              getComputedStyle(document.body).backgroundColor ===
              (() => {
                const probe = document.createElement('span');
                probe.style.color = getComputedStyle(element).getPropertyValue('--st-bg');
                document.body.append(probe);
                const value = getComputedStyle(probe).color;
                probe.remove();
                return value;
              })(),
          ),
        ).toBe(true);
        // Studio's mark, its name the page's heading.
        await expect(main.locator('.studio-mark')).toBeVisible();
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('Portfolio Studio');
        // The primary button, filled, 3:1 on the ground.
        const submit = page.getByRole('button', { name: 'Sign in' });
        const fill = await submit.evaluate((element) => getComputedStyle(element).backgroundColor);
        expect(contrastOn(fill, page_ground)).toBeGreaterThanOrEqual(3);
        // The focus ring, 3:1 on the ground.
        await page.getByLabel('Password').focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        const { color, width } = await ring(page);
        expect(width).toBeGreaterThanOrEqual(2);
        expect(contrastOn(color, page_ground)).toBeGreaterThanOrEqual(3);
      },
    );
  });
}

test("at 200% text the sign-in page's name sets whole: its heading clips nothing top or bottom, a failed sign-in's page too (Phase 4, B4a: the login surface's reflow root-text cell)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const url of ['/studio/sign-in', '/studio/sign-in?state=failed']) {
    await page.goto(url);
    await page.evaluate(() =>
      document.documentElement.style.setProperty('font-size', '200%', 'important'),
    );
    const name = page.locator('h1.studio-mark__name');
    await expect(name).toBeVisible();
    const clipped = await name.evaluate((element) => {
      const style = getComputedStyle(element);
      const clipsY = style.overflowY !== 'visible';
      return clipsY && element.scrollHeight > element.clientHeight;
    });
    expect(clipped, `${url}: the name's glyphs clipped top or bottom`).toBe(false);
  }
});
