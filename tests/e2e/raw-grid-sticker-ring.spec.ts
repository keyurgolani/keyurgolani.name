import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fixtureSiteSelecting } from '../../packages/variant-contract/src/contract-fixtures';
import { contractFixture } from '../../packages/variant-contract/src/node/fixtures';
import { expect, test } from '../harness/fixtures';
import { focusFindings } from '../quality/lib/a11y/interaction';
import { packCookie } from '../quality/lib/sweep';
import { keyboardFocus } from './focus-perimeter';

// Raw Grid's stickers, facts pinned beside the name, each a link. The ring sat inside the sticker's
// border, square and 2px off the link, and design languages broke it three ways: a pill's corners
// left it on the board, where the ink sticker's focus colour is under 3:1; a wide ring lay on the
// sticker's own rule; and a raised edge painted inside the sticker took its colour. Outside the
// sticker, it has to clear a raised edge painted there too. A sticker straightens while its link has
// focus, so its clips with focus and without are of it in two places, and the move alone could stand
// in for the ring: it's held straight here.

const FIXTURE = contractFixture('complete');
const DIR = path.dirname(FIXTURE.files.portfolio);
const annotation = [
  { type: 'route', description: '/' },
  { type: 'profile', description: 'read-only' },
];

/** The complete fixture through Raw Grid, its whole recipe the visitor's, so the cookie picks it. */
const SITE = fixtureSiteSelecting(readFileSync(FIXTURE.files.site, 'utf8'), 'raw-grid')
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

/** The platform's default recipe, then one for each other thing a language puts in the ring's way. */
const RECIPES = [
  { what: 'a pill', recipe: ['platform-neutral', 'warm-parchment', 'humanist-ui', 'light'] },
  { what: 'a wide ring', recipe: ['blueprint', 'control-room', 'swiss-grotesque', 'dark'] },
  {
    what: 'a raised edge inside the sticker',
    recipe: ['bauhaus-geometric', 'liquid-dusk', 'humanist-ui', 'dark'],
  },
  {
    what: 'a raised edge outside it',
    recipe: ['pixel-interface', 'paper-ink', 'editorial-serif', 'dark'],
  },
] as const;

for (const { what, recipe } of RECIPES) {
  const [designLanguage, colorScheme, typography, displayMode] = recipe;
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 390, height: 844 },
  ]) {
    for (const forcedColors of ['none', 'active'] as const) {
      test(
        `${what} (${designLanguage}) at ${viewport.width}${forcedColors === 'active' ? ' under forced colours' : ''}: each sticker's link has a whole ring`,
        { annotation },
        async ({ page, app }) => {
          const tuple = {
            variant: 'raw-grid',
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
            style.textContent = '.rg-stickers > .rg-sticker { rotate: none !important; }';
            document.head.append(style);
          });
          const links = page.locator('.rg-sticker a:visible');
          const count = await links.count();
          expect(count, 'stickers with a link').toBeGreaterThan(0);
          for (let at = 0; at < count; at += 1) {
            const active = await keyboardFocus(page, links.nth(at));
            expect(active.rounding?.width ?? 0, 'its ring is an outline').toBeGreaterThan(0);
            expect(await focusFindings(page, active), await links.nth(at).innerText()).toEqual([]);
          }
        },
      );
    }
  }
}
