import type { Frame, Page } from '@playwright/test';
import { FIRST_PARTY_PINS } from '../../packages/variant-contract/src/ids';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import { openDockStudio } from '../harness/studio-dock';
import { grantFrame, stage } from '../harness/studio-preview';

// The arrows reach every piece, in every first-party composition (Studio v1.1, §5.4.2; the Phase
// 3 review's I1 and I2): in Content the frame is one Tab stop, and from its first stop ArrowDown
// walks to its last, where End goes at once. Focus never falls to the page's body, and never
// comes back to a stop it left: a composition's own widget that roves its own arrows (Kinetic
// Cosmos's plates) can't keep them, and a piece that hides once focus leaves its control
// (Horizontal Cinema's minimap tooltip) isn't one the arrows stop on.

const STUDIO = { type: 'route', description: '/studio' };
const secret = ownerSecret();
const site = (variant: string) => `schemaVersion: 2
appearance:
  variant: ${variant}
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
test.use({ appOptions: { ...ownerApp(secret.hash), siteText: site('editorial-evidence') } });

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
practice:
  skills:
    - name: Mapping
      items: [Charts, Tides]
works:
  - id: atlas
    title: Atlas
    slug: atlas
    medium: software
    summary: Charts the coast, one inlet at a time.
    highlights: [Shipped it]
    tools: [TypeScript]
    caseStudy:
      challenge: Charts took a week to draw by hand.
      outcomes: Charts took an hour to draw by machine.
  - id: tide
    title: Tide
    slug: tide
    medium: software
    summary: Reads the tide tables aloud.
evidence:
  - id: grant
    type: award
    title: Coast Grant
    organization: Acme Inc.
    receivedAt: '2023'
sections:
  - kind: hero
    id: top
    tagline: I build calm software.
  - kind: lede
    id: about
    title: About
    body: Some words about the work.
  - kind: works
    id: selected
    title: Selected work
    items: [atlas, tide]
  - kind: evidence
    id: grants
    title: Grants
    items: [grant]
  - kind: contact
    id: contact
    title: Contact
`;

/** The frame's focus: a number for each element it has met, or `body` when nothing has it. */
const focused = (frame: Frame) =>
  frame.evaluate(() => {
    const at = document.activeElement;
    if (!at || at === document.body) return { id: 'body', what: 'body' };
    const ids = ((window as unknown as { walked?: WeakMap<Element, number> }).walked ??=
      new WeakMap());
    if (!ids.has(at)) ids.set(at, ids.get(document.documentElement) ?? 0);
    ids.set(document.documentElement, (ids.get(document.documentElement) ?? 0) + 1);
    const what = [
      at.localName,
      at.getAttribute('data-studio-field') ??
        at.getAttribute('data-studio-item') ??
        at.getAttribute('data-section-id') ??
        '',
      (at.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 30),
    ].join(' ');
    return { id: String(ids.get(at)), what };
  });

async function open(page: Page, app: Parameters<typeof seedDraft>[0], variant: string) {
  await seedDraft(app, `Rowan ${variant}`, site(variant), portfolio('Rowan Walker'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDockStudio(page, app, secret.password, '#content');
  const frame = await grantFrame(page);
  await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
  await expect(frame.locator('[tabindex="0"]')).toHaveCount(1, { timeout: 15_000 });
  // The walk reads the stops of a settled page, as the shots and the quality cells do
  // (@portfolio/variant-contract/settle). Until each enhancement's first pass has run, a
  // composition can still swap one stop for another. Aurora Glass's sky swaps the Index's
  // no-script link for its popover button, and when that comes while focus is on the link, the
  // page hides it from under focus (main's push run 50546301753).
  await expect(frame.locator('[data-enhancement-pending]')).toHaveCount(0, { timeout: 15_000 });
  return frame;
}

for (const id of Object.keys(FIRST_PARTY_PINS).sort()) {
  test(
    `${id}: from the frame's first stop, ArrowDown walks to the last, where End goes, never to the body and never back`,
    { annotation: [STUDIO] },
    async ({ page, app }) => {
      test.setTimeout(120_000);
      const frame = await open(page, app, id);
      await frame.locator('[tabindex="0"]').focus();
      await page.keyboard.press('Home');
      let at = await focused(frame);
      expect(at.id, 'Home reaches a stop').not.toBe('body');
      const seen = new Map([[at.id, at.what]]);
      for (let step = 0; step < 600; step += 1) {
        await page.keyboard.press('ArrowDown');
        const next = await focused(frame);
        expect(next.id, `focus fell to the body after ${at.what}`).not.toBe('body');
        if (next.id === at.id) break;
        expect(
          seen.has(next.id),
          `ArrowDown came back to ${next.what} after ${at.what}: a trap`,
        ).toBe(false);
        seen.set(next.id, next.what);
        at = next;
      }
      // The frame's one Tab stop is never left on an element the page hides.
      expect(
        await frame.evaluate(
          () =>
            [...document.querySelectorAll('[tabindex="0"]')].filter(
              (each) => !(each as HTMLElement).checkVisibility({ visibilityProperty: true }),
            ).length,
        ),
        'a hidden element holds the Tab stop',
      ).toBe(0);
      // The walk's end is the last stop: from the first, End goes there at once.
      await page.keyboard.press('Home');
      await page.keyboard.press('End');
      const last = await focused(frame);
      expect(last.id, `the walk ended on ${at.what}, End on ${last.what}`).toBe(at.id);
    },
  );
}

test(
  "a Tab stop the page makes once edit mode is on steps out of the order: the frame stays one Tab stop, where it was (PR #336's draft run)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const frame = await open(page, app, 'pull-request');
    const stop = frame.locator('[tabindex="0"]');
    const field = await stop.getAttribute('data-studio-field');
    // As a composition's script that runs once edit mode is on does: Pull Request's review makes
    // its tabs a tab list, its current tab a Tab stop.
    await frame.evaluate(() => {
      for (const link of document.querySelectorAll('a[href]')) link.setAttribute('tabindex', '0');
    });
    await expect(stop).toHaveCount(1);
    await expect(stop).toHaveAttribute('data-studio-field', field!);
  },
);
