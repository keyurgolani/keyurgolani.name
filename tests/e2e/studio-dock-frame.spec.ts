import type { Frame, Page, Request } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { portfolioNamed, seedDraft, signIn } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import {
  currentSection,
  inFrame,
  loadStudio,
  markFrame,
  openDockStudio,
  openEntry,
  openSection,
  openTray,
  pickInTray,
  saveState,
  status,
} from '../harness/studio-dock';
import { frameElement, grantFrame, stage } from '../harness/studio-preview';
import { checkedIn, optionsIn, pick, picker } from '../harness/studio-tasks';
import { axeFor } from '../quality/lib/axe';
import { decodePng, deltaEOk, pixel } from '../quality/lib/pixels';

// The frame's and Content's rules the classic owner specs held (studio-split, -compare), which
// the dock shell keeps (the Phase 1 review's Important 5): a frame that isn't focused stays paused
// (OWN-1); pointing at fonts or a style fetches nothing (P-5); the composition tiles are drawn in
// the frame's palette; the page switch and device widths; a Content field outlines its section;
// Show the problems, from Content and from Look; and Compare, wipe, side by side, Grid of 4 and the
// phone's flip, each frame a grant of its own.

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

/** SITE with an unknown key, a finding that blocks the preview. */
const BLOCKED = SITE.replace('motionPolicy: respect-os', 'motionPolicy: respect-os\nnoSuchKey: 1');

/** A portfolio named `name` that opens on a hero, as the owner's does. */
const WITH_HERO = (name: string) =>
  `schemaVersion: 3\nlocale: en\ndirection: ltr\nidentity:\n  name: ${name}\n  tagline: Draws calm maps.\nsections:\n  - kind: hero\n    id: top\n    tagline: I build calm software.\n  - kind: lede\n    id: about\n    body: Hi from ${name}.\n`;

/** Opens the dock shell on a draft of SITE, its frame ready. */
async function open(
  page: Page,
  app: Parameters<typeof seedDraft>[0],
  name: string,
  {
    width = 1440,
    height = 900,
    portfolio,
  }: { width?: number; height?: number; portfolio?: string } = {},
) {
  const draft = await seedDraft(app, name, SITE, portfolio);
  await page.setViewportSize({ width, height });
  await openDockStudio(page, app, secret.password);
  await grantFrame(page);
  await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
  return draft;
}

/** Records the page's draft writes and grant mints from now on. */
function record(page: Page) {
  const writes: string[] = [];
  const mints: Request[] = [];
  page.on('request', (request) => {
    const name = new URL(request.url()).pathname.split('/').pop() ?? '';
    if (/^draft\.(?:applyEdits|save|create)$/.test(name)) writes.push(name);
    if (name === 'preview.grant.mint') mints.push(request);
  });
  return { writes, mints };
}

/**
 * Horizontal Cinema's title card in the frame: the card's clip-path and the name's opacity as
 * computed, the card's and the name's animations still to finish, and the shell's activity.
 */
async function titleCard(page: Page) {
  const frame = await (await frameElement(page).elementHandle())?.contentFrame();
  if (!frame) return null;
  return frame
    .evaluate(() => {
      const card = document.querySelector('.hc-card');
      const name = document.querySelector('.hc-card__name');
      if (!card || !name) return null;
      const unfinished = [card, name].flatMap((element) =>
        element.getAnimations().filter((animation) => animation.playState !== 'finished'),
      );
      return {
        activity: document.querySelector('.hc-shell')?.getAttribute('data-activity') ?? null,
        clipPath: getComputedStyle(card).clipPath,
        opacity: getComputedStyle(name).opacity,
        nameHeight: name.getBoundingClientRect().height,
        unfinished: unfinished.map((animation) => (animation as CSSAnimation).animationName),
      };
    })
    .catch(() => null);
}

