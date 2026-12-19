import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type { App } from './fixtures';
import { command, signIn } from './preview-grants';

// The dock shell's helpers (Studio v1.1): sign in and open it, reach a section, and read the
// save state and the status region, as the owner sees them.

/**
 * Loads /studio at `hash` (as "#content") as a new document. A hash alone, on a /studio page that
 * is still hydrating, is lost under load: Next's router writes the URL it read as it started, with
 * no fragment, over it as it commits, so the shell stays on Look, and a reload then loads that
 * URL (PR #336's draft run). From another document the fragment is in the router's URL too.
 */
export async function loadStudio(page: Page, hash: string): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`/studio${hash}`);
}

/** Signs in and opens the dock shell, at `hash` if given (as "#history"). */
export async function openDockStudio(
  page: Page,
  app: App,
  password: string,
  hash = '',
): Promise<void> {
  await signIn(page, app, password);
  // Signing in lands on /studio.
  if (hash === '') await page.goto('/studio');
  else await loadStudio(page, hash);
  await expect(page.locator('.studio-dock-shell')).toBeVisible();
}

/** The top bar's Studio sections. */
export const sections = (page: Page): Locator =>
  page.getByRole('navigation', { name: 'Studio sections' });

/** Opens a section from the top bar, and waits for it to be the current one. */
export async function openSection(page: Page, name: 'Look' | 'Content' | 'History'): Promise<void> {
  const link = sections(page).getByRole('link', { name, exact: true });
  await link.click();
  await expect(link).toHaveAttribute('aria-current', 'page');
}

/** The section the top bar marks as current. */
export const currentSection = (page: Page): Locator =>
  sections(page).locator('a[aria-current="page"]');

/** The top bar's save state. */
export const saveState = (page: Page): Locator => page.locator('[data-slot="save"]');

/** The status region's polite line. */
export const status = (page: Page): Locator =>
  page.locator('.studio-status-region').getByRole('status');

/** A dock setting's button, by the owner's word for it: its name reads "Colors : Warm Parchment". */
export const setting = (
  page: Page,
  name: 'Layout' | 'Colors' | 'Fonts' | 'Style' | 'Light & dark',
): Locator =>
  page
    .getByRole('group', { name: 'Settings' })
    .getByRole('button', { name: new RegExp(`^${name}\\s*:\\s*\\S`) });

/** Opens a setting's tray from the dock and returns it. */
export async function openTray(
  page: Page,
  name: 'Layout' | 'Colors' | 'Fonts' | 'Style' | 'Light & dark',
): Promise<Locator> {
  const button = setting(page, name);
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  const tray = page.getByRole('dialog', { name, exact: true });
  await expect(tray).toBeVisible();
  return tray;
}

/** Every value a tray's picker lists, ready ones, by data-option. */
export const optionsInTray = (tray: Locator): Promise<string[]> =>
  tray
    .locator('[role="radiogroup"] label[data-option]')
    .evaluateAll((labels) => labels.map((label) => label.getAttribute('data-option') ?? ''));

/** The value a tray's picker has checked. */
export const checkedInTray = (tray: Locator): Promise<string | null> =>
  tray.locator('label:has(> input:checked)').first().getAttribute('data-option');

/** Picks `value` in a tray, by its card. */
export async function pickInTray(tray: Locator, value: string): Promise<void> {
  const card = tray.locator(`label[data-option="${value}"]`);
  await card.scrollIntoViewIfNeeded();
  await card.click();
  await expect(card.locator('> input')).toBeChecked();
}

/** The frame's document's presentation boundary attribute, or null while it loads. */
export async function inFrame(page: Page, attribute: string): Promise<string | null> {
  const frame = await (await page.locator('iframe').first().elementHandle())?.contentFrame();
  if (!frame) return null;
  return frame
    .locator('[data-variant]')
    .first()
    .getAttribute(attribute, { timeout: 500 })
    .catch(() => null);
}

/** Records the page's draft writes and grant mints from now on. */
export function record(page: Page): { writes: string[]; mints: string[] } {
  const writes: string[] = [];
  const mints: string[] = [];
  page.on('request', (request) => {
    const name = new URL(request.url()).pathname.split('/').pop() ?? '';
    if (/^draft\.(?:applyEdits|save|create)$/.test(name)) writes.push(name);
    if (name === 'preview.grant.mint') mints.push(name);
  });
  return { writes, mints };
}

