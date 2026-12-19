import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import { axeFor } from '../quality/lib/axe';
import {
  contrastOn,
  currentSection,
  luminanceOf,
  openDockStudio,
  standsOff,
  status,
  type Edge,
} from '../harness/studio-dock';

// Publish and Checks in the dock shell (Studio v1.1, §5.6): Publish carries the findings count
// and stays available while a finding blocks, the dialog showing the blocking items first and
// holding the publish; See all checks and More › Checks open one list, a finding a line, its
// Fix going to Content; and Publish still publishes.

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

/** The top bar's Publish, whatever count it carries. */
const publishButton = (page: Page) => page.locator('[data-slot="publish"] button');
const dialog = (page: Page) => page.locator('dialog.studio-publish');
const checks = (page: Page) => page.getByRole('region', { name: 'Checks' });

test(
  'Publish carries the findings count, and a blocking finding holds the publish inside the dialog, never the button',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, '', SITE);
    await openDockStudio(page, app, secret.password);
    await expect(publishButton(page)).toHaveAccessibleName(/^Publish, \d+ checks? found$/);
    await expect(publishButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await publishButton(page).click();
    await expect(dialog(page)).toBeVisible();
    const blocking = dialog(page).getByRole('list', { name: 'What blocks publishing' });
    await expect(blocking.getByRole('listitem').first()).toBeVisible();
    await expect(
      dialog(page).getByRole('button', { name: /^Publish (?:revision|draft) \d+$/ }),
    ).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
  },
);

test(
  'See all checks and More › Checks open the same list; Fix opens the entry that holds the finding and focuses its field',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, '', SITE);
    await openDockStudio(page, app, secret.password);
    await publishButton(page).click();
    await dialog(page).getByRole('button', { name: 'See all checks' }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(checks(page)).toBeVisible();
    await expect(page).toHaveURL(/#validation$/);
    const seen = await checks(page).getByRole('listitem').count();
    expect(seen).toBeGreaterThan(0);
    await checks(page).getByRole('button', { name: 'Close', exact: true }).click();
    await expect(checks(page)).toBeHidden();
    await expect(currentSection(page)).toHaveText('Look');
    // More › Checks: the same list.
    await page.locator('summary', { hasText: 'More' }).click();
    await page.getByRole('button', { name: 'Checks', exact: true }).click();
    await expect(checks(page)).toBeVisible();
    await expect(checks(page).getByRole('listitem')).toHaveCount(seen);
    // Each line is one finding in plain words, its details closed until asked.
    await expect(checks(page).locator('details[open]')).toHaveCount(0);
    // Fix: to the entry in Content that holds it, on its field (the blank name: You's Name).
    await checks(page).getByRole('button', { name: /^Fix/ }).first().click();
    await expect(currentSection(page)).toHaveText('Content');
    const drawer = page.getByRole('complementary', { name: 'Content' });
    await expect(drawer.getByRole('heading', { name: 'You', exact: true })).toBeVisible();
    await expect(drawer.getByLabel(/^Name\b/)).toBeFocused();
  },
);

test(
  'Publish publishes from the dock shell, its dialog names the live revision and the draft that replaces it, and the status says what the store did',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await seedDraft(app, 'Rowan Dock Publish', SITE);
    await openDockStudio(page, app, secret.password);
    await publishButton(page).click();
    const asked = page.getByRole('dialog', { name: `Publish draft ${draft.version}?` });
    await expect(asked).toBeVisible();
    await expect(asked).toContainText(
      /It becomes (?:revision \d+|a new revision) and replaces revision/,
    );
    await expect(asked.getByRole('button', { name: 'Keep editing' })).toBeFocused();
    // The dialog itself, which no quality state's query opens, under axe (Phase 4, B2).
    expect((await axeFor(page).include('dialog[open]').analyze()).violations).toEqual([]);
    await asked.getByRole('button', { name: /^Publish (?:revision|draft) \d+$/ }).click();
    await expect(status(page)).toHaveText(
      /^Published: the store made revision rev_[0-9a-f]{12} live\./,
    );
    await expect(asked).toBeHidden();
    await expect(page.locator('.studio-dock-shell__stage')).toBeVisible();
  },
);

test(
  '#validation lands on Look with Checks open',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Checks', SITE);
    await openDockStudio(page, app, secret.password, '#validation');
    await expect(currentSection(page)).toHaveText('Look');
    await expect(checks(page)).toBeVisible();
  },
);

test(
  "Publish's dialog wears Studio's look, light and dark: Keep editing and Publish read as buttons, and the dialog follows the system",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Dialog Look', SITE);
    await openDockStudio(page, app, secret.password);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await publishButton(page).click();
      await expect(dialog(page)).toBeVisible();
      const looks = await dialog(page).evaluate((element) => {
        const edge = (node: Element) => {
          const style = getComputedStyle(node);
          return {
            fill: style.backgroundColor,
            line: style.borderTopColor,
            width: Number.parseFloat(style.borderTopWidth) || 0,
            ink: style.color,
          };
        };
        const buttons = [...element.querySelectorAll('.studio-publish__actions button')];
        return {
          inScope: element.closest('.studio-shell--workspace') !== null,
          ground: getComputedStyle(element).backgroundColor,
          keep: edge(buttons[0]!),
          go: edge(buttons[1]!),
        };
      });
      expect(looks.inScope).toBe(true);
      if (scheme === 'dark') expect(luminanceOf(looks.ground)).toBeLessThan(0.1);
      else expect(luminanceOf(looks.ground)).toBeGreaterThan(0.8);
      // Keep editing has its edge; Publish is filled, 3:1 off the dialog, its words readable.
      expect(looks.keep.width).toBeGreaterThanOrEqual(1);
      expect(contrastOn(looks.keep.line, looks.ground)).toBeGreaterThan(1.1);
      expect(standsOff(looks.go as Edge, looks.ground)).toBeGreaterThanOrEqual(3);
      expect(contrastOn(looks.go.ink, looks.go.fill)).toBeGreaterThanOrEqual(4.5);
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toBeHidden();
    }
  },
);

test(
  'Checks opened from Content closes back to Content',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Checks Back', SITE);
    await openDockStudio(page, app, secret.password, '#content');
    await expect(page.locator('aside.studio-drawer')).toBeVisible();
    await page.locator('details.studio-more summary').click();
    await page.getByRole('button', { name: 'Checks', exact: true }).click();
    await expect(checks(page)).toBeVisible();
    await checks(page).getByRole('button', { name: 'Close' }).click();
    await expect(currentSection(page)).toHaveText('Content');
    await expect(page.locator('aside.studio-drawer')).toBeVisible();
    await expect(page).toHaveURL(/#content$/);
  },
);