for (const [width, height] of [
  [1440, 900],
  [390, 844],
] as const) {
  test(
    `at ${width}, Horizontal Cinema picked in a frame that isn't focused opens its title card whole, its name shown, while the runtime is paused (OWN-1)`,
    { annotation: [STUDIO] },
    async ({ page, app }) => {
      const name = `Rowan Cinema ${width}`;
      await open(page, app, name, { width, height, portfolio: WITH_HERO(name) });
      // Picked in its tray, never a click into the stage, so the frame is visible and not focused.
      const layout = await openTray(page, 'Layout');
      await expect(layout.locator('select')).toHaveValue('all');
      await pickInTray(layout, 'horizontal-cinema');
      await page.keyboard.press('Escape');
      await expect.poll(() => inFrame(page, 'data-variant')).toBe('horizontal-cinema');
      await expect.poll(async () => (await titleCard(page)) !== null).toBe(true);
      await page.waitForTimeout(1_500);
      const card = await titleCard(page);
      // The shell's runtime holds, as #7's lifecycle says, and the one-shot opening ran whole.
      expect(card?.activity).toBe('paused');
      expect(card?.unfinished).toEqual([]);
      expect(['none', 'inset(0px)']).toContain(card?.clipPath);
      expect(card?.opacity).toBe('1');
      expect(card?.nameHeight).toBeGreaterThan(0);
    },
  );
}

test(
  "in a frame that isn't focused, Kinetic Cosmos's ambient loops stay paused where they are (OWN-1)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Orbits');
    const layout = await openTray(page, 'Layout');
    await pickInTray(layout, 'kinetic-cosmos');
    await page.keyboard.press('Escape');
    await expect.poll(() => inFrame(page, 'data-variant')).toBe('kinetic-cosmos');
    const loops = async () => {
      const frame = await (await frameElement(page).elementHandle())?.contentFrame();
      if (!frame) return null;
      return frame
        .evaluate(() => ({
          activity: document.querySelector('.kc-opening')?.getAttribute('data-activity') ?? null,
          loops: document
            .getAnimations()
            .filter(
              (animation) =>
                animation instanceof CSSAnimation &&
                animation.animationName.startsWith('kinetic-cosmos-'),
            )
            .map((animation) => animation.playState),
        }))
        .catch(() => null);
    };
    const held = (state: Awaited<ReturnType<typeof loops>>) =>
      state?.activity === 'paused' &&
      state.loops.length > 0 &&
      state.loops.every((playState) => playState === 'paused');
    await expect.poll(async () => held(await loops())).toBe(true);
    await page.waitForTimeout(500);
    expect(held(await loops())).toBe(true);
  },
);

test(
  'pointing at fonts or a style previews nothing and fetches no font, in the frame or in Studio; a click commits it (the lead ruling, P-5)',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Type Hover');
    const same = await markFrame(page);
    const fonts: string[] = [];
    page.context().on('request', (request) => {
      if (request.resourceType() === 'font' || /\.woff2?(?:$|\?)/.test(request.url())) {
        fonts.push(request.url());
      }
    });
    const types = await openTray(page, 'Fonts');
    const chosen = await checkedIn(types.getByRole('radiogroup'));
    // A self-hosted pack, whose web fonts a preview by pointing would have fetched.
    const target = await types
      .locator('label[data-option]:has(img.studio-still)')
      .evaluateAll(
        (labels, current) =>
          labels.map((label) => label.getAttribute('data-option')).find((id) => id !== current),
        chosen,
      )
      .then((id) => id!);
    const option = types.locator(`label[data-option="${target}"]`);
    await option.scrollIntoViewIfNeeded();
    await option.hover();
    // Longer than the 50 ms settle a scheme's preview waits.
    await page.waitForTimeout(400);
    await expect(page.locator('.studio-dock-shell__intent')).toHaveCount(0);
    expect(await inFrame(page, 'data-typography')).toBe(chosen);
    expect(fonts).toEqual([]);
    const styles = await openTray(page, 'Style');
    const style = styles.locator('label[data-option]:not(:has(> input:checked))').first();
    await style.scrollIntoViewIfNeeded();
    await style.hover();
    await page.waitForTimeout(400);
    await expect(page.locator('.studio-dock-shell__intent')).toHaveCount(0);
    expect(fonts).toEqual([]);
    expect(await same()).toBe(true);
    // A click commits the pack in place, and only then does the frame load its files.
    const again = await openTray(page, 'Fonts');
    await pickInTray(again, target);
    await expect.poll(() => inFrame(page, 'data-typography')).toBe(target);
    await expect.poll(() => fonts.length).toBeGreaterThan(0);
    expect(await same()).toBe(true);
  },
);

/**
 * The palette check (P-5 item 6): the checked composition tile's ground, sampled from the screen
 * in its canvas margin, against the frame's ground, as an Oklab ΔE; and against the tray's own
 * ground, which a tile drawn outside the frame's palette would share.
 */