/** Marks the frame's document, so a reload of it shows as the mark gone. */
export async function markFrame(page: Page): Promise<() => Promise<boolean>> {
  const frame = await (await page.locator('iframe').first().elementHandle())!.contentFrame();
  await frame!.evaluate(() => Object.assign(window, { kgnSame: true }));
  return () =>
    frame!.evaluate(() => (window as { kgnSame?: boolean }).kgnSame === true).catch(() => false);
}

/** Owner Studio has read the draft: the dock shell shows, and nothing says it's loading. */
export async function shellReady(page: Page, options: { timeout?: number } = {}): Promise<void> {
  await expect(page.locator('.studio-dock-shell')).toBeVisible(options);
  await expect(page.locator('.studio-state__waiting')).toHaveCount(0, options);
}

/** The draft saves now, as a field's blur saves it (Studio v1.1 has no Save draft). */
export async function saveNow(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

/** A computed color's channels and alpha, from Chrome's rgb()/rgba() form; null for another form. */
function channelsOf(color: string): [number, number, number, number] | null {
  const match = /^rgba?\(([^)]+)\)$/.exec(color.trim());
  if (!match) return null;
  const parts = match[1]!
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  const [r = 0, g = 0, b = 0, a = 1] = parts;
  return [r, g, b, a];
}

const linear = (channel: number) => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** `color` laid over `ground`, both computed colors: what a reader sees where they meet. */
function over(color: string, ground: string): [number, number, number] {
  const top = channelsOf(color) ?? [0, 0, 0, 0];
  const under = channelsOf(ground) ?? [255, 255, 255, 1];
  const a = top[3];
  return [0, 1, 2].map((at) => top[at]! * a + under[at]! * (1 - a)) as [number, number, number];
}

