import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { fixtureSiteSelecting } from '../../packages/variant-contract/src/contract-fixtures';
import { contractFixture } from '../../packages/variant-contract/src/node/fixtures';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { ownerApp } from '../harness/profile-matrix';
import { openDockStudio, openSection, pickInFrame, workingPortfolio } from '../harness/studio-dock';
import { frameElement, grantFrame, stage } from '../harness/studio-preview';
import { checkedIn, pick, picker } from '../harness/studio-tasks';

// A composition's path views in Studio's frame (Studio v1.1, §5.4.2; the fix-pass check's path
// views). Chapters puts each spine entry on a chapter page and the evidence and the index in the
// back matter, routes of their own past Home, the Work section and a case study. The frame keeps
// such a page when the owner follows a link to it, in Look and in Content, and across the reload
// after a Done, so its fields are clicked to edit there; the page switch shows none of its three
// pages pressed, and any of them leaves it. Demo keeps its own switch as it was.

const STUDIO = { type: 'route', description: '/studio' };
const FIXTURE = contractFixture('complete');
const DIR = path.dirname(FIXTURE.files.portfolio);
const SITE = fixtureSiteSelecting(readFileSync(FIXTURE.files.site, 'utf8'), 'chapters');
const SOURCE_FILES = Object.fromEntries(
  FIXTURE.unitFiles.map((file) => [file, readFileSync(path.join(DIR, file), 'utf8')]),
);
const secret = ownerSecret();
test.use({
  appOptions: {
    ...ownerApp(secret.hash),
    portfolio: FIXTURE.files.portfolio,
    siteText: SITE,
    sourceFiles: SOURCE_FILES,
  },
});

/** The frame's route: its document's path past the grant's own /preview/<grant> root. */
async function route(page: Page): Promise<string | null> {
  const frame = await (await frameElement(page).elementHandle())?.contentFrame();
  if (!frame) return null;
  return new URL(frame.url()).pathname.replace(/^\/preview\/[^/]+/, '') || '/';
}

/** Opens Studio in Look, then follows the frame's own first link whose path matches `to`. */
async function follow(page: Page, app: Parameters<typeof openDockStudio>[1], to: RegExp) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDockStudio(page, app, secret.password);
  const frame = await grantFrame(page);
  await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
  const hrefs = await frame
    .locator('a[href]')
    .evaluateAll((links) =>
      links.map((link) => new URL((link as HTMLAnchorElement).href).pathname),
    );
  const at = hrefs.findIndex((href) => to.test(href.replace(/^\/preview\/[^/]+/, '')));
  expect(at, `a link to ${to}`).toBeGreaterThanOrEqual(0);
  const link = frame.locator('a[href]').nth(at);
  await link.scrollIntoViewIfNeeded();
  await link.click();
  await expect.poll(() => route(page)).toMatch(to);
  // It stays there: Studio no longer sends it back to the page the switch last named.
  await page.waitForTimeout(3000);
  expect(await route(page)).toMatch(to);
  return frame;
}

test(
  'in Look, the frame keeps the back matter it followed a link to; the page switch shows none of its pages pressed, and Home leaves it',
  { annotation: [STUDIO] },
  async ({ page, app }) => {
    await follow(page, app, /^\/back-matter$/);
    const pages = picker(page.locator('.studio-dock-shell__frame-top'), 'Page');
    await expect(pages.locator('input:checked')).toHaveCount(0);
    await pick(pages, 'home');
    expect(await checkedIn(pages)).toBe('home');
    await expect.poll(() => route(page)).toBe('/');
  },
);

for (const [name, to, address] of [
  [
    'the back matter',
    /^\/back-matter$/,
    '[data-studio-field^="evidence["][data-studio-field$="].title"]',
  ],
  [
    'a chapter page',
    /^\/chapters\/[^/]+$/,
    '[data-studio-field^="chronology["][data-studio-field$="].title"]',
  ],
] as const) {
  test(
    `in Content, a field on ${name} is clicked to edit there, and after Done the reload keeps the frame on that page with the new words`,
    { annotation: [STUDIO] },
    async ({ page, app }) => {
      const frame = await follow(page, app, to);
      await openSection(page, 'Content');
      await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
      expect(await route(page)).toMatch(to);
      const piece = frame.locator(`${address}:not([data-studio-derived])`).first();
      await expect(piece).toBeVisible();
      await pickInFrame(page, piece);
      const editor = page.locator('.studio-inplace');
      await expect(editor).toBeVisible();
      const reloaded = page.waitForResponse('**/api/studio/preview.grant.mint');
      await editor.getByRole('textbox').fill('Renamed on its own page');
      await editor.getByRole('button', { name: 'Done' }).click();
      await expect
        .poll(async () => (await workingPortfolio(page)) ?? '')
        .toContain('Renamed on its own page');
      await reloaded;
      await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
      await expect.poll(() => route(page), { timeout: 15_000 }).toMatch(to);
      await expect(
        (await grantFrame(page)).getByText('Renamed on its own page').first(),
      ).toBeVisible({ timeout: 15_000 });
    },
  );
}
