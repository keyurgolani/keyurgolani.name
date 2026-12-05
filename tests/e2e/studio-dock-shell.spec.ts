import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { publish, seedDraft, signIn } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import {
  currentSection,
  editAsFile,
  openDockStudio,
  sections,
  toggleReducedMotionByKeyboard,
} from '../harness/studio-dock';
import { grantFrame, stage } from '../harness/studio-preview';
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

for (const [where, viewport] of [
  ['at 1440', { width: 1440, height: 900 }],
  ['on a phone', { width: 390, height: 844 }],
] as const) {
  test(
    `Content opened by its fragment, ${where}, paints no ring round its empty anchor: #content takes focus out of sight, as #look and #history do (the B5 shots)`,
    { annotation: [STUDIO] },
    async ({ page, app }) => {
      await seedDraft(app, 'Rowan Anchor');
      await page.setViewportSize(viewport);
      await openDockStudio(page, app, secret.password);
      // The frame loads under the clip: it's ready and settled before the fragment moves.
      await grantFrame(page);
      await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
      // The section link's fragment focuses the anchor, as the page's own fragment on load does
      // (that one's the browser's, and only lands once Studio has drawn its shell) and the
      // drawer's Back to Content does.
      await page
        .getByRole('navigation', { name: 'Studio sections' })
        .getByRole('link', { name: 'Content', exact: true })
        .press('Enter');
      await expect(currentSection(page)).toHaveText('Content');
      await expect
        .poll(() => page.evaluate(() => document.activeElement?.id ?? ''))
        .toBe('content');
      await page.waitForTimeout(1000);
      const box = await page.locator('#content').evaluate((element) => {
        const { x, y } = element.getBoundingClientRect();
        return { x, y };
      });
      const clip = { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: 24, height: 24 };
      const focused = await page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
      await page.locator('#content').evaluate((element) => (element as HTMLElement).blur());
      const blurred = await page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
      expect(focused.equals(blurred), 'the focused anchor paints nothing').toBe(true);
    },
  );
}

test(
  "History and Edit as file scroll in the shell's panel, a group named for each that the keyboard reaches and scrolls, and Content's drawer is a Tab stop too (B4a: the reflow cells at 320x568)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Panel');
    await page.setViewportSize({ width: 320, height: 568 });
    await openDockStudio(page, app, secret.password);
    const panel = page.locator('.studio-dock-shell__panel');
    await editAsFile(page);
    await expect(panel).toHaveAttribute('role', 'group');
    await expect(panel).toHaveAttribute('aria-label', 'Edit as file');
    await expect(panel).toHaveAttribute('tabindex', '0');
    const go = (fragment: string) =>
      page.evaluate((to) => {
        window.location.hash = to;
      }, fragment);
    await go('history');
    await expect(currentSection(page)).toHaveText('History');
    await expect(panel).toHaveAttribute('aria-label', 'History');
    await expect(panel).toHaveAttribute('tabindex', '0');
    await go('content');
    await expect(currentSection(page)).toHaveText('Content');
    await expect(page.locator('aside.studio-drawer')).toHaveAttribute('tabindex', '0');
  },
);
