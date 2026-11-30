import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { openDemoDock, SAMPLE_HOSTS } from '../harness/demo-dock';
import { DEMO_APP } from '../harness/profile-matrix';
import { contentDrawer } from '../harness/studio-dock';

// Demo has no click to edit (Studio v1.1, §5.7): its local frame renders the markers, as a
// preview render does, but Demo's Studio never turns edit mode on, so a click on its text opens
// nothing. studio-dock-click-edit.spec.ts is the owner's.

const DEMO = { type: 'profile', description: 'demo' };
const STUDIO = { type: 'route', description: '/studio' };
test.use({ appOptions: DEMO_APP, blockedHosts: SAMPLE_HOSTS });

const workingCopy = (page: Page) =>
  page.evaluate(() => sessionStorage.getItem('portfolio-demo:v1:working'));

test(
  "Demo's frame never edits: after a drawer edit puts Demo on its local frame, a click on its text opens nothing",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoDock(page, '#content/you');
    const tagline = contentDrawer(page).getByLabel('Tagline', { exact: true });
    await tagline.fill('Edited in the demo.');
    await tagline.press('Tab');
    await expect.poll(() => workingCopy(page)).toContain('Edited in the demo.');
    const local = page.locator('[data-source="local"]');
    await expect(local).toHaveAttribute('data-phase', 'ready');
    const frame = page.frameLocator('[data-source="local"] iframe');
    const piece = frame.locator('[data-studio-field="identity.tagline"]').first();
    await expect(piece).toHaveText('Edited in the demo.');
    await piece.click();
    await expect(page.locator('.studio-inplace')).toHaveCount(0);
    await expect(page.getByTestId('preview-edit-outline')).toHaveCount(0);
    // The frame never took edit mode: no piece roves, no hover outline (the review's M6).
    await expect(piece).not.toHaveAttribute('tabindex', /.*/);
    expect(await piece.evaluate((element) => (element as HTMLElement).style.outline)).toBe('');
  },
);
