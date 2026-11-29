import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { seedDraft, signIn } from '../harness/preview-grants';
import { ownerApp } from '../harness/profile-matrix';
import { editAsFile } from '../harness/studio-dock';
import { checkedIn, openTask, optionsIn, pick, picker, reveal } from '../harness/studio-tasks';

// Retired ids in Studio (LANG-1, LANG-5a), against the built server with the
// password provider: a saved draft that names a retired design language,
// color scheme, and typography profile opens with each survivor checked,
// no retired id offered, the alias notices before publish, and nothing to
// save. A save of another axis writes that axis alone, and a pick on an
// aliased axis writes the owner's pick.
const STUDIO = { type: 'route', description: '/studio' };

const secret = ownerSecret();
test.use({ appOptions: ownerApp(secret.hash) });
test.describe.configure({ mode: 'serial' });

const SITE = `schemaVersion: 2
appearance:
  variant: editorial-evidence
  designLanguage: ant-inspired
  colorScheme: bookcloth
  typography: literary-reading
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

const RETIRED = {
  'Design language the site shows': ['ant-inspired', 'primer-inspired'],
  'Color scheme the site shows': ['bookcloth', 'paper-ink'],
  'Typography the site shows': ['literary-reading', 'editorial-serif'],
} as const;
const NOT_OFFERED = [
  'ant-inspired',
  'radix-inspired',
  'polaris-inspired',
  'atlassian-inspired',
  'bookcloth',
  'zinc',
  'earthy-clay',
  'literary-reading',
];

/** Every draft.applyEdits the page sends from now on, by its edits. */
function applied(page: Page): unknown[][] {
  const sent: unknown[][] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/studio/draft.applyEdits'))
      sent.push((request.postDataJSON() as { edits: unknown[] }).edits);
  });
  return sent;
}

const saveState = (page: Page) => page.locator('[data-slot="save"]');

test(
  'a draft that names retired ids opens on their survivors, offers none of them, says so before publish, and has nothing to save',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await seedDraft(app, 'Rowan Alias', SITE);
    await signIn(page, app, secret.password);
    const sent = applied(page);
    await openTask(page, 'Appearance');
    for (const [name, [retired, survivor]] of Object.entries(RETIRED)) {
      const group = picker(page, name);
      await reveal(group);
      await expect
        .poll(() => checkedIn(group), `${name} checks ${survivor} for ${retired}`)
        .toBe(survivor);
      const offered = await optionsIn(group);
      expect(offered, `${name} offers ${survivor}`).toContain(survivor);
      for (const id of NOT_OFFERED) expect(offered, `${name} offers ${id}`).not.toContain(id);
    }
    // The survivors are checked with nothing pending, so autosave writes nothing.
    await page.waitForTimeout(1500);
    expect(sent).toEqual([]);
    // The validator's own findings, once Studio has saved the draft and the server checked it:
    // a save from Content, which leaves the site document, aliases and all, as it was.
    await openTask(page, 'Content');
    await editAsFile(page);
    const portfolio = page.getByLabel(/^portfolio\.(?:yml|json)$/);
    await portfolio.fill(`${await portfolio.inputValue()}# saved from Studio\n`);
    await page.getByLabel(/^site\.(?:yml|json)$/).focus();
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    await expect(page.getByLabel(/^site\.(?:yml|json)$/)).toHaveValue(SITE);
    // Before publish: Checks lists the merges as warnings, none blocking.
    await openTask(page, 'Validation');
    const checks = page.getByRole('region', { name: 'Checks' });
    await expect(checks).toContainText('bookcloth was merged into paper-ink');
    await expect(checks).toContainText('literary-reading was merged into editorial-serif');
    await expect(checks).not.toContainText('Blocks publishing');
    expect(sent).toEqual([]);
  },
);

test(
  'a save of another axis writes that axis alone, and a pick on an aliased axis writes what the owner picked',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    const draft = await seedDraft(app, 'Rowan Alias', SITE);
    await signIn(page, app, secret.password);
    const sent = applied(page);
    await openTask(page, 'Appearance');
    await pick(picker(page, 'Display mode the site shows'), 'dark');
    await expect(saveState(page)).toContainText(`Draft saved, version ${draft.version + 1}`);
    expect(sent).toEqual([
      [{ document: 'site', pointer: '/appearance/displayMode', op: 'set', value: 'dark' }],
    ]);
    // The aliases are still the draft's: the survivors stay checked, with nothing pending.
    const colors = picker(page, 'Color scheme the site shows');
    await reveal(colors);
    await expect.poll(() => checkedIn(colors)).toBe('paper-ink');
    await pick(picker(page, 'Color scheme the site shows'), 'signal-paper');
    await pick(picker(page, 'Typography the site shows'), 'book-serif');
    await expect(saveState(page)).toContainText(/Draft saved, version \d+/);
    await page.waitForTimeout(1500);
    // Each pick wrote what the owner picked, and nothing of the axes left alone.
    expect(sent.slice(1).flat()).toEqual([
      { document: 'site', pointer: '/appearance/colorScheme', op: 'set', value: 'signal-paper' },
      { document: 'site', pointer: '/appearance/typography', op: 'set', value: 'book-serif' },
    ]);
  },
);
