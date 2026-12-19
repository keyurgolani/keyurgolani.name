import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import {
  contentDrawer,
  editAsFile,
  fileEditor,
  openDockStudio,
  saveState,
} from '../harness/studio-dock';

// Edit as file (Studio v1.1, §5.4.1): Content's source mode, now under More, full width, with how
// the fields edit the documents. Typed text autosaves as a field's does, and a document that
// doesn't read still saves, the drawer saying so.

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

const portfolio = (page: Parameters<typeof fileEditor>[0]) =>
  fileEditor(page).getByLabel(/^portfolio\.(?:yml|json)$/);
const site = (page: Parameters<typeof fileEditor>[0]) =>
  fileEditor(page).getByLabel(/^site\.(?:yml|json)$/);

test(
  'More › Edit as file opens the documents full width, with how the fields edit them, and Back to Content returns',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan File', SITE);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password, '#content');
    await editAsFile(page);
    await expect(portfolio(page)).toBeVisible();
    await expect(site(page)).toBeVisible();
    await expect(fileEditor(page).getByText('How the fields edit portfolio.yml')).toBeVisible();
    await expect(page.locator('.studio-dock-shell__stage')).toBeHidden();
    await expect(contentDrawer(page)).toHaveCount(0);
    const box = (await fileEditor(page).boundingBox())!;
    expect(box.width).toBeGreaterThan(1440 * 0.7);
    await expect(page).toHaveURL(/#content\/file$/);
    await fileEditor(page).getByRole('link', { name: 'Back to Content' }).click();
    await expect(contentDrawer(page)).toBeVisible();
    await expect(page).toHaveURL(/#content$/);
  },
);

test(
  'text typed as file autosaves after its pause and on blur, as a field does',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await seedDraft(app, 'Rowan File Save', SITE);
    await openDockStudio(page, app, secret.password, '#content/file');
    await expect(fileEditor(page)).toBeVisible();
    const text = await portfolio(page).inputValue();
    await portfolio(page).fill(`${text}# after a pause\n`);
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`, {
      timeout: 8000,
    });
    await portfolio(page).fill(`${text}# after a pause\n# on blur\n`);
    await site(page).focus();
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 2}`);
  },
);

test(
  "YAML that doesn't read still saves, the drawer says so and links Edit as file, and Publish holds",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await seedDraft(app, 'Rowan Broken', SITE);
    await openDockStudio(page, app, secret.password, '#content/file');
    const text = await portfolio(page).inputValue();
    await portfolio(page).fill(`${text}identity: [\n`);
    await site(page).focus();
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    await fileEditor(page).getByRole('link', { name: 'Back to Content' }).click();
    await expect(contentDrawer(page)).toContainText(/portfolio\.yml doesn't read as YAML/);
    await contentDrawer(page).getByRole('button', { name: 'Edit as file' }).click();
    await expect(fileEditor(page)).toBeVisible();
    // Nothing typed is lost.
    await expect(portfolio(page)).toHaveValue(`${text}identity: [\n`);
    await page.locator('[data-slot="publish"] button').click();
    const go = page.locator('dialog.studio-publish .studio-publish__actions button').nth(1);
    await expect(go).toHaveAttribute('aria-disabled', 'true');
  },
);

test(
  '#content/file lands on Edit as file, and Content has no Fields or Source toggle',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan File Land', SITE);
    await openDockStudio(page, app, secret.password, '#content/file');
    await expect(fileEditor(page)).toBeVisible();
    await page.goto('/studio#content');
    await expect(contentDrawer(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Fields', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Source', exact: true })).toHaveCount(0);
  },
);