async function grounds(page: Page): Promise<{ frame: number; studio: number }> {
  const tray = page.getByRole('dialog', { name: 'Layout', exact: true });
  const tile = tray.locator(
    '.studio-picker--compositions label:has(> input:checked) svg.studio-thumb',
  );
  await expect(tile).toBeVisible();
  const [t, f, b] = await Promise.all([
    tile.boundingBox(),
    frameElement(page).boundingBox(),
    tray.locator('.studio-tray__head').boundingBox(),
  ]);
  const shot = decodePng(await page.screenshot());
  const at = (x: number, y: number) => pixel(shot, Math.round(y) * shot.width + Math.round(x));
  // 1.6 of the drawing's 136 units in from its left edge: the margin every thumbnail keeps as
  // canvas. The frame's left margin near its top is its canvas too, above the tray.
  const ground = at(t!.x + (1.6 * t!.width) / 136, t!.y + t!.height / 2);
  const frame = at(f!.x + 6, f!.y + 24);
  const studio = at(b!.x + 4, b!.y + b!.height / 2);
  return { frame: deltaEOk(ground, frame), studio: deltaEOk(ground, studio) };
}

test(
  "the composition tiles are drawn in the frame's palette, by Oklab on their sampled grounds, in light and on a dark system, and the check tells them from Studio's own ground",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Palette');
    await openTray(page, 'Layout');
    expect((await grounds(page)).frame).toBeLessThanOrEqual(2);
    // A dark system, the display mode at System: the frame turns dark, and so do the tiles.
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(async () => (await grounds(page)).frame).toBeLessThanOrEqual(2);
    // The check isn't vacuous: the tile's ground stands apart from Studio's own, dark.
    expect((await grounds(page)).studio).toBeGreaterThan(2);
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(async () => (await grounds(page)).frame).toBeLessThanOrEqual(2);
  },
);

test(
  "the page switch takes the frame to the draft's case study and back home over #7's navigate, keeping the selection",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Pages');
    // The frame's own switch, over the stage (More holds a copy for a phone).
    const pages = picker(page.locator('.studio-dock-shell__frame-top'), 'Page');
    await expect(optionsIn(pages)).resolves.toEqual(['home', 'work', 'case']);
    const route = async () => {
      const frame = await (await frameElement(page).elementHandle())?.contentFrame();
      return frame ? new URL(frame.url()).pathname : null;
    };
    const scheme = await inFrame(page, 'data-color-scheme');
    const caseStudy = pages.locator('label[data-option="case"] input');
    if (await caseStudy.isEnabled()) {
      await pick(pages, 'case');
      await expect.poll(route).toMatch(/\/work\/[a-z0-9-]+$/);
      await expect.poll(() => inFrame(page, 'data-color-scheme')).toBe(scheme);
      await pick(pages, 'home');
      await expect.poll(route).not.toMatch(/\/work\//);
    }
  },
);

test(
  "the bar's device widths set the frame's true width, scaled to fit the stage and never cropped",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Widths');
    const widths = picker(page, 'Device width');
    for (const [id, width] of [
      ['mobile', 390],
      ['tablet', 1024],
      ['desktop', 1440],
    ] as const) {
      await pick(widths, id);
      await expect(frameElement(page)).toHaveCSS('width', `${width}px`);
      const [frame, room] = await Promise.all([
        frameElement(page).boundingBox(),
        page.locator('.studio-dock-shell__room').boundingBox(),
      ]);
      expect(frame!.x, id).toBeGreaterThanOrEqual(room!.x - 1);
      expect(frame!.x + frame!.width, id).toBeLessThanOrEqual(room!.x + room!.width + 1);
      expect(frame!.y + frame!.height, id).toBeLessThanOrEqual(room!.y + room!.height + 1);
    }
  },
);

test(
  'Content keeps the same frame document: its fields in the drawer, no new grant, no write, and a section field outlines its section',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Content');
    const { writes, mints } = record(page);
    const same = await markFrame(page);
    await openSection(page, 'Content');
    const drawer = page.getByRole('complementary', { name: 'Content' });
    await expect(drawer).toBeVisible();
    // The first section's entry: the default portfolio's lede, which has no title.
    await openEntry(page, 'Lede');
    expect(await same()).toBe(true);
    expect(mints).toEqual([]);
    // A field of the portfolio's first section outlines that section in the frame.
    await drawer.locator('[data-pointer^="/sections/0/"] :is(input, textarea)').first().focus();
    await expect(page.getByTestId('preview-focus')).toBeVisible();
    await openSection(page, 'Look');
    expect(await same()).toBe(true);
    expect(writes).toEqual([]);
  },
);

