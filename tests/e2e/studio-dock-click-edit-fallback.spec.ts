import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import { contentDrawer, openDockStudio } from '../harness/studio-dock';
import { grantFrame, stage } from '../harness/studio-preview';

// A composition that marks no fields degrades to section-level clicks (Studio v1.1, §5.4.2; the
// Phase 3 review's M5): the fallback composition, which a site whose variant this build doesn't
// register renders, as a third party's would without marks. In Content a click on its words
// opens their section in the drawer, never an in-place editor, and the frame keeps one Tab stop.

const STUDIO = { type: 'route', description: '/studio' };
const secret = ownerSecret();
const SITE = `schemaVersion: 2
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
test.use({ appOptions: { ...ownerApp(secret.hash), siteText: SITE } });

const portfolio = (name: string) => `schemaVersion: 3
locale: en
direction: ltr
identity:
  name: ${name}
  tagline: Draws calm maps.
contact:
  message: Write any time.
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

test(
  'a composition with no marks: a click on its words opens their section in the drawer, no in-place editor, and the frame is one Tab stop',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Fallback', SITE, portfolio('Rowan Fallback'));
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDockStudio(page, app, secret.password, '#content');
    const frame = await grantFrame(page);
    await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
    // The fallback renders, unmarked: no field's marker, each section's frame.
    await expect(frame.locator('[data-studio-field]')).toHaveCount(0);
    expect(await frame.locator('[data-section-id]').count()).toBeGreaterThan(0);
    await frame.getByText('I build calm software.').first().click();
    await expect(contentDrawer(page).getByRole('heading', { name: 'Hero' })).toBeVisible();
    await expect(page.locator('.studio-inplace')).toHaveCount(0);
    await frame.getByText('Write any time.').first().click();
    await expect
      .poll(() => decodeURIComponent(new URL(page.url()).hash))
      .toBe('#content/section:contact');
    await expect(page.locator('.studio-inplace')).toHaveCount(0);
    await expect(frame.locator('[tabindex="0"]')).toHaveCount(1);
  },
);
