import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { parse } from 'yaml';
import { expect, test } from '../harness/fixtures';
import { DEMO_APP } from '../harness/profile-matrix';
import { DEMO_FRAME, openDockMore } from '../harness/studio-tasks';

// Demo Studio's Content (DEM-1; Studio v1.1, §5.7): in the dock shell, the drawer holds Export
// setup and the import beside the same live frame. Export setup writes the sample's documents;
// the drop zone's Choose two files and a drop each import a pair that shows in /preview/local.
// The ways to Content are the top bar's and More's now (demo-dock-shell.spec.ts).

const ANNOTATION = [
  { type: 'route', description: '/studio' },
  { type: 'route', description: '/preview/local' },
  { type: 'profile', description: 'demo' },
];

const EXAMPLE = {
  portfolio: fileURLToPath(new URL('../../portfolio.example.yml', import.meta.url)),
  site: fileURLToPath(new URL('../../site.example.yml', import.meta.url)),
};

// The local frame is opaque, so it can't register a service worker either way: allowing them
// only keeps Playwright's own init script from throwing in it (as demo-studio-import.spec.ts).
test.use({ appOptions: DEMO_APP, serviceWorkers: 'allow' });

const rail = (page: Page) => page.getByRole('complementary', { name: 'Content' });
const preview = (page: Page) => page.getByRole('region', { name: 'Preview', exact: true });

/** Opens Demo Studio on Appearance, at `width` by `height`, and waits for its stage. */
async function openAppearance(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  const response = await page.goto('/studio');
  expect(response?.status()).toBe(200);
  await expect(page.locator('.studio-dock-shell')).toBeVisible();
  // At a phone's width the stage waits behind its poster until asked: the preview's region is there.
  await expect(preview(page)).toBeVisible();
}

/** Clicks the download link for `name`, and returns the file's name and text. */
async function download(page: Page, name: string) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    rail(page)
      .getByRole('link', { name: `Download ${name}`, exact: true })
      .click(),
  ]);
  return { name: file.suggestedFilename(), text: readFileSync((await file.path())!, 'utf8') };
}

test(
  'Export setup in the panel downloads the sample as portfolio.yml and site.yml, each a schema document the disclosure names',
  { annotation: ANNOTATION },
  async ({ page }) => {
    await openAppearance(page, 1440, 900);
    await (
      await openDockMore(page)
    )
      .getByRole('button', { name: 'Export setup', exact: true })
      .click();
    await rail(page).getByRole('button', { name: 'Export setup', exact: true }).click();
    const disclosure = rail(page).locator('.studio-export__disclosure');
    await expect(disclosure).toContainText('Schema versions:');
    const versions = /portfolio (\d+), site (\d+)\./.exec((await disclosure.textContent()) ?? '');
    expect(versions, 'the disclosure names both schema versions').not.toBeNull();
    const portfolio = await download(page, 'portfolio.yml');
    const site = await download(page, 'site.yml');
    expect([portfolio.name, site.name]).toEqual(['portfolio.yml', 'site.yml']);
    const read = { portfolio: parse(portfolio.text), site: parse(site.text) } as Record<
      'portfolio' | 'site',
      Record<string, unknown>
    >;
    expect(read.portfolio.schemaVersion).toBe(Number(versions![1]));
    expect(read.site.schemaVersion).toBe(Number(versions![2]));
    // The sample's own documents: the portfolio names its person, the site has its appearance.
    expect(read.portfolio.identity).toEqual(expect.objectContaining({ name: expect.any(String) }));
    expect(read.site.appearance).toEqual(expect.any(Object));
    // Still the split.
    await expect(preview(page).locator('iframe')).toHaveCount(1);
  },
);

test(
  "the drop zone's Choose two files opens the picker for two files, and the pair it takes shows in /preview/local in the same split",
  { annotation: ANNOTATION },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/studio#content');
    await expect(rail(page)).toBeVisible();
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      rail(page).getByRole('button', { name: 'Choose two files' }).click(),
    ]);
    expect(chooser.isMultiple()).toBe(true);
    await chooser.setFiles([EXAMPLE.portfolio, EXAMPLE.site]);
    const report = rail(page).locator('.studio-import__report');
    await expect(report).toHaveAttribute('data-import', 'imported');
    await expect(report.locator('[role="status"]')).toContainText('Imported.');
    const local = preview(page).locator('[data-source="local"]');
    await expect(local).toHaveAttribute('data-phase', 'ready');
    await expect(local.locator(DEMO_FRAME)).toHaveAttribute(
      'src',
      /^\/preview\/local#nonce=[A-Za-z0-9_-]{22}$/,
    );
    await expect(rail(page)).toContainText('Writes your imported documents as two YAML files.');
    await openDockMore(page);
    await expect(page.getByRole('group', { name: 'Content source' })).toContainText('Your import');
  },
);

test(
  'two files dropped on the drop zone import as the button’s pick does, and the zone shows the drag while it lasts',
  { annotation: ANNOTATION },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/studio#content');
    const zone = rail(page).locator('.studio-drop');
    await expect(zone).toBeVisible();
    const texts = [readFileSync(EXAMPLE.portfolio, 'utf8'), readFileSync(EXAMPLE.site, 'utf8')];
    const transfer = await page.evaluateHandle(([portfolio, site]) => {
      const data = new DataTransfer();
      data.items.add(new File([portfolio!], 'portfolio.yml', { type: 'application/yaml' }));
      data.items.add(new File([site!], 'site.yml', { type: 'application/yaml' }));
      return data;
    }, texts);
    await zone.dispatchEvent('dragenter', { dataTransfer: transfer });
    await zone.dispatchEvent('dragover', { dataTransfer: transfer });
    await expect(zone).toHaveAttribute('data-over', 'true');
    await zone.dispatchEvent('drop', { dataTransfer: transfer });
    await expect(zone).not.toHaveAttribute('data-over', 'true');
    const report = rail(page).locator('.studio-import__report');
    await expect(report).toHaveAttribute('data-import', 'imported');
    await expect(preview(page).locator('[data-source="local"]')).toHaveAttribute(
      'data-phase',
      'ready',
    );
  },
);