/** The preview's Show the problems step: in Content, or from Look, "in Content". */
const showProblems = (page: Page, inContent = false) =>
  page.getByRole('button', {
    name: inContent ? /^Show the problems? in Content$/ : /^Show the problems?$/,
  });

/** The default portfolio with its lede's body blank: a finding in it blocks the preview. */
const BLANK_BODY = (name: string) => portfolioNamed(name).replace(/body: .*\n$/, 'body: ""\n');

/** The open entry's findings, first in the drawer, and the first of them. */
function findingsOf(page: Page) {
  const findings = page.locator('.studio-drawer .studio-drawer__findings');
  return { findings, first: findings.locator('li').first() };
}

/** The entry that holds the blank body's finding, as its fragment names it. */
const HOLDING = /#content\/section%3Aabout$/;

test(
  "Content's blocked preview says what to do next: Show the problems opens the entry that holds the finding and puts focus on it, by key, at 1440 and 390; from Look it goes to Content and does the same",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Blocked', SITE, BLANK_BODY('Rowan Blocked'));
    await signIn(page, app, secret.password);
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      // A load on the list: no entry open, so no findings list yet. A page of its own, as
      // loadStudio's: signing in left /studio hydrating, where a hash set now can be lost.
      await loadStudio(page, '#content');
      await page.reload();
      await expect(page.getByRole('complementary', { name: 'Content' })).toBeVisible();
      await expect(stage(page)).toHaveAttribute('data-phase', 'blocked');
      const { findings, first } = findingsOf(page);
      await expect(findings).toHaveCount(0);
      await showProblems(page).focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(HOLDING);
      await expect(first).toBeFocused();
      await expect(first).toBeInViewport();
      expect(await first.evaluate((item) => item.matches(':focus-visible')), `${width}`).toBe(true);
      // Focusable for the move alone: once focus leaves, it's text again.
      await expect(first).toHaveAttribute('tabindex', '-1');
      await page.keyboard.press('Shift+Tab');
      await expect(first).not.toHaveAttribute('tabindex');
    }
    // From Look, the step goes to Content and shows the finding there.
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('/studio#look');
      await expect(stage(page)).toHaveAttribute('data-phase', 'blocked');
      await showProblems(page, true).focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(HOLDING);
      const { first } = findingsOf(page);
      await expect(first).toBeFocused();
      await expect(first).toBeInViewport();
      expect(await first.evaluate((node) => node.matches(':focus-visible')), `${width}`).toBe(true);
    }
  },
);

test(
  "Look's Show the problems in Content is the sections' own switch: Back returns to Look, Forward to the entry without replaying the ask, and nothing is sent",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Back', SITE, BLANK_BODY('Rowan Back'));
    await signIn(page, app, secret.password);
    await page.setViewportSize({ width: 1440, height: 900 });
    // A page of its own, as loadStudio's: on the /studio signing in left still hydrating, Next's
    // history update can drop a hash set meanwhile, and Back then lands on the kept section.
    await loadStudio(page, '#look');
    await expect(stage(page)).toHaveAttribute('data-phase', 'blocked');
    const { writes, mints } = record(page);
    await showProblems(page, true).click();
    await expect(page).toHaveURL(HOLDING);
    const { first } = findingsOf(page);
    await expect(first).toBeFocused();
    const minted = mints.length;
    const sent: string[] = [];
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (request.frame() !== page.mainFrame()) return;
      if (request.isNavigationRequest() || path.startsWith('/api/studio/'))
        sent.push(`${request.method()} ${path}`);
    });
    await page.goBack();
    await expect(page).toHaveURL(/\/studio#look$/);
    await expect(currentSection(page)).toHaveText('Look');
    await expect(stage(page)).toHaveAttribute('data-phase', 'blocked');
    await expect(showProblems(page, true)).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(HOLDING);
    await expect(page.getByRole('complementary', { name: 'Content' })).toBeVisible();
    await expect(first).not.toBeFocused();
    expect(sent).toEqual([]);
    expect(mints).toHaveLength(minted);
    expect(writes).toEqual([]);
  },
);

