import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import {
  contrastOn,
  luminanceOf,
  openDockStudio,
  openTray,
  saveState,
  standsOff,
  type Edge,
} from '../harness/studio-dock';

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

test(
  "Visitors can change wears Studio's look, light and dark: each switch's track stands 3:1 off its ground on and off, a focused switch shows its ring, and Done is a button",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Switches', SITE);
    await openDockStudio(page, app, secret.password);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const dialog = await openVisitors(page);
      const looks = await dialog.evaluate((element) => {
        const edge = (node: Element) => {
          const style = getComputedStyle(node);
          return {
            fill: style.backgroundColor,
            line: style.borderTopColor,
            width: Number.parseFloat(style.borderTopWidth) || 0,
          };
        };
        const switches = [...element.querySelectorAll('[role="switch"]')];
        const on = switches.find((each) => each.getAttribute('aria-checked') === 'true')!;
        const off = switches.find((each) => each.getAttribute('aria-checked') === 'false')!;
        const done = [...element.querySelectorAll('button')].find(
          (each) => each.textContent?.trim() === 'Done',
        )!;
        return {
          inScope: element.closest('.studio-shell--workspace') !== null,
          ground: getComputedStyle(element).backgroundColor,
          on: {
            track: edge(on.querySelector('.studio-switch__track')!),
            ground: getComputedStyle(on).backgroundColor,
          },
          off: {
            track: edge(off.querySelector('.studio-switch__track')!),
            ground: getComputedStyle(off).backgroundColor,
          },
          done: edge(done),
          doneInk: getComputedStyle(done).color,
        };
      });
      expect(looks.inScope).toBe(true);
      // The dialog follows the system: light on a light system, dark on a dark one.
      if (scheme === 'dark') expect(luminanceOf(looks.ground)).toBeLessThan(0.1);
      else expect(luminanceOf(looks.ground)).toBeGreaterThan(0.8);
      expect(standsOff(looks.on.track as Edge, looks.on.ground)).toBeGreaterThanOrEqual(3);
      expect(standsOff(looks.off.track as Edge, looks.off.ground)).toBeGreaterThanOrEqual(3);
      // On and off differ at a glance: the tracks don't look alike.
      expect(contrastOn(looks.on.track.fill, looks.off.track.fill)).toBeGreaterThanOrEqual(3);
      // Done is a button, not a word: an edge or a fill, with its ink readable on it.
      expect(looks.done.width >= 1 || standsOff(looks.done as Edge, looks.ground) > 1.1).toBe(
        true,
      );
      expect(contrastOn(looks.doneInk, looks.ground)).toBeGreaterThanOrEqual(4.5);
      // A switch reached by keyboard shows its ring, 3:1 on the dialog.
      await page.keyboard.press('Tab');
      const ring = await page.evaluate(() => {
        const focused = document.activeElement!;
        const style = getComputedStyle(focused);
        return {
          role: focused.getAttribute('role'),
          outline: style.outlineStyle,
          width: Number.parseFloat(style.outlineWidth) || 0,
          color: style.outlineColor,
          ground: getComputedStyle(focused.closest('dialog')!).backgroundColor,
        };
      });
      expect(ring.role).toBe('switch');
      expect(ring.outline).not.toBe('none');
      expect(ring.width).toBeGreaterThanOrEqual(2);
      expect(contrastOn(ring.color, ring.ground)).toBeGreaterThanOrEqual(3);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
  },
);
