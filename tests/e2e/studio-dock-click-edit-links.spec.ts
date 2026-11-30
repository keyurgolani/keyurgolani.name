import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import {
  inPlaceEditor,
  openDockStudio,
  pickInFrame,
  workingPortfolio,
} from '../harness/studio-dock';
import { grantFrame, stage } from '../harness/studio-preview';

// A link both of the owner's lists hold (Studio v1.1, §5.4.2; the Phase 3 review's C1): the
// colophon draws it from the portfolio's links, the contact panel from the contact record's, and
// each copy is marked where its own words are written. A Done on the colophon's copy writes the
// portfolio's link alone, never shows in the contact record's copy, and the reload agrees. The site is on
// Mission Control, where the review found the colophon's copy marked as the contact record's.

const STUDIO = { type: 'route', description: '/studio' };
const secret = ownerSecret();
const SITE = `schemaVersion: 2
appearance:
  variant: mission-control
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
links:
  - platform: github
    url: https://github.com/rowan
    label: Code
contact:
  message: Write any time.
  links:
    - platform: github
      url: https://github.com/rowan
      label: Code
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
  - kind: works
    id: selected
    title: Selected work
    items: [atlas]
  - kind: contact
    id: contact
    title: Contact
`;

/** The working draft's text, once it holds `wanted`. */
const holds = (page: Page, wanted: string) =>
  expect.poll(async () => (await workingPortfolio(page)) ?? '').toContain(wanted);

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
  "a Done on the colophon's copy of a link both lists hold writes the portfolio's link alone, leaves the contact record's copy as it was, and the reload agrees (the Phase 3 review's C1)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Both', SITE, portfolio('Rowan Both'));
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password, '#content');
    const frame = await grantFrame(page);
    await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
    const colophon = frame.locator('.mc-colophon__links a.mc-link').first();
    const chip = frame.locator('a.mc-chip').first();
    await expect(colophon).toHaveText(/Code/);
    await expect(chip).toHaveText(/Code/);
    // Each copy is marked where its own words are written.
    await expect(colophon).toHaveAttribute('data-studio-field', 'links[0].label');
    await expect(chip).toHaveAttribute('data-studio-field', 'contact.links[0].label');
    const release = await holdReloads(page);
    await pickInFrame(page, colophon);
    const editor = inPlaceEditor(page, 'Label · Code');
    await editor.getByRole('textbox').fill('Source');
    await editor.getByRole('button', { name: 'Done' }).click();
    await holds(
      page,
      'links:\n  - platform: github\n    url: https://github.com/rowan\n    label: Source\n',
    );
    await holds(
      page,
      'contact:\n  message: Write any time.\n  links:\n    - platform: github\n      url: https://github.com/rowan\n      label: Code\n',
    );
    // Before the reload, the contact record's copy keeps its words (the colophon's copy holds its
    // arrow too, so it waits for the reload with the cue).
    await expect(chip).toHaveText(/Code/);
    await release();
    await page.reload();
    const after = await grantFrame(page);
    await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
    await expect(after.locator('.mc-colophon__links a.mc-link').first()).toHaveText(/Source/);
    await expect(after.locator('a.mc-chip').first()).toHaveText(/Code/);
  },
);