test(
  "a blocking finding no entry holds, the site document's, opens Checks",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Site Finding', BLOCKED);
    await signIn(page, app, secret.password);
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadStudio(page, '#content');
    await expect(stage(page)).toHaveAttribute('data-phase', 'blocked');
    await showProblems(page).click();
    await expect(page.getByRole('region', { name: 'Checks' })).toBeVisible();
  },
);

/**
 * What the browser sends as its window loses focus and gets it back, in Chromium's order: the
 * events a real switch dispatches, at the page's own handlers (headless Chromium focuses every page).
 */
async function switchWindowAndBack(page: Page) {
  await page.evaluate(() => {
    const held = document.activeElement;
    if (!held || held === document.body) throw new Error('nothing has focus to switch away from');
    held.dispatchEvent(new FocusEvent('blur', { relatedTarget: null }));
    held.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    window.dispatchEvent(new FocusEvent('blur'));
    window.dispatchEvent(new FocusEvent('focus'));
    held.dispatchEvent(new FocusEvent('focus'));
    held.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  });
}

test(
  'a window switch leaves focus where it was, on the finding Show the problems moved it to or on a Content field',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await seedDraft(app, 'Rowan Away', SITE, BLANK_BODY('Rowan Away'));
    await signIn(page, app, secret.password);
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadStudio(page, '#content');
    await expect(stage(page)).toHaveAttribute('data-phase', 'blocked');
    const { first } = findingsOf(page);
    await showProblems(page).focus();
    await page.keyboard.press('Enter');
    await expect(first).toBeFocused();
    await switchWindowAndBack(page);
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute('tabindex', '-1');
    await page.keyboard.press('Shift+Tab');
    await expect(first).not.toBeFocused();
    await expect(first).not.toHaveAttribute('tabindex');
    // A field of the entry Show the problems opened keeps focus across a switch too.
    const field = page
      .locator('.studio-drawer [data-pointer^="/sections/0/"] :is(input, textarea)')
      .first();
    await field.focus();
    await switchWindowAndBack(page);
    await expect(field).toBeFocused();
  },
);

// ---------------------------------------------------------------- Compare (OWN-2)

const bar = (page: Page) => page.getByRole('group', { name: 'Compare A and B' });
const layoutOf = (page: Page, mode: 'side' | 'wipe' | 'grid') =>
  page
    .getByRole('radiogroup', { name: 'Compare layout' })
    .locator(`label[data-option="${mode}"]`)
    .click();

/** Opens Compare from the Layout tray, as the dock has it. */
async function startCompare(page: Page) {
  const layout = await openTray(page, 'Layout');
  await layout.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(bar(page)).toBeVisible();
}

/** The `index`th frame element's document, once it has one. */
async function frameAt(page: Page, index: number): Promise<Frame> {
  let found: Frame | null = null;
  await expect
    .poll(async () => {
      found = (await (await frameElement(page).nth(index).elementHandle())?.contentFrame()) ?? null;
      return found !== null && /^\/preview\/[A-Za-z0-9_-]{22}/.test(new URL(found.url()).pathname);
    })
    .toBe(true);
  return found!;
}

/** The grant a frame's document is under: its path's second part. */
const grantOf = (frame: Frame) => new URL(frame.url()).pathname.split('/')[2];

