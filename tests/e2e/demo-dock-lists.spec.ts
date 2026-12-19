import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { openDemoDock, query, SAMPLE_HOSTS } from '../harness/demo-dock';
import { DEMO_APP } from '../harness/profile-matrix';
import { resetDemo } from '../harness/studio-tasks';
import {
  checkedInTray,
  contentDrawer,
  listIn,
  openTray,
  optionsInTray,
  pickInTray,
  status,
} from '../harness/studio-dock';

// Demo's Content in the dock shell (Studio v1.1, §5.4.5 call 10, §5.7): the owner's drawer and
// list editors over this tab's copy of the sample, then Import and Export setup. The first edit
// starts the copy, as an import does, and the frame shows it from /preview/local; Undo walks the
// text steps with the picks; nothing reaches a server.

const DEMO = { type: 'profile', description: 'demo' };
const STUDIO = { type: 'route', description: '/studio' };

test.use({ appOptions: DEMO_APP, blockedHosts: SAMPLE_HOSTS });

/** This tab's working copy, as the demo keeps it, or null before there's one. */
const workingCopy = (page: Page) =>
  page.evaluate(() => sessionStorage.getItem('portfolio-demo:v1:working'));

async function open(page: Page, entry = '') {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDemoDock(page, `#content${entry}`);
  await expect(contentDrawer(page)).toBeVisible();
}

const tagline = (page: Page) => contentDrawer(page).getByLabel('Tagline', { exact: true });

test(
  "Demo's Content is the drawer over the sample, then Import and Export setup",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page);
    const names = contentDrawer(page).locator('.studio-drawer__entry-name');
    await expect(names.first()).toHaveText('You');
    await expect(names.nth(1)).toHaveText('Works');
    await expect(
      contentDrawer(page).getByRole('searchbox', { name: 'Find a field' }),
    ).toBeVisible();
    await expect(contentDrawer(page).getByRole('button', { name: 'Export setup' })).toBeVisible();
    await expect(
      contentDrawer(page).getByLabel('Import your portfolio and site documents'),
    ).toBeAttached();
    expect(await workingCopy(page)).toBeNull();
  },
);

test(
  "the first edit starts this tab's copy, and the frame shows it from /preview/local",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page, '/you');
    await tagline(page).fill('Edited in the demo.');
    await tagline(page).press('Tab');
    await expect.poll(() => workingCopy(page)).toContain('Edited in the demo.');
    await expect(page.locator('[data-source="local"]')).toHaveAttribute('data-phase', 'ready');
  },
);

test(
  "Demo's list editors add, remove and reorder, and Undo walks them with the picks",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoDock(page, '#appearance');
    const colors = await openTray(page, 'Colors');
    const chosen = await checkedInTray(colors);
    const other = (await optionsInTray(colors)).find((value) => value !== chosen)!;
    await pickInTray(colors, other);
    await expect.poll(() => query(page).scheme).toBe(other);
    await page.keyboard.press('Escape');
    await page.goto(page.url().replace(/#.*$/, '') + '#content/you');
    const links = listIn(page, 'Links');
    const order = () => links.locator(':scope > ol > li .studio-list__title').allTextContents();
    const before = await order();
    expect(before.slice(0, 2)).toEqual(['GitHub', 'LinkedIn']);
    await links.getByRole('button', { name: 'Move GitHub down' }).click();
    await expect.poll(order).toEqual([before[1], before[0], ...before.slice(2)]);
    await links.getByRole('button', { name: 'Remove LinkedIn' }).click();
    await expect.poll(order).toEqual([before[0], ...before.slice(2)]);
    await links.getByRole('button', { name: 'Add to Links', exact: true }).click();
    await expect.poll(async () => (await order()).length).toBe(before.length);
    await expect.poll(() => workingCopy(page)).not.toBeNull();
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    await undo.click();
    await expect.poll(order).toEqual([before[0], ...before.slice(2)]);
    await undo.click();
    await expect.poll(order).toEqual([before[1], before[0], ...before.slice(2)]);
    await undo.click();
    await expect.poll(order).toEqual(before);
    // Then the pick, in the order it happened.
    await undo.click();
    await expect.poll(() => query(page).scheme ?? chosen).toBe(chosen);
  },
);

test(
  "an edit the worker's validator refuses is said, and the copy stays as it was",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page, '/you');
    const name = contentDrawer(page).getByLabel(/^Name\b/);
    const was = await name.inputValue();
    await name.fill('');
    await name.press('Tab');
    // Said once, in plain words, in the drawer's line: no notice repeats it as jargon.
    await expect(contentDrawer(page).locator('.studio-drawer__pending')).toContainText(
      'Not kept in your copy yet',
    );
    await expect(status(page)).not.toContainText("weren't saved");
    // The copy, where there is one, still holds the name.
    const copy = await workingCopy(page);
    if (copy !== null) expect(copy).toContain(was);
  },
);

