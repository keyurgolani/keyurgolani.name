import { expect, type Locator, type Page } from '@playwright/test';

// Opening a Studio task the way the owner does (#8): through its link in the
// "Studio tasks" navigation, once the shell has loaded the draft. A
// fragment-only page.goto('/studio#<task>') right after signIn() sometimes
// never landed on the task (#129), and gave no page state when it didn't, so
// each step here fails on its own, with what the page shows. A fresh tab
// lands on Appearance, and a tab back on the task it last used (OWN-3), so a
// spec opens the task it wants, or sets studioLastTask. In the
// Appearance workspace (the Studio mockup, owner direction, 2026-10-25) the
// owner's task links sit in the top bar, and Demo Studio's behind its source
// menu, or at a phone's width behind the bar's menu, which this opens first.
// The state lines sit in that menu or out of sight, so the shell counts as
// loaded once they're in the page. The Appearance pickers' helpers live here
// too (lane B, the redesign brief's 3.6), one place for both Studios' specs.

/**
 * Demo Studio's frame of the latest document. While the stage's double-buffered frame swaps
 * (demo-frame.tsx, P-5 slice 4), the document on screen stays under the next one as a second
 * iframe, marked leaving, until the next has painted: this is the next one, and the only one
 * once the swap is done, so a spec that waits on a pick's document never sees two.
 */
export const DEMO_FRAME = 'iframe:not([data-twin="leaving"])';

/**
 * Opens the task whose link is named `label`, such as Appearance or Publish
 * history, and checks the link marks it as the current page.
 */
export async function openTask(page: Page, label: string): Promise<void> {
  // Owner Studio since v1.1: the dock shell, its sections in place of the tasks.
  if ((await page.locator('.studio-dock-shell').count()) > 0) return openDockSection(page, label);
  await attached(page, page.locator('.studio-state__lines'), `${label}: the shell loads the draft`);
  const navigation = page.getByRole('navigation', { name: 'Studio tasks' });
  const link = navigation.getByRole('link', { name: label, exact: true });
  const menu = page.locator('button[data-task-menu]').first();
  if (!(await link.isVisible()) && (await menu.count()) > 0) await menu.click();
  await shows(page, link, `${label}: the task's link shows`);
  const href = await link.getAttribute('href');
  await link.click();
  // A workspace's menu closes as its link is followed, so the check reads the link shown or not.
  await expect(
    page.locator(`nav[aria-label="Studio tasks"] a.studio-shell__task[href="${href}"]`).first(),
  ).toHaveAttribute('aria-current', 'page');
}

/** Each classic task, as the dock shell has it: its section, or Checks (Studio v1.1). */
const DOCK_SECTION: Readonly<Record<string, string>> = {
  Appearance: 'Look',
  Content: 'Content',
  'Case studies': 'Content',
  'Case studies and artifacts': 'Content',
  Media: 'Content',
  Site: 'Content',
  'Publish history': 'History',
  History: 'History',
  Validation: 'Checks',
};

/** Opens the dock shell's section for a classic task, once the shell has read the draft. */
async function openDockSection(page: Page, label: string): Promise<void> {
  const section = DOCK_SECTION[label] ?? label;
  await expect(page.locator('.studio-state__waiting')).toHaveCount(0);
  if (section === 'Checks') {
    await page.evaluate(() => {
      window.location.hash = 'validation';
    });
    await shows(page, page.getByRole('region', { name: 'Checks' }), `${label}: Checks shows`);
    return;
  }
  const link = page
    .getByRole('navigation', { name: 'Studio sections' })
    .getByRole('link', { name: section, exact: true });
  await link.click();
  await expect(link).toHaveAttribute('aria-current', 'page');
}

/** Waits for `target`, and on failure, logs the step and the main region's text. */
export async function shows(page: Page, target: Locator, step: string): Promise<void> {
  try {
    await expect(target).toBeVisible();
  } catch (error) {
    await logMain(page, step);
    throw error;
  }
}

