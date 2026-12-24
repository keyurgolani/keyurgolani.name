import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import { openDockStudio, saveState, setting, status } from '../harness/studio-dock';
import { grantFrame, stage } from '../harness/studio-preview';

// Roll, locks and Looks in the dock (Studio v1.1, §5.3.3–5.3.5): a new whole look in one press,
// announced, saved and undone in one step; locks Roll and Looks keep, kept per browser and never
// in the draft; Looks in pictures and words; and neither ever changes who visitors can change.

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

/** The working draft's site text, read from the open page as Studio reads it. */
const siteText = (page: Page) =>
  page.evaluate(async () => {
    const response = await fetch('/api/studio/draft.getWorking');
    const body = (await response.json()) as {
      data: { draft: { documents: { site: { sourceText: string } } } | null };
    };
    return body.data.draft?.documents.site.sourceText ?? '';
  });

/** The appearance the working draft saves, axis by axis. */
async function appearance(page: Page): Promise<Record<string, string>> {
  const text = await siteText(page);
  const block = /\nappearance:\n((?: {2}\S.*\n)+)/.exec(text)?.[1] ?? '';
  return Object.fromEntries(
    [...block.matchAll(/^ {2}(\w+): (.+)$/gm)].map(([, axis, value]) => [axis, value]),
  );
}

/** The visitor controls the working draft saves. */
async function controls(page: Page): Promise<string> {
  return /\nvisitorControls:\n((?: {2}\S.*\n)+)/.exec(await siteText(page))?.[1] ?? '';
}

const roll = (page: Page) =>
  page.getByRole('navigation', { name: 'Look' }).getByRole('button', { name: 'Roll', exact: true });
const lock = (page: Page, name: string) =>
  page.getByRole('button', { name: `Lock ${name}`, exact: true });

async function open(page: Page, app: Parameters<typeof seedDraft>[0], name: string) {
  const draft = await seedDraft(app, name, SITE);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDockStudio(page, app, secret.password);
  await grantFrame(page);
  await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
  return draft;
}

test(
  'Roll makes a new whole look in one press, announces it, autosaves it, and Undo brings the last one back',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Roll');
    const before = await appearance(page);
    await roll(page).click();
    await expect(status(page)).toHaveText(/^Rolled: .+\.$/);
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    const rolled = await appearance(page);
    expect(rolled).not.toEqual(before);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 2}`);
    expect(await appearance(page)).toEqual(before);
  },
);

test(
  'Roll keeps every locked setting, and with all five locked it is disabled with its reason',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Locks');
    await lock(page, 'Colors').click();
    await expect(lock(page, 'Colors')).toHaveAttribute('aria-pressed', 'true');
    const before = await appearance(page);
    await roll(page).click();
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    const rolled = await appearance(page);
    expect(rolled.colorScheme).toBe(before.colorScheme);
    for (const name of ['Layout', 'Fonts', 'Style', 'Light & dark']) await lock(page, name).click();
    await expect(roll(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(roll(page)).toHaveAccessibleDescription('Everything is locked.');
    // Its reason shows on focus, as a tip, not only to a pointer's title (§5.3.3).
    const why = page.locator('#studio-dock-roll-why');
    await expect(why).toBeHidden();
    await roll(page).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(roll(page)).toBeFocused();
    await expect(why).toBeVisible();
    await expect(why).toHaveText('Everything is locked.');
    // Held, a press does nothing (Playwright waits on an aria-disabled button, so it's forced).
    await roll(page).click({ force: true });
    await page.waitForTimeout(800);
    expect(await appearance(page)).toEqual(rolled);
  },
);

test(
  'locks survive a reload in this browser, and are not in the draft',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Kept');
    const before = await siteText(page);
    await lock(page, 'Fonts').click();
    await page.reload();
    await expect(lock(page, 'Fonts')).toHaveAttribute('aria-pressed', 'true');
    // The draft is as it was: a lock is this browser's, never the site's.
    expect(await siteText(page)).toBe(before);
    await lock(page, 'Fonts').click();
    await expect(lock(page, 'Fonts')).toHaveAttribute('aria-pressed', 'false');
  },
);

test(
  'Looks lists Your look, the curated looks this build can show, and Roll a new look; picking one keeps the locked settings',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Looks');
    const before = await appearance(page);
    await lock(page, 'Fonts').click();
    await page.getByRole('button', { name: 'Looks', exact: true }).click();
    const looks = page.getByRole('dialog', { name: 'Looks' });
    await expect(looks).toBeVisible();
    const cards = looks.locator('.studio-look__name');
    await expect(cards.first()).toHaveText('Your look');
    await expect(cards.last()).toHaveText('Roll a new look');
    expect(await cards.count()).toBeGreaterThanOrEqual(11);
    const name = (await cards.nth(1).textContent())!;
    await looks.getByRole('button', { name, exact: true }).click();
    await expect(status(page)).toHaveText(`${name} applied.`);
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    const applied = await appearance(page);
    expect(applied.typography).toBe(before.typography);
    expect(applied).not.toEqual(before);
  },
);

test(
  'Roll and Looks never change who visitors can change',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Visitors');
    const before = await controls(page);
    await roll(page).click();
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    expect(await controls(page)).toBe(before);
    await page.getByRole('button', { name: 'Looks', exact: true }).click();
    const looks = page.getByRole('dialog', { name: 'Looks' });
    await looks.locator('.studio-look').nth(2).click();
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 2}`);
    expect(await controls(page)).toBe(before);
  },
);

test(
  'a retired value in the draft shows as its survivor in the dock, and Roll replaces it only when unlocked',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    // A retired design language id, as the catalog's aliases name it (LANG-1).
    const retired = SITE.replace(
      'designLanguage: platform-neutral',
      'designLanguage: ant-inspired',
    );
    const draft = await seedDraft(app, 'Rowan Retired', retired);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password);
    await expect(setting(page, 'Style')).toHaveAccessibleName(/^Style\s*:\s*\S/);
    await lock(page, 'Style').click();
    await roll(page).click();
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    expect((await appearance(page)).designLanguage).toBe('ant-inspired');
    await lock(page, 'Style').click();
    // Roll may draw the survivor itself, which the dock already shows, and that save rightly
    // leaves the retired id. So this Roll takes the first option of every list.
    await page.evaluate(() => {
      Math.random = () => 0;
    });
    await roll(page).click();
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 2}`);
    expect((await appearance(page)).designLanguage).not.toBe('ant-inspired');
  },
);
