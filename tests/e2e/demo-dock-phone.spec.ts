import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { demoSections, openDemoDock, openMore, SAMPLE_HOSTS } from '../harness/demo-dock';
import { DEMO_APP } from '../harness/profile-matrix';
import { openTray } from '../harness/studio-dock';

// Demo in the dock shell on a phone (Studio v1.1, §5.1, §5.7, G7): the bar is the mark, Look and
// Content, and More; More holds Undo, Redo, the widths and the demo's own items; the dock is a
// sheet, a tray has its search, the frame waits until asked; and at 200% text and at 320 every
// control stays reachable with nothing scrolling sideways (WCAG 1.4.4, 1.4.10).

const DEMO = { type: 'profile', description: 'demo' };
const STUDIO = { type: 'route', description: '/studio' };

test.use({ appOptions: DEMO_APP, blockedHosts: SAMPLE_HOSTS });

const bar = (page: Page) => page.locator('header.studio-topbar');

async function open(page: Page, size = { width: 390, height: 844 }, rest = '') {
  await page.setViewportSize(size);
  await openDemoDock(page, rest);
}

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);

/** Every top-bar, dock and drawer control that sits outside the viewport across. */
const outOfReach = (page: Page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        '.studio-topbar :is(button, a, summary), .studio-dock button, .studio-drawer :is(button, a, input, select)',
      ),
    ]
      .filter((element) => element.getClientRects().length > 0)
      // Inside a closed disclosure only its own summary shows; a summary nested in it doesn't.
      .filter(
        (element) =>
          !(element.matches('summary') ? element.parentElement?.parentElement : element)?.closest(
            'details:not([open])',
          ),
      )
      .filter((element) => {
        const scroller = element.closest('.studio-dock__settings');
        const box = (scroller ?? element).getBoundingClientRect();
        return box.left < -1 || box.right > innerWidth + 1;
      })
      .map(
        (element) =>
          element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName,
      ),
  );

test(
  'the phone bar is the mark, Look Content and More; More holds Undo, Redo, the widths, Share, Export setup, Reset demo and the source',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page);
    await expect(bar(page).locator('[data-slot]')).toHaveCount(3);
    await expect(demoSections(page).getByRole('link')).toHaveText(['Look', 'Content']);
    await expect(bar(page).getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0);
    expect(await sideways(page)).toBe(false);
    const menu = await openMore(page);
    for (const name of ['Undo', 'Redo', 'Share', 'Export setup', 'Reset demo'])
      await expect(menu.getByRole('button', { name, exact: true }), name).toBeVisible();
    await expect(menu.getByRole('radiogroup', { name: 'Device width' })).toBeVisible();
    await expect(menu.getByRole('group', { name: 'Content source' })).toBeVisible();
  },
);

test(
  'at 844x390 the frame keeps the top and the dock is a sheet below it',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page, { width: 844, height: 390 });
    const stage = page.locator('.studio-dock-shell__stage');
    await expect(stage).toBeVisible();
    const dock = page.locator('.studio-dock');
    await expect(dock).toBeVisible();
    const [stageBox, dockBox] = await Promise.all([stage.boundingBox(), dock.boundingBox()]);
    expect(stageBox!.y).toBeLessThan(dockBox!.y);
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
  'a tray on a phone has its search, as on a desktop',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page);
    for (const name of ['Layout', 'Colors', 'Fonts', 'Style'] as const) {
      const tray = await openTray(page, name);
      const search = tray.getByRole('searchbox');
      await expect(search, name).toBeVisible();
      const box = (await search.boundingBox())!;
      expect(box.width, name).toBeGreaterThan(200);
      await page.keyboard.press('Escape');
    }
  },
);

test(
  'the frame waits until asked on a phone, as today',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page);
    await expect(page.locator('.demo-frame__poster')).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0);
    await page.getByRole('button', { name: 'Show preview' }).click();
    await expect(page.locator('iframe').first()).toBeAttached();
  },
);

