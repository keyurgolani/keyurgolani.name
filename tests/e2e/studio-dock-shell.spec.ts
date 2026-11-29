import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { publish, seedDraft, signIn } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import {
  currentSection,
  openDockStudio,
  sections,
  toggleReducedMotionByKeyboard,
} from '../harness/studio-dock';
import { axeFor } from '../quality/lib/axe';

// Studio v1.1's dock shell, Owner Studio since Phase 1's flip: one top bar with Look, Content
// and History, the classic task names still landing, History's timeline, axe, and Sign out with
// and without script.

const STUDIO = { type: 'route', description: '/studio' };

const secret = ownerSecret();
test.use({ appOptions: ownerApp(secret.hash) });
test.describe.configure({ mode: 'serial' });

test(
  '/studio is the dock shell with no switch, and ?shell=classic is ignored',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Flip');
    await signIn(page, app, secret.password);
    await expect(page.locator('.studio-dock-shell')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Studio tasks' })).toHaveCount(0);
    await page.goto('/studio?shell=classic');
    await expect(page.locator('.studio-dock-shell')).toBeVisible();
    await expect(page.locator('.studio-state__lines')).toHaveCount(0);
  },
);

test(
  'a fresh tab lands on Look, its hash or the kept section wins, and every legacy task name lands (OWN-3)',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Dock');
    await openDockStudio(page, app, secret.password);
    await expect(currentSection(page)).toHaveText('Look');
    await expect(sections(page).getByRole('link')).toHaveText(['Look', 'Content', 'History']);
    for (const [hash, section] of [
      ['#history', 'History'],
      ['#content', 'Content'],
      ['#appearance', 'Look'],
      ['#case-studies', 'Content'],
      ['#media', 'Content'],
      ['#site', 'Content'],
      ['#validation', 'Look'],
      ['#look', 'Look'],
    ] as const) {
      await page.goto(`/studio${hash}`);
      await expect(currentSection(page), hash).toHaveText(section);
    }
    // No hash: the tab's kept one, here Look's, wins over a fresh tab's default.
    await page.goto('/studio#history');
    await expect(currentSection(page)).toHaveText('History');
    await page.goto('/studio');
    await expect(currentSection(page)).toHaveText('History');
  },
);

test(
  'History shows the publish timeline and Roll back with the stage hidden, and Publish is reachable from it',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await publish(app, await seedDraft(app, 'Rowan Live'));
    await seedDraft(app, 'Rowan Next');
    await openDockStudio(page, app, secret.password, '#history');
    await expect(page.getByRole('heading', { name: 'Revisions' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'What happened' })).toBeVisible();
    await expect(page.locator('.studio-dock-shell__stage')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Publish', exact: true }).first()).toBeVisible();
    // Back to Look: the stage shows again.
    await page.getByRole('link', { name: 'Look', exact: true }).click();
    await expect(page.locator('.studio-dock-shell__stage')).toBeVisible();
  },
);

test(
  'the dock shell passes axe, every control keeps its name, and the frame its own',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Axe');
    await openDockStudio(page, app, secret.password);
    await expect(page.locator('iframe').first()).toHaveAttribute('title', /^Preview — not live, /);
    expect((await axeFor(page).exclude('iframe').analyze()).violations).toEqual([]);
    for (const name of ['Undo', 'Redo', 'Publish', 'Sign out']) {
      await expect(page.getByRole('button', { name, exact: true }).first()).toBeAttached();
    }
    await expect(page.locator('summary', { hasText: 'More' })).toBeAttached();
    await page.setViewportSize({ width: 1024, height: 768 });
    expect((await axeFor(page).exclude('iframe').analyze()).violations).toEqual([]);
  },
);

test(
  'Sign out signs out from the dock shell, and without script More opens and the form still posts with its discard choice',
  { annotation: [STUDIO] },
  async ({ page, app, browser }) => {
    await openDockStudio(page, app, secret.password);
    // Without script, signed in as `page` is: Studio says it needs JavaScript, More opens as a
    // details element, and Sign out's form posts on its own, its discard choice beside it.
    const context = await browser.newContext({
      javaScriptEnabled: false,
      baseURL: app.origin,
      storageState: await page.context().storageState(),
    });
    try {
      const bare = await context.newPage();
      await bare.goto('/studio');
      // Inside <noscript>, which Playwright's text queries skip: the markup says it.
      expect(await bare.content()).toContain('Portfolio Studio needs JavaScript');
      await bare.locator('summary', { hasText: 'More' }).click();
      await expect(bare.locator('details.studio-more')).toHaveAttribute('open', '');
      await expect(bare.getByRole('button', { name: /^Discard/ })).toBeAttached();
      await bare.getByRole('button', { name: 'Sign out', exact: true }).click();
      await expect(bare).toHaveURL(/\/studio\/sign-in\?state=signed_out/);
    } finally {
      await context.close();
    }
    // With script: Sign out from the dock shell's bar.
    await openDockStudio(page, app, secret.password);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL(/\/studio\/sign-in\?state=signed_out/);
  },
);

test(
  "no crawler indexes the owner's /studio, and it loads no variant stylesheet or JSON-LD",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Robots');
    await openDockStudio(page, app, secret.password);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex, nofollow',
    );
    await expect(page.locator('link[rel="stylesheet"][href*="/_portfolio/variant/"]')).toHaveCount(
      0,
    );
    await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
  },
);

test(
  "More's Reduced motion, once pressed, keeps its box, its check and its place in the Tab order, and turns back off from the keyboard (the review's I7)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Pressed');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password);
    await toggleReducedMotionByKeyboard(page);
  },
);
