import { expect, test } from '../harness/fixtures';
import { demoSections, openDemoDock, openMore, SAMPLE_HOSTS } from '../harness/demo-dock';
import { DEMO_APP } from '../harness/profile-matrix';
import { toggleReducedMotionByKeyboard } from '../harness/studio-dock';

// Demo Studio in the dock shell (Studio v1.1, §5.7): Look and Content, no History; the mark's tag
// the sandbox line; Undo, Redo and the widths; no save state, Publish or Sign out; More holds
// Share, Export setup, Reset demo, the content source, Reduced motion and Open full window.

const DEMO = { type: 'profile', description: 'demo' };
const STUDIO = { type: 'route', description: '/studio' };

test.use({ appOptions: DEMO_APP, blockedHosts: SAMPLE_HOSTS });

test(
  '/studio is Demo in the dock shell: the mark with the sandbox line, Look and Content, Undo, Redo, the widths and More; no Publish, save state or Sign out',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoDock(page);
    await expect(page.locator('.studio-topbar .studio-mark')).toContainText(
      'Demo sandbox. Only you can see these changes.',
    );
    await expect(demoSections(page).getByRole('link')).toHaveText(['Look', 'Content']);
    await expect(demoSections(page).getByRole('link', { name: 'Look' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: 'Device width' })).toBeVisible();
    await expect(page.locator('details.studio-more > summary')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publish' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
    await expect(page.locator('[data-slot="save"]')).toHaveText('');
  },
);

test(
  'More holds Share, Export setup, Reset demo and the content source',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoDock(page);
    const more = await openMore(page);
    for (const name of ['Share', 'Export setup', 'Reset demo', 'Reduced motion'])
      await expect(more.getByRole('button', { name, exact: true })).toBeVisible();
    await expect(more.getByRole('link', { name: 'Open full window' })).toBeVisible();
    await expect(more.getByRole('group', { name: 'Content source' })).toContainText(
      'Sample portfolio',
    );
    // Export setup opens Content on it.
    await more.getByRole('button', { name: 'Export setup', exact: true }).click();
    await expect(demoSections(page).getByRole('link', { name: 'Content' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(
      page.getByRole('complementary', { name: 'Content' }).getByRole('button', {
        name: 'Export setup',
      }),
    ).toBeVisible();
  },
);

test(
  '?task=content and #appearance land as they do today',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoDock(page, '?task=content');
    await expect(demoSections(page).getByRole('link', { name: 'Content' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await openDemoDock(page, '#appearance');
    await expect(demoSections(page).getByRole('link', { name: 'Look' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // The section links name the tasks Demo has always had.
    await expect(demoSections(page).getByRole('link', { name: 'Look' })).toHaveAttribute(
      'href',
      '#appearance',
    );
  },
);

test(
  'the frame waits for its gate as it does today',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    // At a phone's width the frame loads nothing until it's asked for.
    await page.setViewportSize({ width: 390, height: 844 });
    await openDemoDock(page);
    await expect(page.locator('.demo-frame__poster')).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0);
    await page.getByRole('button', { name: 'Show preview' }).click();
    await expect(page.locator('iframe').first()).toBeAttached();
  },
);

test(
  '/studio under demo is the dock shell with no switch, and ?shell=split is ignored',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const path of ['/studio', '/studio?shell=split']) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.locator('.studio-dock-shell'), path).toBeVisible();
      await expect(page.locator('.studio-split'), path).toHaveCount(0);
    }
  },
);

test(
  "More's Reduced motion, once pressed, keeps its box, its check and its place in the Tab order, and turns back off from the keyboard (the review's I7)",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoDock(page);
    await toggleReducedMotionByKeyboard(page);
  },
);
