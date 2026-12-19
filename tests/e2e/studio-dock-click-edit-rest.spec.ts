import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import { openDockStudio, pickInFrame, workingPortfolio } from '../harness/studio-dock';
import { grantFrame, stage } from '../harness/studio-preview';

// A click on a later part of the owner's prose (Studio v1.1, §5.4.2; the fix-pass check's N1).
// Flux shows a lede's first sentence as its headline and the rest of the body below it, both the
// body's, derived. A click on the rest opens the body's editor on the whole value, never the
// section with "The preview is catching up"; a Done shows the "Updating the preview…" cue, the
// rest keeps its words, and the reload brings the new ones.

const STUDIO = { type: 'route', description: '/studio' };
const secret = ownerSecret();
const SITE = `schemaVersion: 2
appearance:
  variant: flux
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

const BODY = 'I draw charts by hand. Each one takes a week of soundings, one inlet at a time.';
const portfolio = (name: string) => `schemaVersion: 3
locale: en
direction: ltr
identity:
  name: ${name}
  tagline: Draws calm maps.
works:
  - id: atlas
    title: Atlas
    slug: atlas
    medium: software
    summary: Charts the coast, one inlet at a time.
sections:
  - kind: hero
    id: top
    tagline: I build calm software.
  - kind: lede
    id: about
    title: About
    body: ${BODY}
  - kind: works
    id: selected
    title: Selected work
    items: [atlas]
`;

/** Holds every new grant mint, so the frame keeps its document until the test lets it go. */
async function holdReloads(page: Page) {
  const held: Array<() => Promise<void>> = [];
  let released = false;
  await page.route('**/api/studio/preview.grant.mint', async (route) => {
    if (released) await route.continue();
    else held.push(() => route.continue());
  });
  return async () => {
    released = true;
    for (const go of held.splice(0)) await go();
  };
}

test(
  "a click on the rest of a lede opens the body's editor on the whole value; Done shows the cue, and the reload the new words (the fix-pass check's N1)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Rest', SITE, portfolio('Rowan Rest'));
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password, '#content');
    const frame = await grantFrame(page);
    await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
    const rest = frame.locator(
      '.fx-about__words .fx-prose[data-studio-field="sections[about].body"]',
    );
    await expect(rest).toHaveText(/Each one takes a week of soundings/);
    await expect(rest).toHaveAttribute('data-studio-derived', '');
    const release = await holdReloads(page);
    await pickInFrame(page, rest);
    const editor = page.locator('.studio-inplace');
    await expect(editor).toBeVisible();
    await expect(page.getByText('The preview is catching up')).toHaveCount(0);
    await expect(editor.getByRole('textbox')).toHaveValue(BODY);
    await editor
      .getByRole('textbox')
      .fill('I draw charts by hand. Each one takes a day of soundings now.');
    await editor.getByRole('button', { name: 'Done' }).click();
    await expect
      .poll(async () => (await workingPortfolio(page)) ?? '')
      .toContain('Each one takes a day of soundings now.');
    // The cue, and the rest still says what it said: no provisional words in a derived part.
    await expect(page.locator('.studio-dock-shell__updating')).toBeVisible();
    await expect(rest).toHaveText(/Each one takes a week of soundings/);
    await release();
    await expect(
      frame.locator('.fx-about__words .fx-prose[data-studio-field="sections[about].body"]'),
    ).toHaveText(/Each one takes a day of soundings now/, { timeout: 15_000 });
  },
);