test(
  'Compare pins A while the dock edits B: a wipe, then side by side, two grant frames of their own that keep their state apart, with Swap and Stop',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      const hellos: Array<{ nonce: string; frame: number }> = [];
      (window as unknown as { hellos: typeof hellos }).hellos = hellos;
      addEventListener('message', (event) => {
        const data = event.data as { type?: string; payload?: { nonce?: string } } | null;
        if (data?.type !== 'hello' || !data.payload?.nonce) return;
        const frames = [...document.querySelectorAll('iframe')];
        hellos.push({
          nonce: data.payload.nonce,
          frame: frames.findIndex((each) => each.contentWindow === event.source),
        });
      });
    });
    await open(page, app, 'Rowan Compare');
    // From the Layout tray Compare opens on the Grid of 4; the wipe holds A and B.
    await startCompare(page);
    await layoutOf(page, 'wipe');
    await expect(bar(page)).toContainText('No differences yet');
    // A scheme for B from the dock: one difference.
    const colors = await openTray(page, 'Colors');
    const chosen = await checkedIn(colors.getByRole('radiogroup'));
    const scheme = (await optionsIn(colors.getByRole('radiogroup'))).find((id) => id !== chosen)!;
    await pickInTray(colors, scheme);
    await page.keyboard.press('Escape');
    await expect(bar(page)).toContainText('1 difference');
    const slider = page.getByRole('slider', { name: 'Wipe between A and B' });
    await expect(slider).toHaveAttribute('aria-valuenow', '50');
    await slider.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(slider).toHaveAttribute('aria-valuenow', '45');
    await page.keyboard.press('Home');
    await expect(slider).toHaveAttribute('aria-valuenow', '0');
    await expect(frameElement(page)).toHaveCount(2);
    const titles = await frameElement(page).evaluateAll((all) =>
      all.map((each) => each.getAttribute('title') ?? ''),
    );
    expect(titles.some((title) => title.startsWith('A, pinned: '))).toBe(true);
    expect(titles.some((title) => title.startsWith('B, editing: '))).toBe(true);

    // Side by side: two frames, never more, at one scale, with grants, nonces and documents apart.
    await layoutOf(page, 'side');
    await expect(frameElement(page)).toHaveCount(2);
    for (const index of [0, 1]) {
      await expect(stage(page).nth(index)).toHaveAttribute('data-phase', 'ready');
    }
    const [widthA, widthB] = await frameElement(page).evaluateAll((all) =>
      all.map((each) => each.getBoundingClientRect().width),
    );
    expect(Math.abs(widthA! - widthB!)).toBeLessThan(2);
    const first = await frameAt(page, 0);
    const second = await frameAt(page, 1);
    expect(grantOf(first)).not.toBe(grantOf(second));
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Set(
              (window as unknown as { hellos: Array<{ frame: number }> }).hellos.map(
                ({ frame }) => frame,
              ),
            ).size >= 2,
        ),
      )
      .toBe(true);
    const hellos = await page.evaluate(
      () => (window as unknown as { hellos: Array<{ nonce: string; frame: number }> }).hellos,
    );
    const nonceOf = (frame: number) =>
      new Set(hellos.filter((each) => each.frame === frame).map(({ nonce }) => nonce));
    for (const nonce of nonceOf(0)) expect(nonceOf(1).has(nonce)).toBe(false);
    await first.evaluate(() => Object.assign(window, { marked: 'first' }));
    expect(await second.evaluate(() => (window as { marked?: string }).marked ?? null)).toBeNull();
    await first.evaluate(() => scrollTo(0, 600));
    await page.waitForTimeout(500);
    expect(await second.evaluate(() => Math.round(scrollY))).toBe(0);
    expect((await axeFor(page).exclude('iframe').analyze()).violations).toEqual([]);

    // Swap: B takes A's look, and A B's; Stop: one frame again.
    const swapSaved = page.waitForResponse(/\/api\/studio\/draft\.applyEdits/);
    await page.getByRole('button', { name: 'Swap A and B' }).click();
    await expect(status(page)).toContainText('Swapped A and B.');
    await expect.poll(() => inFrame(page, 'data-color-scheme')).toBeTruthy();
    await page.getByRole('button', { name: /^Stop comparing/ }).click();
    await expect(frameElement(page)).toHaveCount(1);
    await expect(bar(page)).toHaveCount(0);
    // Swap is a pick, which autosave saves: the test waits for it, as the worker's next test
    // shares the store.
    expect((await swapSaved).ok(), 'the swap saved').toBe(true);
  },
);