/** Waits for `target` in the page, shown or behind a disclosure, and on failure logs as shows() does. */
async function attached(page: Page, target: Locator, step: string): Promise<void> {
  try {
    await expect(target).toBeAttached();
  } catch (error) {
    await logMain(page, step);
    throw error;
  }
}

async function logMain(page: Page, step: string): Promise<void> {
  const text = await page
    .locator('main')
    .innerText()
    .catch(() => '(no main)');
  console.log(`studio: ${step} failed; the page shows:\n${text}`);
}

/**
 * An Appearance picker's radio group, by its accessible name, shown or in a
 * closed section of the rail's accordion, which pick() opens.
 */
export const picker = (scope: Page | Locator, name: string): Locator => {
  const setting = DOCK_SETTING[name];
  if (!setting) return scope.getByRole('radiogroup', { name, exact: true, includeHidden: true });
  // In the dock shell the picker is its setting's tray's, named in the owner's words.
  const group = scope.getByRole('radiogroup', {
    name: new RegExp(`^(?:${name}|${setting} the site shows)$`),
    includeHidden: true,
  });
  trays.set(group, { page: 'page' in scope ? scope.page() : scope, setting });
  return group;
};

/** Each Appearance picker's setting in the dock shell (Studio v1.1, §5.3.1). */
const DOCK_SETTING: Readonly<Record<string, string>> = {
  // Demo's pickers, by the names its split gave them (Studio v1.1, §5.7).
  Composition: 'Layout',
  'Color scheme': 'Colors',
  Typography: 'Fonts',
  'Design language': 'Style',
  'Display mode': 'Light & dark',
  'Composition the site shows': 'Layout',
  'Color scheme the site shows': 'Colors',
  'Typography the site shows': 'Fonts',
  'Design language the site shows': 'Style',
  'Display mode the site shows': 'Light & dark',
};

/** The dock setting whose tray holds a picker() group, for reveal(). */
const trays = new WeakMap<Locator, { page: Page; setting: string }>();

/**
 * The value a picker has checked, by its option's data-option: each option is a label around a
 * native radio. In the dock shell, a closed tray opens first.
 */
export async function checkedIn(group: Locator): Promise<string | null> {
  if (trays.has(group) && !(await group.isVisible())) await reveal(group);
  return group.locator('label:has(> input:checked)').getAttribute('data-option');
}

/**
 * Before the composition picker is read, every family in it, as pick() does: it opens on All
 * (v1.1 G2), but a family chip picked earlier narrows it, and a read of one family alone misses
 * the rest (demo-studio-compare's grid of four counted 3 of 14). Its section opens first, as for
 * a pick. One out of reach, a phone's sheet on another tab with no section to open, reads as it
 * stands. Any other picker has no families and reads as it stands.
 */
async function underAll(group: Locator): Promise<void> {
  const box = group.locator(
    'xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " studio-compositions ")]',
  );
  if ((await box.count()) === 0) return;
  const fold = group.locator(
    'xpath=ancestor::details[contains(@class, "studio-dock-shell__fold")]',
  );
  if (!(await group.isVisible()) && (await fold.count()) === 0) return;
  await reveal(group);
  await showAllFamilies(group);
}

/** The data-option of every option in `group` that `selector` matches, in order, the composition picker's under All. */
async function valuesIn(group: Locator, selector: string): Promise<string[]> {
  await underAll(group);
  return group
    .locator(selector)
    .evaluateAll((radios) => radios.map((radio) => radio.getAttribute('data-option') ?? ''));
}

/** Every value a picker offers, in order, by data-option: one held off too, as Case study with none. */
export const optionsIn = (group: Locator) => valuesIn(group, 'label[data-option]');

/** The options `group` lets the owner pick, in order: every one it lists but those held off. */
export const readyIn = (group: Locator) =>
  valuesIn(group, 'label[data-option]:not(:has(> input:disabled))');

