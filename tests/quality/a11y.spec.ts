import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { focusFindings } from './lib/a11y/interaction';
import { killSwitches, MOTION_SAMPLER, osWinsFindings } from './lib/a11y/motion';
import { inPage, type Active } from './lib/a11y/probe';
import { NOT_FOUND_PATH } from './lib/state-fixtures';
import { qualityWeb } from './lib/env';
import { expect, test } from './fixtures';

// The motion checks that run once a build, on the harness project's server
// (#11, Slice 2, item 10, and the owner's [31]):
//
// - OS reduced motion wins: on #19's primitives page, every presentation
//   boundary told motion is full and enhancement is on (a preview's
//   override; the site's respect-os and the visitor's default allow no
//   more), under OS reduce, with and without JavaScript. Reduced motion
//   holds, and the boundaries' motion tokens are the reduced ones.
// - The compiled-CSS audit: no stylesheet the quality build compiled, the
//   host's or a pack's, has a universal !important motion kill switch.
// - The focus ring on a phone, where Chromium's own is under 3:1: the skip
//   link that starts every document boundary, the 404's included, rings in
//   the platform stylesheet's ring, in the scheme's focus color, over the
//   host's currentColor one (apps/web/src/app/experience-base.css), and a
//   variant's own focus style, which is unlayered, wins over both. Studio's own error and 404 pages
//   ring through Studio's stylesheet; an element outside
//   the boundary, as Studio's are, keeps the browser's own ring. A preview
//   document is the same ExperienceDocument tree as /, so / stands for it.
// - The Extended tier on a 320px phone: its display headline wraps, its
//   table scrolls inside its figure, and no number breaks across lines.

const PRIMITIVES = { type: 'route', description: '/_fixtures/appearance' };
const READ_ONLY = { type: 'profile', description: 'read-only' };

test.describe('under OS reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const javaScriptEnabled of [true, false]) {
    test.describe(javaScriptEnabled ? 'with JavaScript' : 'without JavaScript', () => {
      test.use({ javaScriptEnabled });
      test(
        'OS reduced motion wins over the site, the visitor, and a preview',
        { annotation: [PRIMITIVES, READ_ONLY] },
        async ({ page }) => {
          await page.addInitScript(MOTION_SAMPLER);
          const response = await page.goto('/_fixtures/appearance', { waitUntil: 'load' });
          expect(response?.status()).toBe(200);
          expect(await osWinsFindings(page)).toEqual([]);
        },
      );
    });
  }
});

/** Every .css file under `dir`, recursively; none for a missing directory. */
function cssFiles(dir: string): string[] {
  try {
    return readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.css'))
      .map((name) => path.join(dir, name));
  } catch {
    return [];
  }
}

test(
  'no compiled stylesheet kills motion with a universal !important rule',
  { annotation: [{ type: 'route', description: '/' }, READ_ONLY] },
  () => {
    const web = qualityWeb();
    const files = [
      ...cssFiles(path.join(web, '.next', 'static')),
      ...cssFiles(path.join(web, 'public', '_portfolio')),
    ];
    // An empty build would pass anything.
    expect(files.length, 'the quality build compiled stylesheets').toBeGreaterThan(0);
    const found = files.flatMap((file) =>
      killSwitches(readFileSync(file, 'utf8')).map(
        ({ selector, declaration }) =>
          `${path.relative(web, file)}: ${selector} { ${declaration} }`,
      ),
    );
    expect(found).toEqual([]);
  },
);

