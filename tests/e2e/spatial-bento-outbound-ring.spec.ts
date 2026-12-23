import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { fixtureSiteSelecting } from '../../packages/variant-contract/src/contract-fixtures';
import { contractFixture } from '../../packages/variant-contract/src/node/fixtures';
import { expect, test } from '../harness/fixtures';
import { clipAround, focusFindings, frames } from '../quality/lib/a11y/interaction';
import type { Active } from '../quality/lib/a11y/probe';
import { decodePng, pixel } from '../quality/lib/pixels';
import { packCookie } from '../quality/lib/sweep';
import { keyboardFocus } from './focus-perimeter';

// The links in Spatial Bento's works. One that leaves the site ends in an arrow, an inline block a
// little taller than the words, and an outline goes round an inline link's words and its inline
// blocks both, so the ring stepped out round the arrow. In a face with a short descent the link's
// underline ran under the ring too, and took the change of colour from it. And a work's tile lifts
// while focus is in it, on a phone by part of a pixel, which spread every ring in it over three
// rows, none of them whole. Each link here has a whole ring, and one that leaves the site rings as
// one box: it reaches no further than its offset and width past the link's own box, on every side.
// The lift moves the tile between the clip with focus and the clip without, and the move alone
// could stand in for the ring: the tile is held where its own lift puts it.

const FIXTURE = contractFixture('complete');
const DIR = path.dirname(FIXTURE.files.portfolio);
const annotation = [
  { type: 'route', description: '/' },
  { type: 'profile', description: 'read-only' },
];

/** The complete fixture through Spatial Bento, its whole recipe the visitor's, so the cookie picks it. */
const SITE = fixtureSiteSelecting(readFileSync(FIXTURE.files.site, 'utf8'), 'spatial-bento')
  .replace('\n  designLanguage: locked\n', '\n  designLanguage: selectable\n')
  .replace('\n  typography: locked\n', '\n  typography: selectable\n');

test.use({
  appOptions: {
    portfolio: FIXTURE.files.portfolio,
    siteText: SITE,
    sourceFiles: Object.fromEntries(
      FIXTURE.unitFiles.map((file) => [file, readFileSync(path.join(DIR, file), 'utf8')]),
    ),
  },
});

/** The platform's default recipe, then one for each other thing in a ring's way. */
const RECIPES = [
  {
    what: 'an arrow taller than the words',
    recipe: ['platform-neutral', 'warm-parchment', 'humanist-ui', 'light'],
    forcedColors: 'none',
  },
  {
    what: 'an underline under the ring',
    recipe: ['platform-neutral', 'warm-parchment', 'accessible-reading', 'light'],
    forcedColors: 'none',
  },
  {
    what: 'a tile lifted between pixels, under forced colours',
    recipe: ['primer-inspired', 'arctic-aurora', 'accessible-reading', 'dark'],
    forcedColors: 'active',
  },
] as const;

/** How far past the link's box what focus draws reaches, in CSS px, on the side it reaches furthest. */
async function reachPast(page: Page, active: Active): Promise<number> {
  const { box } = active;
  const clip = clipAround(box, 16, page.viewportSize()!)!;
  const shot = async () =>
    decodePng(await page.screenshot({ clip, animations: 'disabled', caret: 'hide' }));
  const focused = await shot();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await frames(page);
  const blurred = await shot();
  let past = 0;
  for (let at = 0; at < focused.width * focused.height; at += 1) {
    const [a, b] = [pixel(focused, at), pixel(blurred, at)];
    if (a[0] === b[0] && a[1] === b[1] && a[2] === b[2]) continue;
    const x = clip.x + (at % focused.width);
    const y = clip.y + Math.floor(at / focused.width);
    past = Math.max(
      past,
      box.x - x,
      box.y - y,
      x + 1 - (box.x + box.width),
      y + 1 - (box.y + box.height),
    );
  }
  return past;
}

for (const { what, recipe, forcedColors } of RECIPES) {
  const [designLanguage, colorScheme, typography, displayMode] = recipe;
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    test(
      `${what} (${designLanguage}, ${typography}) at ${viewport.width}: each link in a work has a whole ring, and one that leaves the site rings as one box`,
      { annotation },
      async ({ page, app }) => {
        test.setTimeout(120_000);
        const tuple = {
          variant: 'spatial-bento',
          designLanguage,
          colorScheme,
          typography,
          displayMode,
        };
        await page.context().addCookies([packCookie({ tuple }, app.origin)]);
        await page.setViewportSize(viewport);
        await page.emulateMedia({ forcedColors });
        await page.goto('/', { waitUntil: 'networkidle' });
        const boundary = page.locator('[data-variant]').first();
        await expect(boundary).toHaveAttribute('data-design-language', designLanguage);
        await expect(boundary).toHaveAttribute('data-color-scheme', colorScheme);
        await expect(boundary).toHaveAttribute('data-typography', typography);
        await page.evaluate(() => {
          const style = document.createElement('style');
          style.textContent = '.sb-work { transition: none !important; }';
          document.head.append(style);
          return document.fonts.ready.then(() => undefined);
        });
        const links = page.locator('.sb-work a:visible');
        const count = await links.count();
        expect(count, "the works' links").toBeGreaterThan(0);
        expect(
          await page.locator('.sb-work a[data-outbound]:visible').count(),
          'the ones that leave the site',
        ).toBeGreaterThan(0);
        const rings: string[] = [];
        for (let at = 0; at < count; at += 1) {
          const link = links.nth(at);
          await keyboardFocus(page, link);
          await link.evaluate((el) => {
            const tile = el.closest<HTMLElement>('.sb-work')!;
            tile.style.setProperty('translate', getComputedStyle(tile).translate, 'important');
          });
          const name = await link.innerText();
          for (const finding of await focusFindings(page, await keyboardFocus(page, link))) {
            rings.push(`${name}: ${finding.rule}, ${finding.actual}`);
          }
          if ((await link.getAttribute('data-outbound')) === null) continue;
          const again = await keyboardFocus(page, link);
          const { offset, width: line } = again.rounding!;
          const past = await reachPast(page, again);
          // A pixel of slack: the box sits between pixels, and the outline is painted on them.
          if (past > offset + line! + 1) {
            rings.push(`${name}: reaches ${past.toFixed(1)}px past its box, not ${offset + line!}`);
          }
        }
        expect(rings).toEqual([]);
      },
    );
  }
}