test('Export setup exports the edited copy', { annotation: [DEMO, STUDIO] }, async ({ page }) => {
  await open(page, '/you');
  await tagline(page).fill('Exported from the demo.');
  await tagline(page).press('Tab');
  await expect.poll(() => workingCopy(page)).toContain('Exported from the demo.');
  await contentDrawer(page).getByRole('link', { name: 'All sections' }).click();
  await contentDrawer(page).getByRole('button', { name: 'Export setup' }).click();
  const link = contentDrawer(page).getByRole('link', { name: /^Download portfolio\./ });
  await expect(link).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  const text = readFileSync((await download.path())!, 'utf8');
  expect(text).toContain('Exported from the demo.');
});

test(
  "no Studio operation or server module is reached: every request is the page's own",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    const studio: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/')) studio.push(request.url());
    });
    await open(page, '/you');
    await tagline(page).fill('Kept in this browser.');
    await tagline(page).press('Tab');
    await expect.poll(() => workingCopy(page)).toContain('Kept in this browser.');
    const links = listIn(page, 'Links');
    await links.getByRole('button', { name: 'Move GitHub down' }).click();
    await page.waitForTimeout(500);
    expect(studio).toEqual([]);
  },
);

test(
  "Reset demo clears Undo: after edits and a reset, Undo is off and this browser holds nothing of them (the review's I5)",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page, '/you');
    for (const words of ['Edited once.', 'Edited twice.']) {
      await tagline(page).fill(words);
      await tagline(page).press('Tab');
      await expect.poll(() => workingCopy(page)).toContain(words);
    }
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    await expect(undo).toBeEnabled();
    await resetDemo(page);
    await expect(undo).toBeDisabled();
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(800);
    expect(
      await page.evaluate(() =>
        [...Object.keys(sessionStorage), ...Object.keys(localStorage)].filter((key) =>
          key.startsWith('portfolio-demo:'),
        ),
      ),
    ).toEqual([]);
  },
);

test(
  "a new work takes a medium; until it's titled the copy refuses it, its row says why and a line stays at the drawer's top, then the title keeps it (the review's I6)",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await open(page, '/works');
    const works = listIn(page, 'Works');
    const count = await works.locator(':scope > ol > li').count();
    await works.getByRole('button', { name: 'Add to Works', exact: true }).click();
    const fresh = works.locator(':scope > ol > li').nth(count);
    await expect(fresh.getByLabel(/^Title\b/)).toBeFocused();
    // The blank title is refused: the line says it, and the row carries the finding.
    const pending = contentDrawer(page).locator('.studio-drawer__pending');
    await expect(pending).toContainText('Not kept in your copy yet', { timeout: 10_000 });
    await expect(status(page)).not.toContainText("weren't saved");
    // Demo publishes nothing: a finding never says what it blocks.
    await expect(contentDrawer(page)).not.toContainText('publishing');
    await expect(contentDrawer(page)).not.toContainText('goes under extensions');
    await expect(fresh.locator(':scope > [data-control="open"]')).toHaveAccessibleName(/finding/);
    await fresh.getByLabel(/^Title\b/).fill('Delta Works');
    await fresh.getByLabel(/^Title\b/).press('Tab');
    await expect.poll(() => workingCopy(page)).toContain('Delta Works');
    await expect(pending).toHaveCount(0);
    // The copy holds the work, its medium filled: the sample's portfolio document is JSON.
    const copy = JSON.parse((await workingCopy(page))!) as {
      sources: { portfolio: { text: string } };
    };
    const kept = (
      JSON.parse(copy.sources.portfolio.text) as { works: { title: string; medium: string }[] }
    ).works;
    expect(kept.find(({ title }) => title === 'Delta Works')?.medium).toMatch(/^[a-z-]+$/);
  },
);