/** A computed color's WCAG luminance, laid over white when it's translucent. */
export function luminanceOf(color: string): number {
  const [r, g, b] = over(color, 'rgb(255, 255, 255)');
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The WCAG contrast of `color` laid over `ground`, both computed colors. */
export function contrastOn(color: string, ground: string): number {
  const shown = over(color, ground);
  const base = over(ground, 'rgb(255, 255, 255)');
  const lum = ([r, g, b]: readonly number[]) =>
    0.2126 * linear(r!) + 0.7152 * linear(g!) + 0.0722 * linear(b!);
  const [high, low] = [lum(shown), lum(base)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

/** A control's fill and edge, as computed: what tells it apart from what it sits on. */
export interface Edge {
  readonly fill: string;
  readonly line: string;
  readonly width: number;
}

/** How well `edge` stands off `ground`: the better of its fill's contrast and its border's. */
export function standsOff(edge: Edge, ground: string): number {
  const fill = contrastOn(edge.fill, ground);
  const line = edge.width >= 1 ? contrastOn(edge.line, ground) : 1;
  return Math.max(fill, line);
}

/** The Content drawer (Studio v1.1, §5.4.1). */
export const contentDrawer = (page: Page): Locator =>
  page.getByRole('complementary', { name: 'Content' });

/** Opens the drawer entry named `name` (You, Works, or a section) from Content's list. */
export async function openEntry(page: Page, name: string): Promise<void> {
  const drawer = contentDrawer(page);
  await drawer.getByRole('button', { name: new RegExp(`^${name}\\b`) }).click();
  await expect(drawer.getByRole('heading', { name, exact: true })).toBeVisible();
}

/** Edit as file (Studio v1.1, §5.4.1): the documents as text, full width. */
export const fileEditor = (page: Page): Locator =>
  page.getByRole('region', { name: 'Edit as file' });

/** Opens Edit as file from More, as the owner does. */
export async function editAsFile(page: Page): Promise<void> {
  await page.locator('details.studio-more summary').click();
  await page.getByRole('button', { name: 'Edit as file', exact: true }).click();
  await expect(fileEditor(page)).toBeVisible();
}

/** A list editor in the drawer's open entry, by its label (Studio v1.1, §5.4.5). */
export const listIn = (page: Page, label: string): Locator =>
  contentDrawer(page).getByRole('group', { name: label, exact: true });

/** The working draft's portfolio text, read from the open page as Studio reads it. */
export const workingPortfolio = (page: Page): Promise<string | null> =>
  page.evaluate(async () => {
    const response = await fetch('/api/studio/draft.getWorking');
    const body = (await response.json()) as {
      data: { draft: { documents: { portfolio: { sourceText: string } } } | null };
    };
    return body.data.draft?.documents.portfolio.sourceText ?? null;
  });

/**
 * Starts the working draft from the live revision through draft.create, as another tab would,
 * and reloads Studio on it. Studio v1.1 has no Start a draft: its first edit starts the draft.
 */
export async function startDraft(page: Page): Promise<void> {
  const csrf = await page.evaluate(async () => {
    const response = await fetch('/api/studio/auth.session');
    return ((await response.json()) as { data: { csrfToken: string } }).data.csrfToken;
  });
  const made = await command(page, csrf, 'draft.create', {});
  expect(made.status, JSON.stringify(made.body)).toBe(200);
  await page.reload();
  await shellReady(page);
}

/**
 * Turns More's Reduced motion on, then off, from the keyboard alone, and checks that the pressed
 * item keeps its box, its place in the Tab order and its check (the Phase 2 review's I7): opens
 * More with Enter on its summary, Tabs to the item, presses Enter, and does it again.
 */
export async function toggleReducedMotionByKeyboard(page: Page): Promise<void> {
  const summary = page.locator('details.studio-more > summary');
  const item = page.getByRole('button', { name: 'Reduced motion', exact: true });
  // More holds Reduced motion once the Look's state is ready, which a slow page shows after the shell.
  await expect(page.locator('details.studio-more [data-item="motion"] button')).toBeAttached();
  for (const pressed of ['true', 'false'] as const) {
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('details.studio-more')).toHaveAttribute('open', '');
    let reached = false;
    for (let step = 0; step < 20 && !reached; step += 1) {
      await page.keyboard.press('Tab');
      reached = await item.evaluate((element) => element === document.activeElement);
    }
    expect(reached, `Tab reaches Reduced motion, ${pressed === 'true' ? 'off' : 'on'}`).toBe(true);
    const box = (await item.boundingBox())!;
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);
    // Its focus ring shows.
    expect(await item.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe(
      'none',
    );
    await page.keyboard.press('Enter');
    // More closes as the item acts: read it where it is, hidden or not.
    const held = page.locator('details.studio-more [data-item="motion"] button');
    await expect(held).toHaveAttribute('aria-pressed', pressed);
    if (pressed === 'true')
      expect(
        await held.evaluate((element) => getComputedStyle(element, '::before').content),
      ).toContain('✓');
  }
}

/** The preview frame's first piece marked with `address` that the page shows (Studio v1.1, §5.4.2). */
export const framePiece = (page: Page, address: string): Locator =>
  page
    .frameLocator('iframe.preview-surface__frame')
    .locator(`[data-studio-field="${address}"]`)
    .filter({ visible: true })
    .first();

/**
 * Clicks the frame's first piece marked with `address` (or the frame's element `piece`), as the
 * owner does to edit it in place. The frame must be what's at the piece's centre: Playwright's
 * own check looks inside the frame alone, so a click Studio's drawer covers would land on the
 * drawer unremarked (the review's M12).
 */
export async function pickInFrame(page: Page, address: string | Locator): Promise<void> {
  const piece = typeof address === 'string' ? framePiece(page, address) : address;
  await piece.scrollIntoViewIfNeeded();
  const box = await piece.boundingBox();
  expect(box, 'the piece has a box').not.toBeNull();
  const top = await page.evaluate(
    ({ x, y }) =>
      document.elementFromPoint(x, y)?.matches('iframe.preview-surface__frame') ?? false,
    { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
  );
  expect(top, "the frame, not Studio, is at the piece's centre").toBe(true);
  await piece.click();
}

/** The in-place editor, by its title, the field's label. */
export const inPlaceEditor = (page: Page, label: string): Locator =>
  page.locator('.studio-inplace').filter({ has: page.getByText(label, { exact: true }) });
