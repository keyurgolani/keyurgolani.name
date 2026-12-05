import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fixtureSiteSelecting } from '../../packages/variant-contract/src/contract-fixtures';
import { contractFixture } from '../../packages/variant-contract/src/node/fixtures';
import type { Page } from '@playwright/test';
import { expect, test } from '../harness/fixtures';

// Row 108: the quality cell swiss-signal complete /work/project-name x platform-neutral high-contrast at
// 390x844 default recorded keyboard/focus-return on the Index button, intermittently (1 of 4 on
// 0742c1dde). Tab past the sheet's last control closes it, and its button gets focus back: the close came
// in one task and the return in a later one (a setTimeout), so whatever read focus in between, the
// harness's check among them, found it on the element after the sheet. Deterministic, not by luck: right
// after every hidePopover() call, a microtask notes where focus is, which is the end of the close's own
// task. Focus is on the button there. Two guards keep the other exits as they are: Shift+Tab off the
// sheet's first link goes to its button, the browser's own move, and leaves the sheet open; a pointer click
// outside closes it and leaves focus where the click put it, with no late return to the button. The specs
// calling this are swiss-signal-index-focus-return-{hc390,system1440}.spec.ts, one tuple a file, as each
// is a server of its own.
//
// v1.0.2-rc.1's shard 440 (swiss-signal missing-media x platform-neutral high-contrast at 1024x768
// default) recorded keyboard/state on the same button: "aria-expanded goes back to false once it
// closes", it stays true. The same Tab closes the sheet and gives focus back in one task, but the button's
// aria-expanded followed only the popover's toggle event, which comes in a later task, so the harness's
// read just after the close, or a screen reader announcing the focused button, found it still expanded.
// The same microtask notes the button's aria-expanded, and it must say false there. Opening, the button
// says so before the popover's toggle event too: a capture listener on the window, which runs before the
// sheet's own, notes the button's aria-expanded as each toggle event arrives, so a close and a quick
// reopen never leave it saying collapsed over an open sheet.

const FIXTURE = contractFixture('complete');
const DIR = path.dirname(FIXTURE.files.portfolio);
const SHEET = '#ss--index';

