import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import { openDockStudio, saveNow, saveState } from '../harness/studio-dock';
import { grantFrame, stage } from '../harness/studio-preview';

// Content in the dock shell (Studio v1.1, §5.4.1): a drawer of the site's sections. Its list is
// You, Works, then each section with one line of what a visitor reads there, and Find a field;
// an entry shows only its fields, the most-used first and the rest under More fields, with its
// findings first; the frame scrolls to the section and outlines it; the entry is in the URL.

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

/** A portfolio with a hero, About, Now and two works. `about` is About's body. */
const portfolio = (name: string, about = `Hi from ${name}.`) => `schemaVersion: 3
locale: en
direction: ltr
identity:
  name: ${name}
  tagline: Draws calm maps.
  pronouns: they/them
works:
  - id: atlas
    title: Atlas
    medium: software
  - id: beacon
    title: Beacon
    medium: software
sections:
  - kind: hero
    id: top
    tagline: I build calm software.
  - kind: lede
    id: about
    title: About
    body: ${JSON.stringify(about)}
  - kind: now
    id: now
    title: Now
    body: Writing Studio v1.1.
`;

const drawer = (page: Page) => page.getByRole('complementary', { name: 'Content' });
const entryNames = (page: Page) => drawer(page).locator('.studio-drawer__entry-name');

async function open(
  page: Page,
  app: Parameters<typeof seedDraft>[0],
  name: string,
  {
    about,
    size = { width: 1440, height: 900 },
  }: { about?: string; size?: { width: number; height: number } } = {},
) {
  const draft = await seedDraft(app, name, SITE, portfolio(name, about));
  await page.setViewportSize(size);
  await openDockStudio(page, app, secret.password, '#content');
  await expect(drawer(page)).toBeVisible();
  return draft;
}

/** Opens the drawer entry named `name` from the list. */
async function openEntry(page: Page, name: string) {
  await drawer(page)
    .getByRole('button', { name: new RegExp(`^${name}\\b`) })
    .click();
  await expect(drawer(page).getByRole('heading', { name, exact: true })).toBeVisible();
}

test(
  'Content opens on the list: You, Works, then each section with its summary, and Find a field',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan List');
    await expect(entryNames(page)).toHaveText(['You', 'Works', 'Hero', 'About', 'Now']);
    await expect(drawer(page).locator('.studio-drawer__entry-summary').nth(2)).toHaveText(
      'I build calm software.',
    );
    await expect(drawer(page).getByRole('searchbox', { name: 'Find a field' })).toBeVisible();
    // The list holds no field.
    await expect(drawer(page).locator('[data-pointer] input, [data-pointer] textarea')).toHaveCount(
      0,
    );
  },
);

test(
  'opening a section shows only its fields, scrolls the frame to it and outlines it, and All sections goes back',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Section');
    await grantFrame(page);
    await openEntry(page, 'About');
    await expect(drawer(page).getByLabel(/^Body\b/)).toBeVisible();
    await expect(drawer(page).getByLabel('Tagline', { exact: true })).toHaveCount(0);
    await expect(page.getByTestId('preview-focus')).toBeVisible();
    await drawer(page).getByRole('link', { name: 'All sections' }).click();
    await expect(entryNames(page)).toHaveCount(5);
  },
);

test(
  'a section that holds findings is marked with their count and lists them first when opened, with no banner over the fields',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Findings', { about: '' });
    const about = drawer(page).getByRole('button', { name: /^About\b/ });
    await expect(about.locator('.studio-drawer__mark')).toHaveText('1');
    await expect(about).toHaveAccessibleName(/1 finding/);
    await openEntry(page, 'About');
    const findings = drawer(page).locator('.studio-drawer__findings li');
    await expect(findings).toHaveCount(1);
    // First in the entry, before its fields; and nothing over the list of sections.
    const [list, body] = await Promise.all([
      drawer(page).locator('.studio-drawer__findings').boundingBox(),
      drawer(page).getByLabel(/^Body\b/).boundingBox(),
    ]);
    expect(list!.y).toBeLessThan(body!.y);
    await drawer(page).getByRole('link', { name: 'All sections' }).click();
    await expect(drawer(page).locator('.studio-drawer__findings')).toHaveCount(0);
  },
);

test(
  'Find a field opens the entry, More fields too, and focuses the field',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Find');
    await drawer(page).getByRole('searchbox', { name: 'Find a field' }).fill('pronouns');
    await drawer(page)
      .getByRole('button', { name: /^You · Pronouns/ })
      .click();
    const pronouns = drawer(page).getByLabel('Pronouns', { exact: true });
    await expect(pronouns).toBeFocused();
    await expect(drawer(page).locator('details.studio-drawer__more')).toHaveAttribute('open', '');
    await expect(drawer(page).getByRole('heading', { name: 'You', exact: true })).toBeVisible();
  },
);

test(
  'a field edit in an entry autosaves as typed text does',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await open(page, app, 'Rowan Edit');
    await openEntry(page, 'You');
    await drawer(page).getByLabel('Tagline', { exact: true }).fill('Draws calmer maps.');
    await saveNow(page);
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
  },
);

test(
  'the entry is in the URL: a reload, Back and a link land on it',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Url');
    await openEntry(page, 'About');
    await expect(page).toHaveURL(/#content\/section%3Aabout$/);
    await page.reload();
    await expect(drawer(page).getByRole('heading', { name: 'About', exact: true })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/#content$/);
    await expect(entryNames(page)).toHaveCount(5);
    await page.goto('/studio#content/section%3Anow');
    await expect(drawer(page).getByRole('heading', { name: 'Now', exact: true })).toBeVisible();
  },
);

test(
  'on a phone the drawer is a sheet, an entry its own view, and Find a field and All sections reach every field',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Phone Drawer', { size: { width: 390, height: 844 } });
    await expect(entryNames(page)).toHaveText(['You', 'Works', 'Hero', 'About', 'Now']);
    await openEntry(page, 'Hero');
    const tagline = drawer(page).getByLabel('Tagline', { exact: true });
    await tagline.scrollIntoViewIfNeeded();
    await expect(tagline).toBeInViewport();
    await drawer(page).getByRole('link', { name: 'All sections' }).click();
    await drawer(page).getByRole('searchbox', { name: 'Find a field' }).fill('location');
    await drawer(page)
      .getByRole('button', { name: /^You · Location/ })
      .click();
    await expect(drawer(page).getByLabel('Location', { exact: true })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await expect(stage(page)).toBeAttached();
  },
);