test(
  "a Compare frame made while a pick's save is on its way loads: the store refuses its mint for the version the save replaced, and it mints the newest as the save answers (PR #337's run 50578113542)",
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    test.setTimeout(120_000);
    await open(page, app, 'Rowan Compare Saving');
    await startCompare(page);
    await layoutOf(page, 'wipe');
    await expect(bar(page)).toContainText('No differences yet');
    // The pick's save is held in the browser, then the side layout's mints, so the save reaches the
    // store after the page sent them and before the store reads them: they ask for the version the
    // save replaces, as on a server slower than the page.
    let saveGoes = () => {};
    const saveHeld = new Promise<void>((resolve) => (saveGoes = resolve));
    await page.route('**/api/studio/draft.applyEdits**', async (route) => {
      await saveHeld;
      await route.continue();
    });
    const colors = await openTray(page, 'Colors');
    const chosen = await checkedIn(colors.getByRole('radiogroup'));
    const scheme = (await optionsIn(colors.getByRole('radiogroup'))).find((id) => id !== chosen)!;
    const saving = page.waitForRequest(/\/api\/studio\/draft\.applyEdits/);
    await pickInTray(colors, scheme);
    await page.keyboard.press('Escape');
    await expect(bar(page)).toContainText('1 difference');
    await saving;
    let mintsGo = () => {};
    const mintsHeld = new Promise<void>((resolve) => (mintsGo = resolve));
    await page.route('**/api/studio/preview.grant.mint', async (route) => {
      await mintsHeld;
      await route.continue();
    });
    const minting = page.waitForRequest(/\/api\/studio\/preview\.grant\.mint/);
    await layoutOf(page, 'side');
    await minting;
    const saved = page.waitForResponse(/\/api\/studio\/draft\.applyEdits/);
    saveGoes();
    expect((await saved).ok()).toBe(true);
    const refused = page.waitForResponse(
      (response) =>
        /\/api\/studio\/preview\.grant\.mint/.test(response.url()) && response.status() === 409,
    );
    mintsGo();
    expect(await (await refused).json()).toMatchObject({ error: { code: 'version_conflict' } });
    // Both frames load, never failed: each mints again, for the version the save made.
    await expect(frameElement(page)).toHaveCount(2);
    for (const index of [0, 1]) {
      await expect(stage(page).nth(index)).toHaveAttribute('data-phase', 'ready', {
        timeout: 15_000,
      });
    }
  },
);

test(
  'Grid of 4 varying the scheme is A and three schemes, four frames at most, only plate 1 lettered A, Next 3, and Use this a pick, said without Save draft, that Undo takes back',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    test.setTimeout(120_000);
    const draft = await open(page, app, 'Rowan Grid');
    const before = await inFrame(page, 'data-color-scheme');
    await startCompare(page);
    await layoutOf(page, 'grid');
    await page
      .getByRole('radiogroup', { name: 'Vary' })
      .locator('label[data-option="colorScheme"]')
      .click();
    const plates = page.locator('.studio-plate');
    await expect(plates).toHaveCount(4);
    await expect(bar(page).locator('.studio-compare__held')).toContainText(
      /^Varying the color scheme\. Every plate keeps A's /,
    );
    await expect(page.locator('.studio-plate[data-pinned="true"]')).toHaveCount(1);
    await expect(plates.first()).toHaveAttribute('aria-label', /^A, pinned: /);
    await expect
      .poll(() => page.locator('.studio-plate iframe.preview-surface__frame').count(), {
        timeout: 20_000,
      })
      .toBeGreaterThan(0);
    expect(await frameElement(page).count()).toBeLessThanOrEqual(4);
    await page.waitForTimeout(1_000);
    expect(await frameElement(page).count()).toBeLessThanOrEqual(4);
    const next = page.getByRole('button', { name: 'Next 3', exact: true });
    await next.click();
    await expect(plates).toHaveCount(4);
    await expect(plates.first()).toHaveAttribute('aria-label', /^A, pinned: /);
    expect(await frameElement(page).count()).toBeLessThanOrEqual(4);
    // Use this: B takes the plate's scheme, a pick autosave saves, said without Save draft.
    const use = page.getByRole('button', { name: /^Use this: make B / }).first();
    const moved = (await use.getAttribute('aria-label'))!.replace(/^Use this: make B /, '');
    await use.click();
    await expect(status(page)).toContainText(`B is now ${moved}.`);
    await expect(status(page)).not.toContainText('Save draft');
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 2}`);
    await page.getByRole('button', { name: /^Stop comparing/ }).click();
    await expect(frameElement(page)).toHaveCount(1);
    await expect.poll(() => inFrame(page, 'data-color-scheme')).toBe(before);
  },
);

test(
  'the full-window preview has no Compare of its own: one frame',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await open(page, app, 'Rowan Full Window');
    await page.goto('/studio/preview');
    await expect(frameElement(page)).toHaveCount(1);
    await expect(page.getByRole('checkbox', { name: 'Compare two frames' })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: 'Link scrolling and navigation' })).toHaveCount(
      0,
    );
  },
);
