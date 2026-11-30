import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { publish, seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import { openDockStudio, saveNow, saveState, workingPortfolio } from '../harness/studio-dock';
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
  'Content opens on the list: You, Works, Evidence, Chronology, then each section with its summary, and Find a field',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan List');
    await expect(entryNames(page)).toHaveText([
      'You',
      'Works',
      'Evidence',
      'Chronology',
      'Hero',
      'About',
      'Now',
    ]);
    await expect(drawer(page).locator('.studio-drawer__entry-summary').nth(4)).toHaveText(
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
    await expect(entryNames(page)).toHaveCount(7);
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
      drawer(page)
        .getByLabel(/^Body\b/)
        .boundingBox(),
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
    await expect(entryNames(page)).toHaveCount(7);
    await page.goto('/studio#content/section%3Anow');
    await expect(drawer(page).getByRole('heading', { name: 'Now', exact: true })).toBeVisible();
  },
);

test(
  'on a phone the drawer is a sheet, an entry its own view, and Find a field and All sections reach every field',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Phone Drawer', { size: { width: 390, height: 844 } });
    await expect(entryNames(page)).toHaveText([
      'You',
      'Works',
      'Evidence',
      'Chronology',
      'Hero',
      'About',
      'Now',
    ]);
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

/** A live revision of `name`'s portfolio and no working draft, as after a publish. */
async function liveOnly(app: Parameters<typeof seedDraft>[0], name: string) {
  await publish(app, await seedDraft(app, name, SITE, portfolio(name)));
}

test(
  "with no draft, Content shows the live revision's fields, and the first edit starts the draft with it",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await liveOnly(app, 'Rowan Live');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password, '#content/you');
    await expect(drawer(page).getByRole('heading', { name: 'You', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /start a draft/i })).toHaveCount(0);
    const tagline = drawer(page).getByLabel('Tagline', { exact: true });
    await expect(tagline).toHaveValue('Draws calm maps.');
    await expect(tagline).toBeEditable();
    expect(await workingPortfolio(page)).toBeNull();
    await tagline.fill('Draws calmer maps.');
    await saveNow(page);
    await expect(saveState(page)).toContainText(/Draft saved, version \d+/);
    await expect
      .poll(async () => (await workingPortfolio(page)) ?? '')
      .toContain('Draws calmer maps.');
  },
);

test(
  'a first text edit while another tab started the draft writes nothing over it and keeps the text as a conflict',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await liveOnly(app, 'Rowan Race');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password, '#content/you');
    const tagline = drawer(page).getByLabel('Tagline', { exact: true });
    await expect(tagline).toHaveValue('Draws calm maps.');
    // Another tab starts the draft, and saves its own text, before this one's first edit.
    await seedDraft(
      app,
      'Rowan Race',
      SITE,
      portfolio('Rowan Race').replace('Draws calm maps.', 'Their tagline.'),
    );
    await tagline.fill('My tagline.');
    await saveNow(page);
    const panel = page.getByRole('region', { name: /^Version \d+ was saved first$/ });
    await expect(panel).toBeVisible();
    await expect(saveState(page)).toContainText('Not saved');
    // Theirs stays the store's, and this tab's text stays here.
    expect(await workingPortfolio(page)).toContain('Their tagline.');
    await expect(tagline).toHaveValue('My tagline.');
    // Keep my changes saves this tab's text over the draft it met.
    await panel.getByRole('button', { name: 'Keep my changes' }).click();
    await expect(panel).toBeHidden();
    await expect(saveState(page)).toContainText(/Draft saved, version \d+/);
    await expect.poll(async () => (await workingPortfolio(page)) ?? '').toContain('My tagline.');
  },
);

test(
  "a first text edit after another tab published writes nothing over what's live now, and keeps the text as a conflict (the review's I4)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await liveOnly(app, 'Rowan Publish Race');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password, '#content/you');
    const tagline = drawer(page).getByLabel('Tagline', { exact: true });
    await expect(tagline).toHaveValue('Draws calm maps.');
    // Another tab publishes a newer revision before this one's first edit.
    await publish(
      app,
      await seedDraft(
        app,
        'Rowan Publish Race',
        SITE,
        portfolio('Rowan Publish Race').replace('Draws calm maps.', 'Their tagline.'),
      ),
    );
    await tagline.fill('My tagline.');
    await saveNow(page);
    const panel = page.getByRole('region', { name: /^Version \d+ was saved first$/ });
    await expect(panel).toBeVisible();
    // The draft holds what's live now; this tab's text, edited from the older one, stays here.
    await expect.poll(async () => (await workingPortfolio(page)) ?? '').toContain('Their tagline.');
    expect(await workingPortfolio(page)).not.toContain('My tagline.');
    await expect(tagline).toHaveValue('My tagline.');
  },
);

test(
  "a live revision that fails to read says so, with Try again, never that nothing is live (the review's M10)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await liveOnly(app, 'Rowan Live Fails');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route('**/api/studio/revision.get**', (route) => route.abort());
    await openDockStudio(page, app, secret.password, '#content');
    await expect(page.getByText("The live revision couldn't be read")).toBeVisible();
    await expect(page.getByText('Nothing is live yet')).toHaveCount(0);
    await page.unroute('**/api/studio/revision.get**');
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await expect(drawer(page).getByRole('button', { name: /^You\b/ })).toBeVisible();
  },
);

test(
  "a text save shows Updating the preview… on the frame until it reloads on the new text (the review's 6d)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Cue', SITE, portfolio('Rowan Cue'));
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password, '#content/you');
    const cue = page.locator('.studio-dock-shell__updating');
    await expect(cue).toHaveCount(0);
    // A local frame reloads in a moment, so the cue is caught as it comes, not polled for.
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { cueSeen: string[] }).cueSeen = seen;
      new MutationObserver(() => {
        const text = document.querySelector('.studio-dock-shell__updating')?.textContent;
        if (text && !seen.includes(text)) seen.push(text);
      }).observe(document.body, { subtree: true, childList: true });
    });
    const tagline = drawer(page).getByLabel('Tagline', { exact: true });
    await tagline.fill('Draws calmer maps.');
    await tagline.press('Tab');
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { cueSeen: string[] }).cueSeen))
      .toEqual(['Updating the preview…']);
    // Gone once the frame settles on the new text.
    await expect(cue).toHaveCount(0, { timeout: 15_000 });
  },
);

test(
  'a task query stands in for the fragment: ?task=content/you opens Content on the You entry, and ?task=content/file on Edit as file, as #11’s quality states load them (Phase 4, B2)',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Query', SITE, portfolio('Rowan Query'));
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password, '?task=content/you');
    await expect(drawer(page).getByRole('heading', { name: 'You', exact: true })).toBeVisible();
    await page.goto('/studio?task=content/file');
    await expect(page.getByRole('textbox', { name: /portfolio/i }).first()).toBeVisible();
  },
);
