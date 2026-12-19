import { readFileSync } from 'node:fs';
import { expect, test } from '../harness/fixtures';
import { demoSections, openDemoDock, SAMPLE_HOSTS } from '../harness/demo-dock';
import { DEMO_APP } from '../harness/profile-matrix';

// Demo's Content in the dock shell (Studio v1.1, §5.7): import and export in the drawer, beside
// the same frame; an import shows the visitor's pair in /preview/local.

const DEMO = { type: 'profile', description: 'demo' };
const STUDIO = { type: 'route', description: '/studio' };

test.use({ appOptions: DEMO_APP, blockedHosts: SAMPLE_HOSTS });

/** The repository's example pair, as a visitor would import their own. */
const PAIR = ['portfolio.example.yml', 'site.example.yml'].map((name) => ({
  name: name.replace('.example', ''),
  mimeType: 'application/yaml',
  buffer: readFileSync(name),
}));

test(
  'Content is import and export in the drawer, beside the same frame',
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoDock(page, '#content');
    await expect(demoSections(page).getByRole('link', { name: 'Content' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const drawer = page.getByRole('complementary', { name: 'Content' });
    await expect(drawer.getByRole('button', { name: 'Export setup' })).toBeVisible();
    await expect(drawer.getByLabel('Import your portfolio and site documents')).toBeAttached();
    await expect(page.locator('iframe').first()).toBeAttached();
  },
);

test(
  "an import shows the visitor's pair in /preview/local, and Export setup lists its downloads",
  { annotation: [DEMO, STUDIO] },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemoDock(page, '#content');
    const drawer = page.getByRole('complementary', { name: 'Content' });
    await drawer.getByLabel('Import your portfolio and site documents').setInputFiles(PAIR);
    await expect(page.locator('.studio-import__report')).toBeVisible();
    await expect(page.locator('[data-source="local"]')).toHaveAttribute('data-phase', 'ready');

    await drawer.getByRole('button', { name: 'Export setup' }).click();
    await expect(drawer.getByRole('list', { name: 'Exported files' })).toBeVisible();
  },
);
