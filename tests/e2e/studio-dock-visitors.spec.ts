import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import { openDockStudio, openTray, saveState } from '../harness/studio-dock';

// Visitors can change (Studio v1.1, §5.3.6): one setting under More, the five settings with a
// switch each, exactly the site's visitorControls, saved as any change is; no tray has one.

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

const siteText = (page: Page) =>
  page.evaluate(async () => {
    const response = await fetch('/api/studio/draft.getWorking');
    const body = (await response.json()) as {
      data: { draft: { documents: { site: { sourceText: string } } } | null };
    };
    return body.data.draft?.documents.site.sourceText ?? '';
  });

async function openVisitors(page: Page) {
  await page.locator('summary', { hasText: 'More' }).click();
  await page.getByRole('button', { name: 'Visitors can change', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Visitors can change' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test(
  "More › Visitors can change lists the five settings with a switch each, matching the draft's visitorControls",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Visitors', SITE);
    await openDockStudio(page, app, secret.password);
    const dialog = await openVisitors(page);
    const switches = dialog.getByRole('switch');
    await expect(switches).toHaveText(['Layout', 'Colors', 'Fonts', 'Style', 'Light & dark']);
    const checked = await switches.evaluateAll((all) =>
      all.map((each) => each.getAttribute('aria-checked')),
    );
    expect(checked).toEqual(['false', 'true', 'false', 'false', 'true']);
  },
);

test(
  'turning one on autosaves visitorControls for that setting as selectable and leaves the selection alone',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await seedDraft(app, 'Rowan Choose', SITE);
    await openDockStudio(page, app, secret.password);
    const before = /\nappearance:\n((?: {2}\S.*\n)+)/.exec(await siteText(page))?.[1];
    const dialog = await openVisitors(page);
    await dialog.getByRole('switch', { name: 'Fonts' }).click();
    await expect(dialog.getByRole('switch', { name: 'Fonts' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    const text = await siteText(page);
    expect(text).toMatch(/\nvisitorControls:\n(?: {2}\S.*\n)* {2}typography: selectable\n/);
    expect(/\nappearance:\n((?: {2}\S.*\n)+)/.exec(text)?.[1]).toBe(before);
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();
  },
);

test(
  'no tray carries a visitor switch any more',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Trays', SITE);
    await openDockStudio(page, app, secret.password);
    for (const name of ['Layout', 'Colors', 'Fonts', 'Style', 'Light & dark'] as const) {
      const tray = await openTray(page, name);
      await expect(tray.getByText('Let visitors choose')).toHaveCount(0);
    }
  },
);