export function defineFocusReturn(
  displayMode: 'system' | 'high-contrast',
  cases: readonly (readonly [number, number, boolean])[],
) {
  test.use({
    appOptions: {
      portfolio: FIXTURE.files.portfolio,
      siteText: fixtureSiteSelecting(readFileSync(FIXTURE.files.site, 'utf8'), 'swiss-signal')
        .replace(/designLanguage: .*/, 'designLanguage: platform-neutral')
        .replace(/colorScheme: .*/, 'colorScheme: warm-parchment')
        .replace(/typography: .*/, 'typography: humanist-ui')
        .replace(/displayMode: .*/, `displayMode: ${displayMode}`),
      sourceFiles: Object.fromEntries(
        FIXTURE.unitFiles.map((file) => [file, readFileSync(path.join(DIR, file), 'utf8')]),
      ),
    },
  });

  const WHERE = `(() => {
  const log = [];
  const expanded = [];
  Object.defineProperty(window, '__ssHideLog', { value: log });
  Object.defineProperty(window, '__ssHideExpanded', { value: expanded });
  const toggled = [];
  Object.defineProperty(window, '__ssToggleExpanded', { value: toggled });
  window.addEventListener(
    'toggle',
    (event) => {
      if (!(event.target instanceof Element) || event.target.id !== 'ss--index') return;
      const button = document.querySelector('.ss-index__button');
      toggled.push(event.newState + ':' + (button ? String(button.getAttribute('aria-expanded')) : 'no button'));
    },
    true,
  );
  const hide = HTMLElement.prototype.hidePopover;
  HTMLElement.prototype.hidePopover = function (...args) {
    const out = hide.apply(this, args);
    queueMicrotask(() => {
      const el = document.activeElement;
      log.push(el ? el.localName + [...el.classList].map((c) => '.' + c).join('') : 'none');
      const button = document.querySelector('.ss-index__button');
      expanded.push(button ? String(button.getAttribute('aria-expanded')) : 'no button');
    });
    return out;
  };
})();`;

  const hideLog = (page: Page) =>
    page.evaluate(() => (window as unknown as { __ssHideLog: string[] }).__ssHideLog.splice(0));
  const hideExpanded = (page: Page) =>
    page.evaluate(() =>
      (window as unknown as { __ssHideExpanded: string[] }).__ssHideExpanded.splice(0),
    );
  /** The toggle events that have come since the last read, each with the button's aria-expanded then. */
  const toggleExpanded = async (page: Page) => {
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { __ssToggleExpanded: string[] }).__ssToggleExpanded.length,
        ),
      )
      .toBeGreaterThan(0);
    return page.evaluate(() =>
      (window as unknown as { __ssToggleExpanded: string[] }).__ssToggleExpanded.splice(0),
    );
  };
  const isOpen = (page: Page) =>
    page.locator(SHEET).evaluate((sheet) => sheet.matches(':popover-open'));

  /** The page live, the Index opened from the keyboard, the hide log empty. */
  async function openFromKeyboard(page: Page) {
    await page.addInitScript(WHERE);
    await page.goto('/work/project-name', { waitUntil: 'networkidle' });
    await expect(page.locator('.ss')).toHaveAttribute('data-ss-live', '');
    const button = page.locator('.ss-index__button');
    await button.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => isOpen(page)).toBe(true);
    await hideLog(page);
    await hideExpanded(page);
    return button;
  }

  for (const [width, height, mobile] of cases)
    test.describe(`at ${width}, ${displayMode}`, () => {
      test.use({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
      const annotation = [{ type: 'route', description: '/work/project-name' }];

      test(
        "Tab past the Index sheet's last control closes it and gives focus back to its button in the same task",
        { annotation },
        async ({ page }) => {
          const button = await openFromKeyboard(page);
          await page.locator(`${SHEET} :is(a, button):visible`).last().focus();
          await hideLog(page);
          await page.keyboard.press('Tab');
          await expect.poll(() => isOpen(page)).toBe(false);
          const log = await hideLog(page);
          expect(log.length, 'the sheet closed').toBeGreaterThan(0);
          expect(log[0], 'where focus is at the end of the close task').toBe(
            'button.ss-index__button',
          );
          await expect(button).toBeFocused();
        },
      );

      test(
        "Tab past the Index sheet's last control closes it, and its button says it's closed in the same task",
        { annotation },
        async ({ page }) => {
          const button = await openFromKeyboard(page);
          await expect(button).toHaveAttribute('aria-expanded', 'true');
          await page.locator(`${SHEET} :is(a, button):visible`).last().focus();
          await hideExpanded(page);
          await page.keyboard.press('Tab');
          await expect.poll(() => isOpen(page)).toBe(false);
          const expanded = await hideExpanded(page);
          expect(expanded.length, 'the sheet closed').toBeGreaterThan(0);
          expect(expanded[0], "the button's aria-expanded at the end of the close task").toBe(
            'false',
          );
          await expect(button).toHaveAttribute('aria-expanded', 'false');
        },
      );

      test(
        "the Index button says whether the sheet is open before the popover's toggle event, opening and closing",
        { annotation },
        async ({ page }) => {
          const button = await openFromKeyboard(page);
          expect(await toggleExpanded(page), 'aria-expanded as the opening toggle arrives').toEqual(
            ['open:true'],
          );
          await page.keyboard.press('Escape');
          await expect.poll(() => isOpen(page)).toBe(false);
          expect(await toggleExpanded(page), 'aria-expanded as the closing toggle arrives').toEqual(
            ['closed:false'],
          );
          await expect(button).toHaveAttribute('aria-expanded', 'false');
        },
      );

      test(
        "Shift+Tab off the Index sheet's first link goes to its button and leaves the sheet open (guard)",
        { annotation },
        async ({ page }) => {
          const button = await openFromKeyboard(page);
          await expect(page.locator(`${SHEET} a[href]`).first()).toBeFocused();
          await page.keyboard.press('Shift+Tab');
          await expect(button).toBeFocused();
          expect(await isOpen(page), 'the sheet stays open').toBe(true);
          expect(await hideLog(page), 'nothing closed it').toEqual([]);
        },
      );

      test(
        'a pointer click outside the open Index sheet closes it and leaves focus where the click put it (guard)',
        { annotation },
        async ({ page }) => {
          const button = await openFromKeyboard(page);
          await page.locator(`${SHEET} :is(a, button):visible`).last().focus();
          // A point on the masthead, which the sheet never covers, on nothing that takes focus or a
          // click of its own, at every width (its location cell is hidden at 390).
          const point = await page.evaluate((sheet) => {
            const bar = document.querySelector('.ss-masthead')!.getBoundingClientRect();
            for (let y = bar.top + 2; y < bar.bottom - 1; y += 4)
              for (let x = bar.left + 2; x < bar.right - 1; x += 4) {
                const hit = document.elementFromPoint(x, y);
                if (
                  hit &&
                  !hit.closest(`${sheet}, a, button, input, select, textarea, summary, [tabindex]`)
                )
                  return { x, y };
              }
            return null;
          }, SHEET);
          expect(point, 'a plain point on the masthead').not.toBeNull();
          await page.mouse.click(point!.x, point!.y);
          await expect.poll(() => isOpen(page)).toBe(false);
          // Past any later task the close might have queued: no return to the button comes.
          await page.waitForTimeout(300);
          await expect(button).not.toBeFocused();
          const at = await page.evaluate(() => document.activeElement?.localName ?? 'none');
          expect(at, 'focus is where the click put it, the page itself').toBe('body');
        },
      );
    });
}