test(
  'at 200% text and at 320, every Demo control stays reachable and nothing scrolls sideways (WCAG 1.4.4, 1.4.10)',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    // As the owner's reflow spec has it: 200% text at a phone's 390, and 320 wide at 100%.
    for (const [width, text] of [
      [390, 2],
      [320, 1],
    ] as const) {
      for (const rest of ['#appearance', '#content']) {
        await open(page, { width, height: 844 }, rest);
        await page.evaluate(
          (at) =>
            document.documentElement.style.setProperty('font-size', `${at * 100}%`, 'important'),
          text,
        );
        await page.waitForTimeout(300);
        const where = `${rest} at ${width}, text ${text * 100}%`;
        expect(await outOfReach(page), where).toEqual([]);
        expect(await sideways(page), where).toBe(false);
      }
    }
  },
);

test(
  "at 320 with 200% text, Demo's dock wraps Roll and Looks rather than overflow: every control in reach, none cut, nothing scrolling sideways",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page, { width: 320, height: 640 });
    await page.evaluate(() =>
      document.documentElement.style.setProperty('font-size', '200%', 'important'),
    );
    await page.waitForTimeout(300);
    expect(await outOfReach(page)).toEqual([]);
    const cut = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.studio-dock__roll, .studio-dock__looks')]
        .filter((button) => {
          const box = button.getBoundingClientRect();
          return (
            box.left < -1 ||
            box.right > innerWidth + 1 ||
            button.scrollWidth > button.clientWidth + 1
          );
        })
        .map((button) => button.textContent?.trim() ?? ''),
    );
    expect(cut).toEqual([]);
    expect(await sideways(page)).toBe(false);
  },
);

test(
  "on a phone the sandbox line shows, first in More, at 390 and at 320 (the review's M8)",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    for (const width of [390, 320]) {
      await open(page, { width, height: 844 });
      const more = await openMore(page);
      const first = more.locator('.studio-more__item').first();
      await expect(first).toHaveText('Demo sandbox. Only you can see these changes.');
      await expect(first).toBeVisible();
      const box = (await first.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    }
  },
);

test(
  "at 1024x768 with the root text at 200%, the mark's sandbox line fits the bar: nothing past it, nothing sideways (RC2 row 110, the review's M11)",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page, { width: 1024, height: 768 }, '#content');
    for (const scale of [2, 1]) {
      await page.evaluate((each) => {
        document.documentElement.style.setProperty('font-size', `${each * 100}%`, 'important');
      }, scale);
      await page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => done(null))),
          ),
      );
      const fit = await page.locator('header.studio-topbar .studio-mark__tag').evaluate((tag) => {
        const range = document.createRange();
        range.selectNodeContents(tag);
        const right = Math.max(...[...range.getClientRects()].map((rect) => rect.right));
        const barRect = tag.closest('header')!.getBoundingClientRect();
        return {
          visible: tag.getClientRects().length > 0,
          right: Math.round(right),
          bar: Math.round(barRect.right),
          overflows: tag.scrollWidth > tag.clientWidth + 1,
        };
      });
      expect(fit.visible, `${scale * 100}%`).toBe(true);
      expect(fit.right, `${scale * 100}%`).toBeLessThanOrEqual(fit.bar);
      expect(fit.overflows, `${scale * 100}%`).toBe(false);
      expect(await sideways(page), `${scale * 100}%`).toBe(false);
    }
  },
);

test(
  "at 844x390 Content's sheet leaves the frame's centre in view, so the frame, focused, is never hidden under it (Phase 4, B2: the occlusion cell, WCAG 2.4.11)",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page, { width: 844, height: 390 }, '#content');
    await expect(page.getByRole('complementary', { name: 'Content' })).toBeVisible();
    const frame = page.locator('iframe').first();
    await expect(frame).toBeVisible();
    const hit = await frame.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const at = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return at === element || (at !== null && element.contains(at));
    });
    expect(hit, "the frame's centre is under the sheet").toBe(true);
  },
);

test(
  "at 320 wide the Content drawer's summaries wrap whole, none cut short by an ellipsis or run past the drawer (Phase 4, B4a: the demo-studio surface's reflow cell, WCAG 1.4.10)",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page, { width: 320, height: 640 }, '#content');
    const drawer = page.getByRole('complementary', { name: 'Content' });
    await expect(drawer).toBeVisible();
    const cut = await drawer
      .locator('.studio-drawer__entry-summary')
      .evaluateAll((summaries) =>
        summaries
          .filter((each) => each.scrollWidth > each.clientWidth + 1)
          .map((each) => each.textContent),
      );
    expect(cut, 'summaries cut short').toEqual([]);
  },
);
