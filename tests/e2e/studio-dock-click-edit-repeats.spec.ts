import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import { openDockStudio, pickInFrame, workingPortfolio } from '../harness/studio-dock';
import { grantFrame, stage } from '../harness/studio-preview';

// Words the page shows once for several places they're written (Studio v1.1, §5.4.2; the Phase 3
// review's I3). Flux's plate credits a work's role and its tools on one line, a repeat once: with
// the role "Design" and a tool "Design", the line says "Design" once, for both. A Done renaming the
// role there writes the role alone, so the tool still says "Design" and the reload decides what the
// line shows: the frame shows the "Updating the preview…" cue, never the new words at once.
// Chapters' index terms follow the same rule (index-marks.test.tsx), but Studio's frame keeps to
// home, a work and a case study, so its back matter isn't reached here.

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
    role: Design
    tools: [Design, Figma]
signature: atlas
sections:
  - kind: hero
    id: top
    tagline: I build calm software.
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
  "renaming words the page shows once for several fields shows the cue, not the new words, until the reload (the Phase 3 review's I3)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Credits', SITE, portfolio('Rowan Credits'));
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password, '#content');
    const frame = await grantFrame(page);
    await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
    const role = frame.locator('.fx-plate__meta [data-studio-field="works[atlas].role"]');
    await expect(role).toHaveText('Design');
    await expect(role).toHaveAttribute('data-studio-derived', '');
    const release = await holdReloads(page);
    await pickInFrame(page, role);
    const editor = page.locator('.studio-inplace');
    await editor.getByRole('textbox').fill('Lead design');
    await editor.getByRole('button', { name: 'Done' }).click();
    await expect
      .poll(async () => (await workingPortfolio(page)) ?? '')
      .toContain('role: Lead design');
    // The cue, and the line still says what it said: no provisional words.
    await expect(page.locator('.studio-dock-shell__updating')).toBeVisible();
    await expect(role).toHaveText('Design');
    await release();
    await expect(frame.locator('.fx-plate__meta')).toHaveText(/Lead design, Design, Figma/, {
      timeout: 15_000,
    });
  },
);
