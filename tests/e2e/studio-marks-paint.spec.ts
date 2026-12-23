import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Frame } from '@playwright/test';
import { fixtureSiteSelecting } from '../../packages/variant-contract/src/contract-fixtures';
import { FIRST_PARTY_PINS } from '../../packages/variant-contract/src/ids';
import { contractFixture } from '../../packages/variant-contract/src/node/fixtures';
import { expect, test } from '../harness/fixtures';
import { ownerSecret } from '../harness/owner-secret.mjs';
import { ownerApp } from '../harness/profile-matrix';
import { inFrame, openDockStudio, openTray, pickInTray } from '../harness/studio-dock';
import { grantFrame, stage } from '../harness/studio-preview';

// The paint check (Studio v1.1, §5.4.2; the Phase 3 plan's marking recipe, Step 4): a preview
// paints as the public page does. For each first-party composition, at a
// desktop's and a phone's size on the `complete` fixture, Studio's frame records every element's
// box but the Mark spans' (the kit tags each with data-studio-mark), then unwraps each
// Mark into its children and takes every data-studio-* attribute away, and records again. Every
// box must match within half a pixel.

const STUDIO = { type: 'route', description: '/studio' };
const FIXTURE = contractFixture('complete');
const DIR = path.dirname(FIXTURE.files.portfolio);
const SELECTED = 'editorial-evidence';
const SITE = fixtureSiteSelecting(readFileSync(FIXTURE.files.site, 'utf8'), SELECTED);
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

const MARKED = Object.keys(FIRST_PARTY_PINS).sort();

/** In the frame: the markers it holds, and every box that moves once the marks are taken away. */
function paintDiff(frame: Frame) {
  return frame.evaluate(() => {
    // The kit's Mark tags the spans a preview render adds, which the page's own spans never carry.
    const isMark = (element: Element) =>
      element.localName === 'span' && element.hasAttribute('data-studio-mark');
    const elements = [...document.body.querySelectorAll('*')].filter((element) => !isMark(element));
    const box = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x, y, width, height];
    };
    const before = elements.map(box);
    const fields = document.querySelectorAll('[data-studio-field]').length;
    const marks = [...document.body.querySelectorAll('span')].filter(isMark);
    for (const span of marks) span.replaceWith(...span.childNodes);
    for (const element of document.body.querySelectorAll('*')) {
      for (const { name } of [...element.attributes]) {
        if (name.startsWith('data-studio-')) element.removeAttribute(name);
      }
    }
    const after = elements.map(box);
    const moved = elements.flatMap((element, index) => {
      const was = before[index]!;
      const now = after[index]!;
      return was.some((value, at) => Math.abs(value - now[at]!) > 0.5)
        ? [
            `${element.localName}.${String(element.className)} [${was.map(Math.round)}] → [${now.map(Math.round)}]`,
          ]
        : [];
    });
    return { fields, marks: marks.length, moved };
  });
}

for (const id of MARKED) {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    test(
      `${id} at ${width}: the preview paints as the public page does, every box where it is without the marks`,
      { annotation: [STUDIO] },
      async ({ page, app }) => {
        test.setTimeout(120_000);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.setViewportSize({ width, height });
        await openDockStudio(page, app, secret.password);
        await grantFrame(page);
        await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
        // A worker's app keeps the draft an earlier test picked, so the selected one is picked too
        // when the frame shows another.
        await expect.poll(() => inFrame(page, 'data-variant')).not.toBeNull();
        if ((await inFrame(page, 'data-variant')) !== id) {
          // The pick saves, and the test waits for it: the worker's next test opens on this draft.
          const saved = page.waitForResponse(/\/api\/studio\/draft\.applyEdits/);
          const layout = await openTray(page, 'Layout');
          await pickInTray(layout, id);
          await page.keyboard.press('Escape');
          expect((await saved).ok(), 'the pick saved').toBe(true);
        }
        await expect.poll(() => inFrame(page, 'data-variant')).toBe(id);
        await expect(stage(page)).toHaveAttribute('data-phase', 'ready');
        const frame = await grantFrame(page);
        const result = await paintDiff(frame);
        expect(result.fields, 'the frame holds the composition’s markers').toBeGreaterThan(0);
        expect(result.moved, `${result.moved.length} boxes moved`).toEqual([]);
      },
    );
  }
}
