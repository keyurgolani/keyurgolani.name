import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft, signIn } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import { frameElement, grantFrame } from '../harness/studio-preview';
import { openTask } from '../harness/studio-tasks';

// Studio's Look and its preview (#8, Slice 4–5; Studio v1.1): a sign-out in another tab drops
// the preview frame with the draft. The selectors, visitor controls and preview rules this spec
// held for the classic workspace live in the dock specs since v1.1 (studio-dock-trays, -visitors,
// -autosave, -publish).
const STUDIO = { type: 'route', description: '/studio' };

const secret = ownerSecret();
test.use({ appOptions: ownerApp(secret.hash) });
test.describe.configure({ mode: 'serial' });

/** A site whose composition this build doesn't register, with a comment and a feature to keep. */
const SITE = `schemaVersion: 2
# The owner's note, which an edit keeps.
appearance:
  variant: missing-variant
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

test(
  "a sign-out in another tab drops the workspace's preview frame with the draft, and the page goes to sign-in",
  { annotation: [STUDIO] },
  async ({ context, app }) => {
    await seedDraft(app, 'Rowan Appearance', SITE);
    const page = await context.newPage();
    await signIn(page, app, secret.password);
    await openTask(page, 'Appearance');
    await grantFrame(page);
    // What the page showed as it left, recorded by the document itself, so it's the page's own doing.
    await page.evaluate(() => {
      // Capturing, so it reads the page before Studio's own pagehide handlers touch it.
      addEventListener(
        'pagehide',
        () => {
          sessionStorage.setItem(
            'kgn-e2e:left',
            JSON.stringify({
              at: `${location.pathname}${location.hash}`,
              frames: document.querySelectorAll('iframe.preview-surface__frame').length,
              draftShown: document.body.innerText.includes('Rowan Appearance'),
            }),
          );
        },
        { capture: true },
      );
    });
    // Hold its way to sign-in until the page has asked for it.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = () => {};
    const navigating = new Promise<void>((resolve) => {
      asked = resolve;
    });
    await page.route(
      (url) => url.pathname === '/studio/sign-in',
      async (route) => {
        asked();
        await held;
        await route.continue();
      },
    );
    const other = await context.newPage();
    await other.goto('/studio');
    await other.getByRole('button', { name: 'Sign out' }).click();
    await expect(other).toHaveURL(`${app.origin}/studio/sign-in?state=signed_out`);
    await navigating;
    release();
    await expect(page).toHaveURL(/\/studio\/sign-in\?state=signed_out/);
    // Before it went, the frame and the draft were gone already.
    expect(
      JSON.parse((await page.evaluate(() => sessionStorage.getItem('kgn-e2e:left'))) ?? 'null'),
    ).toEqual({ at: '/studio#look', frames: 0, draftShown: false });
    await expect(frameElement(page)).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('Rowan Appearance');
  },
);