/** The options `group` lists but holds off, as compositions still in progress (A2). */
export const heldIn = (group: Locator) =>
  valuesIn(group, 'label[data-option]:has(> input:disabled)');

/**
 * Opens the rail's section that holds `group`, when it's a closed one: on wide
 * screens the axes are an accordion, one open at a time.
 */
export async function reveal(group: Locator): Promise<void> {
  if (await group.isVisible()) return;
  const tray = trays.get(group);
  if (tray && (await tray.page.getByRole('navigation', { name: 'Look' }).count()) > 0) {
    // The dock shell: the setting's tray opens it.
    const open = tray.page
      .getByRole('group', { name: 'Settings' })
      .getByRole('button', { name: new RegExp(`^${tray.setting}\\s*:`) });
    if ((await open.getAttribute('aria-expanded')) !== 'true') await open.click();
    await expect(group).toBeVisible();
    return;
  }
  const fold = group.locator(
    'xpath=ancestor::details[contains(@class, "studio-dock-shell__fold")]',
  );
  if ((await fold.count()) > 0) await fold.locator(':scope > summary').click();
  await expect(group).toBeVisible();
}

/**
 * Shows every family in the composition picker that holds `group`, by its All chip: with more
 * than 8 compositions ready the picker opens on the current one's family (pickers.tsx), so one
 * from another family isn't in the group until All is pressed. Nothing when it has no chips.
 */
/** The composition picker's family chips, the nearest group of them around `group`. */
export function familyChips(group: Locator): Locator {
  const name = 'Layout families, ready ones';
  return group
    .locator('xpath=ancestor::*')
    .filter({ has: group.page().getByRole('group', { name, exact: true }) })
    .last()
    .getByRole('group', { name, exact: true });
}

export async function showAllFamilies(group: Locator): Promise<void> {
  const chips = familyChips(group);
  if ((await chips.count()) === 0) return;
  const all = chips.getByRole('button', { name: /^All/ });
  if ((await all.getAttribute('aria-pressed')) !== 'true') await all.click();
  await expect(all).toHaveAttribute('aria-pressed', 'true');
}

/** Checks `value` in a picker, by a click on its option, opening its section first. */
export async function pick(group: Locator, value: string): Promise<void> {
  await reveal(group);
  const option = group.locator(`label[data-option="${value}"]`);
  // A composition from another family than the checked one's shows under All.
  if ((await option.count()) === 0) await showAllFamilies(group);
  await option.scrollIntoViewIfNeeded();
  await option.click();
  await expect(option.locator('input')).toBeChecked();
}

/** Opens the dock shell's More, if it isn't open, and returns it. */
export async function openDockMore(page: Page): Promise<Locator> {
  const more = page.locator('details.studio-more');
  if ((await more.getAttribute('open')) === null) await more.locator(':scope > summary').click();
  return more;
}

/** Reset demo, from More in the dock shell (Studio v1.1, §5.7). */
export async function resetDemo(page: Page): Promise<void> {
  const more = await openDockMore(page);
  await more.getByRole('button', { name: 'Reset demo', exact: true }).click();
}

/** Compare, from the Layout tray in the dock shell (Studio v1.1, §5.3.2). */
export async function startCompare(page: Page): Promise<void> {
  const layout = page
    .getByRole('group', { name: 'Settings' })
    .getByRole('button', { name: /^Layout\s*:/ });
  if ((await layout.getAttribute('aria-expanded')) !== 'true') await layout.click();
  await page
    .getByRole('dialog', { name: 'Layout', exact: true })
    .getByRole('button', { name: 'Compare', exact: true })
    .click();
}

/** Demo Studio is ready: the dock shell, its backend loaded (Studio v1.1, §5.7). */
export async function demoReady(page: Page): Promise<void> {
  await expect(page.locator('.studio-dock-shell')).toBeVisible();
  await expect(page.locator('.studio-state__waiting')).toHaveCount(0);
  await expect(page.locator('details.studio-more > summary')).toBeVisible();
}