test.describe("the host's focus ring on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  /** The style of the outline the focused element draws. */
  const outline = (page: import('@playwright/test').Page) =>
    page.evaluate(() => {
      const style = getComputedStyle(document.activeElement!);
      return {
        style: style.outlineStyle,
        width: style.outlineWidth,
        color: style.outlineColor,
        text: style.color,
      };
    });

  /** The boundary's focus color, as an element in it resolves `--color-focus`. */
  const focusColor = (page: import('@playwright/test').Page) =>
    page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--color-focus)';
      document.querySelector('[data-appearance-boundary="document"]')!.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });

  for (const [route, status] of [
    ['/', 200],
    [NOT_FOUND_PATH, 404],
  ] as const) {
    test(
      `the skip link on ${route}, its first stop, rings in the scheme's focus color, at 3:1 or more`,
      { annotation: [{ type: 'route', description: route }, READ_ONLY] },
      async ({ page }) => {
        expect((await page.goto(route))?.status()).toBe(status);
        await page.keyboard.press('Tab');
        const active = await inPage<Active>(page, { kind: 'active' });
        expect(active.none).toBe(false);
        // The document boundary's skip link (#19, Slice 4), the 404's too,
        // which the platform stylesheet's ring reaches over the host's.
        expect(
          await page.evaluate(() => document.activeElement?.getAttribute('data-ui-slot')),
        ).toBe('skip-link');
        const ring = await outline(page);
        expect(ring.style).toBe('solid');
        expect(parseFloat(ring.width)).toBeGreaterThanOrEqual(2);
        expect(ring.color).toBe(await focusColor(page));
        expect(await focusFindings(page, active)).toEqual([]);
      },
    );
  }

  test(
    "a variant's own focus style, unlayered, wins over the host's",
    { annotation: [{ type: 'route', description: '/' }, READ_ONLY] },
    async ({ page }) => {
      await page.goto('/');
      await page.evaluate(() => {
        const style = document.createElement('style');
        style.textContent = '[data-variant] :focus-visible { outline: 3px dashed rgb(1, 2, 3); }';
        document.head.append(style);
      });
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      expect(await outline(page)).toMatchObject({
        style: 'dashed',
        width: '3px',
        color: 'rgb(1, 2, 3)',
      });
    },
  );

  test(
    "the host's ring stays off an element outside the portfolio's boundary, as Studio's are",
    { annotation: [{ type: 'route', description: '/' }, READ_ONLY] },
    async ({ page }) => {
      await page.goto('/');
      await page.keyboard.press('Tab');
      await page.evaluate(() => {
        const button = document.createElement('button');
        button.textContent = 'Outside';
        document.body.append(button);
        button.focus();
      });
      expect(await page.evaluate(() => document.activeElement?.matches(':focus-visible'))).toBe(
        true,
      );
      const ring = await outline(page);
      expect(`${ring.style} ${ring.width}`).not.toBe('solid 2px');
    },
  );

  test(
    "Studio's own error page rings in Studio's stylesheet's ring",
    { annotation: [{ type: 'route', description: '/studio/[...]' }, READ_ONLY] },
    async ({ page }) => {
      // Only Studio's layout loads studio.css, and this read-only server
      // serves no Studio, so the compiled sheet is loaded into a page of its
      // own, with the markup Studio's error page renders in its layout (Studio has no 404 page
      // of its own: an unknown /studio path gets the site's, so the Phase 2 review's 6b deleted it).
      const web = qualityWeb();
      const sheets = cssFiles(path.join(web, '.next', 'static'))
        .map((file) => readFileSync(file, 'utf8'))
        .filter((css) => css.includes('--studio-sentinel'));
      expect(sheets.length, "Studio's compiled stylesheet").toBeGreaterThan(0);
      await page.setContent(
        `<style>${sheets.join('\n')}</style><body class="studio"><main class="studio-chrome"><h1>Something went wrong</h1><p><a href="/">Go to the home page</a></p></main></body>`,
      );
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement?.textContent)).toBe(
        'Go to the home page',
      );
      // Since Studio v1.1 (§5.8) the ring is the dock shell's, in its focus color, `--st-focus`
      // on .studio, which studio-sign-in-look.spec.ts holds to 3:1 on the ground; before, it
      // was the text's color.
      const shellFocus = await page.evaluate(() => {
        const main = document.querySelector('main.studio-chrome')!;
        if (getComputedStyle(main).getPropertyValue('--st-focus').trim() === '') return null;
        const probe = document.createElement('span');
        probe.style.color = 'var(--st-focus)';
        main.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      });
      expect(shellFocus, "the dock shell's focus color, on Studio's pages").not.toBeNull();
      const ring = await outline(page);
      expect(ring).toEqual({ style: 'solid', width: '2px', color: shellFocus, text: ring.text });
    },
  );
});

test.describe('the Extended tier on a 320px phone', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test(
    'the display headline wraps, a table still scrolls in its region, and no number breaks',
    { annotation: [PRIMITIVES, READ_ONLY] },
    async ({ page }) => {
      await page.goto(
        '/_fixtures/appearance?language=fixture-language-extended&scheme=fixture-scheme-extended&type=fixture-typography-extended',
        { waitUntil: 'load' },
      );
      const layout = await page.evaluate(() => {
        // Six more numeric columns, so the table is wider than a 320px
        // figure in any font, unless a number breaks to fit.
        const figure = document.querySelector('[data-ui-slot="data-display"]')!;
        for (const row of figure.querySelectorAll('tr')) {
          const header = row.parentElement?.localName === 'thead';
          for (let i = 0; i < 6; i++) {
            const cell = document.createElement(header ? 'th' : 'td');
            cell.dataset.uiSlot = header ? 'data-display.header' : 'data-display.cell';
            cell.dataset.state = 'numeric';
            cell.textContent = header ? `Q${i + 1}` : `${i + 1},234,567.89`;
            row.append(cell);
          }
        }
        // The lines the element's text sits on, leaving out a bar drawn below it.
        const lines = (el: Element) => {
          const tops = new Set<number>();
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!node.textContent?.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const rect of range.getClientRects()) tops.add(Math.round(rect.top));
          }
          return tops.size;
        };
        const headline = document.querySelector('[data-type-role="display"]')!;
        return {
          scrollWidth: document.scrollingElement!.scrollWidth,
          headline: {
            right: Math.round(headline.getBoundingClientRect().right),
            lines: lines(headline),
          },
          tableScrolls: figure.scrollWidth > figure.clientWidth,
          numbers: [
            ...document.querySelectorAll(
              '[data-type-role="numeric"], [data-ui-slot="data-display.cell"][data-state="numeric"]',
            ),
          ]
            .filter((el) => (el.textContent ?? '').trim() !== '')
            .map((el) => ({ text: el.textContent!.trim(), lines: lines(el) })),
        };
      });
      expect(layout.scrollWidth, 'the page scrolls sideways').toBeLessThanOrEqual(320);
      expect(layout.headline.right, 'the headline fits the line').toBeLessThanOrEqual(320);
      expect(layout.headline.lines, 'the headline wraps').toBeGreaterThan(1);
      expect(layout.tableScrolls, 'the table scrolls inside its figure').toBe(true);
      expect(layout.numbers.length).toBeGreaterThan(0);
      expect(layout.numbers.filter((each) => each.lines > 1)).toEqual([]);
    },
  );
});
