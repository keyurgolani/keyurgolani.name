import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import { openDockStudio, openTray } from '../harness/studio-dock';
import { inPage } from '../quality/lib/a11y/probe';

// The dock shell at 200% text, 320 wide and 2x zoom (Studio v1.1, §5.3.1): WCAG 1.4.4 and
// 1.4.10 at every Studio viewport. The dock grows rows rather than cut a setting, a tray scrolls
// inside itself, nothing scrolls sideways, and the reflow probe the quality cells use finds
// nothing in Studio's own chrome (the frame is a composition's, which its own cells check).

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

interface Problem {
  readonly rule: string;
  readonly path: string;
  readonly detail: string;
}

/** The reflow probe's findings in Studio's chrome: none inside the frame's own stage. */
async function chromeProblems(page: Page): Promise<Problem[]> {
  const found = await inPage<Problem[]>(page, { kind: 'reflow' });
  return found.filter((each) => !/preview-surface|studio-dock-shell__room|iframe/.test(each.path));
}

/** Sets the root text to `scale` of the browser's, as the quality cells' root-text condition does. */
const rootText = (page: Page, scale: number) =>
  page.evaluate(
    (at) => document.documentElement.style.setProperty('font-size', `${at * 100}%`, 'important'),
    scale,
  );

/** Every top-bar and dock control, where it is: each must be in the viewport across. */
const outOfReach = (page: Page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        '.studio-topbar button, .studio-topbar a, .studio-topbar summary, .studio-dock button',
      ),
    ]
      .filter((element) => element.getClientRects().length > 0)
      // A closed More shows its summary alone.
      .filter((element) => !element.closest('details:not([open])') || element.matches('summary'))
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

async function open(
  page: Page,
  app: Parameters<typeof seedDraft>[0],
  name: string,
  size: { width: number; height: number },
) {
  await seedDraft(app, name, SITE);
  await page.setViewportSize(size);
  await openDockStudio(page, app, secret.password);
  await page.waitForTimeout(800);
}

for (const size of [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
]) {
  test(
    `at ${size.width}, with the root text at 200%, every top-bar and dock control is in reach, and the reflow probe finds nothing in Studio's chrome`,
    { annotation: [STUDIO] },
    async ({ page, app }) => {
      await open(page, app, `Rowan Text ${size.width}`, size);
      await rootText(page, 2);
      await page.waitForTimeout(400);
      expect(await outOfReach(page)).toEqual([]);
      expect(await chromeProblems(page)).toEqual([]);
    },
  );
}

test(
  'at 1440 at 200% the dock grows to two rows rather than cut a setting, and an open tray scrolls inside itself',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Rows', { width: 1440, height: 900 });
    await rootText(page, 2);
    await page.waitForTimeout(400);
    const rows = await page.locator('.studio-dock__bar').evaluate((bar) => {
      const tops = new Set(
        [...bar.querySelectorAll('.studio-dock__setting, .studio-dock__roll')].map((each) =>
          Math.round(each.getBoundingClientRect().top),
        ),
      );
      return tops.size;
    });
    expect(rows).toBeGreaterThan(1);
    const tray = await openTray(page, 'Colors');
    const body = tray.locator('.studio-tray__body');
    expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      true,
    );
    const box = (await tray.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
  },
);

test(
  "at 320x568 nothing scrolls sideways, More holds what the bar can't, and every setting is in reach",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Narrow', { width: 320, height: 568 });
    expect(await outOfReach(page)).toEqual([]);
    expect(await chromeProblems(page)).toEqual([]);
    await page.locator('summary', { hasText: 'More' }).click();
    await expect(
      page.locator('details.studio-more').getByRole('button', { name: 'Sign out', exact: true }),
    ).toBeVisible();
    expect(await chromeProblems(page)).toEqual([]);
  },
);

test(
  'at 640x400 at 2x zoom the dock and an open tray reflow clean',
  { annotation: [STUDIO] },
  async ({ browser, app }) => {
    await seedDraft(app, 'Rowan Zoom', SITE);
    const context = await browser.newContext({
      baseURL: app.origin,
      viewport: { width: 640, height: 400 },
      deviceScaleFactor: 2,
    });
    try {
      const page = await context.newPage();
      await openDockStudio(page, app, secret.password);
      await page.waitForTimeout(800);
      expect(await outOfReach(page)).toEqual([]);
      expect(await chromeProblems(page)).toEqual([]);
      await openTray(page, 'Fonts');
      expect(await chromeProblems(page)).toEqual([]);
    } finally {
      await context.close();
    }
  },
);

test(
  'at 200% on a phone the bar keeps the section names whole, never cut',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Phone Text', { width: 390, height: 844 });
    await rootText(page, 2);
    await page.waitForTimeout(400);
    const cut = await page
      .locator('.studio-topbar__section')
      .evaluateAll((links) =>
        links
          .filter(
            (link) =>
              link.scrollWidth > link.clientWidth + 1 ||
              link.getBoundingClientRect().right > innerWidth + 1,
          )
          .map((link) => link.textContent),
      );
    expect(cut).toEqual([]);
  },
);

/** Roll's and Looks' own edges and text: each inside the viewport, its words not cut. */
const wholeDockButtons = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.studio-dock__roll, .studio-dock__looks')]
      .filter((button) => {
        const box = button.getBoundingClientRect();
        return (
          box.left < -1 || box.right > innerWidth + 1 || button.scrollWidth > button.clientWidth + 1
        );
      })
      .map((button) => button.textContent?.trim() ?? button.className),
  );

test(
  "at 320 with the root text at 200%, the phone dock's Roll and Looks wrap rather than overflow: every dock control in reach, none cut, nothing scrolling sideways",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Text 320', { width: 320, height: 640 });
    await rootText(page, 2);
    await page.waitForTimeout(400);
    expect(await outOfReach(page)).toEqual([]);
    expect(await wholeDockButtons(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
  },
);
