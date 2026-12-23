import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import path from 'node:path';
import { fixtureSiteSelecting } from '../../packages/variant-contract/src/contract-fixtures';
import { contractFixture } from '../../packages/variant-contract/src/node/fixtures';
import { expect, test } from '../harness/fixtures';
import {
  arrivedAt,
  crowdRail,
  expectAnnounced,
  expectAt,
  expectLayout,
  frames,
  keys,
  load,
  railClashes,
  read,
  renderedLayout,
  resizeTo,
  resizeWith,
  sceneOffset,
  tabIntoLaterScenes,
  widenRailYears,
  watchKeys,
} from './horizontal-cinema-model';

// Horizontal Cinema's scene controller (redesign), on the complete contract
// fixture: Previous and Next, the arrow keys, Home and End, the page's own
// scroll through the pinned strip, a chapter link, and a direct link all
// land on the same scene index, which the URL names by replaceState alone,
// the live status says once, and the minimap marks. The page's scroll goes
// on to the credits past the strip's end; with reduced motion every move
// is a cut; with no script the scenes read in a native scroller; on a phone
// they read top to bottom with a chapter sheet.

const FIXTURE = contractFixture('complete');
const DIR = path.dirname(FIXTURE.files.portfolio);
const READ_ONLY = { type: 'profile', description: 'read-only' };
const annotation = [{ type: 'route', description: '/' }, READ_ONLY];
const tag = '@interaction';

test.use({
  appOptions: {
    portfolio: FIXTURE.files.portfolio,
    siteText: fixtureSiteSelecting(readFileSync(FIXTURE.files.site, 'utf8'), 'horizontal-cinema'),
    sourceFiles: Object.fromEntries(
      FIXTURE.unitFiles.map((file) => [file, readFileSync(path.join(DIR, file), 'utf8')]),
    ),
  },
  viewport: { width: 1440, height: 900 },
});

test(
  'Previous, Next, the arrows, Home, and End step scene by scene, replace the URL, and stop at either end',
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    const start = await read(page);
    expect(start).toMatchObject({ layout: 'horizontal', pinned: true, current: 0, hash: '' });
    const total = start.scenes.length;
    const next = page.getByRole('button', { name: 'Next scene' });
    const previous = page.getByRole('button', { name: 'Previous scene' });
    await expect(previous).toBeDisabled();

    // Next, three times: each scene current and on screen, named in the URL, announced, no history entry.
    for (const index of [1, 2, 3]) {
      await next.click();
      await expectAt(page, index);
      await expectAnnounced(page, index, total);
      expect(await read(page)).toMatchObject({
        hash: `#${start.scenes[index]}`,
        history: start.history,
      });
    }
    await previous.click();
    await expectAt(page, 2);

    // The keys, with focus in the strip: each step cancels its key, and End and Home jump.
    await watchKeys(page);
    await page.locator('.hc-stage').focus();
    await page.keyboard.press('ArrowRight');
    await expectAt(page, 3);
    await page.keyboard.press('ArrowLeft');
    await expectAt(page, 2);
    await page.keyboard.press('End');
    await expectAt(page, total - 1);
    await expect(next).toBeDisabled();
    // Past the end an arrow is no step: it isn't cancelled, and nothing moves.
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(400);
    expect((await read(page)).current).toBe(total - 1);
    await page.keyboard.press('Home');
    await expectAt(page, 0);
    expect(await keys(page)).toEqual([true, true, true, false, true]);
    expect((await read(page)).history).toBe(start.history);
  },
);

test(
  "the page's own scroll travels the strip in step, snaps onto a scene, and goes on to the credits",
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    await page.mouse.move(720, 450);
    for (let notch = 0; notch < 4; notch++) {
      await page.mouse.wheel(0, 400);
      await page.waitForTimeout(80);
    }
    // The strip moved with the page, and once the scroll rests it sits on a scene's start. Read once
    // it rests: the pin's glide onto that scene runs whole, so a scene read on its way can be the one
    // it set out past, not the one it rests on.
    await expect.poll(async () => (await read(page)).current).toBeGreaterThan(0);
    await rested(page);
    const travelled = await read(page);
    expect(travelled.along).toBeGreaterThan(0);
    await expectAt(page, travelled.current);
    // Nothing traps the wheel: scrolling on reaches the credits after the strip.
    for (let notch = 0; notch < 120; notch++) await page.mouse.wheel(0, 600);
    await expect
      .poll(() =>
        page.evaluate(() => document.querySelector('.hc-credits')!.getBoundingClientRect().top),
      )
      .toBeLessThan(900);
  },
);

// The strip travels with the page, and the pin snaps it to a scene in script once the page rests. A
// snap of the stage's own as well held the strip still under the page and then jumped it a scene, and
// the controller then cut the page to the strip, ending the pin's glide in one frame (styles.css, where
// the strip's rule outweighed the pin's). At rest the stage keeps its snap, which lands a jump.
test(
  "between scenes the pinned strip sits where the page's scroll has it, in step through the pin's glide, with no snap of the stage's own until it rests",
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    // An instant scroll by script to 200 px into the pin, short of scene 1, then every frame until the
    // pin's snap has glided on to scene 1: the strip as far along as the page each time, no snap of the
    // stage's own, and no cut of the page's (an instant scroll of the controller's) ending the glide.
    const { steps, cuts } = await page.evaluate(
      () =>
        new Promise<{
          steps: { progress: number; along: number; snap: string }[];
          cuts: number[];
        }>((done) => {
          const stage = document.querySelector<HTMLElement>('.hc-stage')!;
          const shell = document.querySelector<HTMLElement>('.hc-shell')!;
          const frame = document.querySelector<HTMLElement>('.hc-frame')!;
          const start =
            shell.getBoundingClientRect().top +
            scrollY -
            (Number.parseFloat(getComputedStyle(frame).top) || 0);
          const scene = document.querySelectorAll<HTMLElement>('.hc-track .hc-scene')[1]!;
          const inset = Number.parseFloat(getComputedStyle(stage).scrollPaddingInlineStart) || 0;
          const one =
            scene.getBoundingClientRect().left -
            stage.getBoundingClientRect().left +
            stage.scrollLeft -
            inset;
          const seen: { progress: number; along: number; snap: string }[] = [];
          const cuts: number[] = [];
          const until = performance.now() + 3000;
          window.scrollTo({ top: start + 200, behavior: 'instant' });
          const scrollTo = window.scrollTo;
          window.scrollTo = ((options: ScrollToOptions) => {
            if (options.behavior === 'instant') cuts.push(scrollY - start);
            Reflect.apply(scrollTo, window, [options]);
          }) as typeof window.scrollTo;
          const look = () => {
            seen.push({
              progress: scrollY - start,
              along: Math.abs(stage.scrollLeft),
              snap: getComputedStyle(stage).scrollSnapType,
            });
            if (scrollY - start >= one - 1 || performance.now() > until) {
              window.scrollTo = scrollTo;
              done({ steps: seen, cuts });
            } else requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        }),
    );
    const apart = steps.filter(({ progress, along }) => Math.abs(progress - along) > 1);
    expect.soft(apart, `frames with the strip out of step: ${JSON.stringify(steps)}`).toEqual([]);
    const snapped = steps.filter(
      ({ progress, snap }) => progress < steps.at(-1)!.progress - 1 && snap !== 'none',
    );
    expect
      .soft(snapped, `frames on the way with a snap of the stage's own: ${JSON.stringify(steps)}`)
      .toEqual([]);
    expect(cuts, `the page cut, from where it was in the pin: ${JSON.stringify(steps)}`).toEqual(
      [],
    );
    await expectRestsOn(page, 1);
    // At rest on the scene the stage's snap holds again, to land a jump the browser makes.
    await expect
      .poll(() =>
        page.locator('.hc-stage').evaluate((stage) => getComputedStyle(stage).scrollSnapType),
      )
      .toBe('x mandatory');
  },
);

test(
  'a slow wheel, a notch at a time with the page at rest between, travels on scene by scene and never back',
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    await page.mouse.move(720, 450);
    // Each notch, well short of half a scene, rests before the next, as a slow runner or a slow
    // hand turns it: the snap finishes it onto the next scene the way it went, not the one it left.
    // The next notch goes the moment the snap arrives, read in the page frame by frame, before the
    // controller's own settle there (150 ms) could take the arrival as a rest: only where the snap
    // itself sets out from the scene it reaches does that notch travel on rather than come back.
    for (const index of [1, 2]) {
      await page.mouse.wheel(0, 200);
      expect(await arrivedAt(page, index), `the snap reaches scene ${index}`).toBe(true);
    }
    await page.mouse.wheel(0, -200);
    await expectAt(page, 1);
    expect((await read(page)).along).toBeGreaterThan(0);
  },
);

test(
  'three quick presses of Next, within 300 ms, end three scenes on',
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    const next = page.getByRole('button', { name: 'Next scene' });
    await expect(next).toBeEnabled();
    // Three presses in one go, with no wait between them for the move under way: each retargets
    // it from the scene it was headed for.
    const elapsed = await next.evaluate((button: HTMLButtonElement) => {
      const started = performance.now();
      for (let press = 0; press < 3; press++) button.click();
      return performance.now() - started;
    });
    expect(elapsed).toBeLessThan(300);
    await expectAt(page, 3);
    await page.waitForTimeout(600);
    expect((await read(page)).current).toBe(3);
  },
);

test(
  "a scroll of the visitor's during a step takes over: the scene marked current is the one the page comes to rest on",
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    await page.getByRole('button', { name: 'Next scene' }).click();
    // The step is under way, the page moving toward scene 2, when the visitor scrolls on past it. A
    // page scroll, as the scroll bar or a key makes, ends the step's smooth scroll; Chromium carries
    // a programmatic smooth scroll on to its target through a wheel turn, so a wheel can't stand in.
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await page.evaluate(() => window.scrollBy({ top: 2400, behavior: 'instant' }));
    // Soon after it rests, not once a stalled step's safety net gives up, the scene the page
    // rests on is the one marked current.
    await expect
      .poll(
        async () => {
          const state = await read(page);
          return state.onScreen > 1 && state.current === state.onScreen;
        },
        { timeout: 2000 },
      )
      .toBe(true);
  },
);

test(
  'a chapter link and a direct link land on the scene they name, a reload keeps it, and Back returns',
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    const { scenes } = await read(page);
    // A chapter in the minimap opens its first scene, the chapter card.
    await page.locator('.hc-minimap__chapter a').nth(3).click();
    const craft = scenes.indexOf('chapter-craft');
    expect(craft).toBeGreaterThan(0);
    await expectAt(page, craft);
    expect((await read(page)).hash).toBe('#chapter-craft');
    // A direct link to a scene loads on it, and a reload keeps it; the status names it from the start.
    await load(page, `/#${scenes[4]}`);
    await expectAt(page, 4);
    await expectAnnounced(page, 4, scenes.length);
    await page.reload({ waitUntil: 'load' });
    await expectAt(page, 4);
    await expectAnnounced(page, 4, scenes.length);
    // Back returns to the chapter the link opened.
    await page.goBack();
    await expect.poll(async () => (await read(page)).hash).toBe('#chapter-craft');
  },
);

test(
  'focus moved into a later scene keeps that scene on screen once the strip rests',
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    const { scenes } = await read(page);
    // A link in the far half of a scene well into the strip, focused as a Tab reaches it: the browser
    // brings it into view at the stage's end, and the snap that follows finishes on its scene rather
    // than carrying the strip on past it. Only scenes whose start can reach the stage's: the last few
    // share the strip's end.
    const picks = await page.evaluate((ids) => {
      const stage = document.querySelector<HTMLElement>('.hc-stage')!;
      const travel = stage.scrollWidth - stage.clientWidth;
      const found: { index: number; link: number }[] = [];
      ids.forEach((id, index) => {
        const scene = document.getElementById(id)!;
        const start = scene.getBoundingClientRect().left - stage.getBoundingClientRect().left;
        if (index < 3 || start + stage.scrollLeft > travel - 1) return;
        const links = [...scene.querySelectorAll<HTMLElement>('a[href]')];
        const box = scene.getBoundingClientRect();
        const far = links.findIndex(
          (one) => one.getBoundingClientRect().left > box.left + box.width / 2,
        );
        if (far >= 0) found.push({ index, link: far });
      });
      return found;
    }, scenes);
    expect(picks.length).toBeGreaterThanOrEqual(2);
    for (const { index, link: nth } of picks.slice(0, 3)) {
      const link = page.locator(`#${scenes[index]} a[href]`).nth(nth);
      await link.focus();
      await expectAt(page, index);
      await page.waitForTimeout(400);
      const seen = await link.evaluate((element) => {
        const at = element.getBoundingClientRect();
        const stage = document.querySelector('.hc-stage')!.getBoundingClientRect();
        return (
          at.left >= stage.left && at.right <= stage.right && document.activeElement === element
        );
      });
      expect(seen, scenes[index]).toBe(true);
    }
  },
);

test(
  'a Tab into a later scene steps the strip there at once: what it reached holds still in view, and the status names its scene once the strip rests',
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    expect(await tabIntoLaterScenes(page)).toBeGreaterThanOrEqual(2);
  },
);

test(
  'on the top line a view link focused from the keyboard rings in the band’s ink, not the page’s focus color',
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    // The name, then a Tab: the Strip link, focused as a keyboard focuses it.
    await page.locator('.hc-chrome__name').focus();
    await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => {
      const link = document.activeElement as HTMLElement;
      const ink = document.createElement('span');
      ink.style.color = 'var(--color-on-scrim)';
      link.closest('.hc-chrome')!.append(ink);
      const band = getComputedStyle(ink).color;
      ink.remove();
      const style = getComputedStyle(link);
      return {
        views: link.matches('.hc-chrome__views a:focus-visible'),
        style: style.outlineStyle,
        color: style.outlineColor,
        band,
      };
    });
    expect(ring.views).toBe(true);
    expect(ring.style).toBe('solid');
    expect(ring.color).toBe(ring.band);
  },
);

test(
  'at 1024 by 768 the focused stage rings inside its own edges, clear of the top line',
  { annotation, tag },
  async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await load(page);
    test.info().annotations.push({ type: 'layout', description: await renderedLayout(page) });
    await page.locator('.hc-stage').focus();
    const ring = await page.evaluate(() => {
      const stage = document.querySelector<HTMLElement>('.hc-stage')!;
      const style = getComputedStyle(stage);
      return {
        visible: stage.matches(':focus-visible'),
        width: style.outlineWidth,
        offset: style.outlineOffset,
        stageTop: stage.getBoundingClientRect().top,
        chromeBottom: document.querySelector('.hc-chrome')!.getBoundingClientRect().bottom,
      };
    });
    expect(ring.visible).toBe(true);
    // The ring's outer edge is the stage's own edge: an offset of minus its width.
    expect(ring.offset).toBe(`-${ring.width}`);
    expect(ring.chromeBottom).toBeLessThanOrEqual(ring.stageTop + 0.5);
  },
);

test(
  'a Shift+Tab back into an earlier scene steps the strip there at once too: what it reached holds still in view, and the status names its scene once the strip rests',
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    expect(await tabIntoLaterScenes(page, { back: true })).toBeGreaterThanOrEqual(2);
  },
);

/**
 * The page's scroll, frame by frame, from just before `act` until it has held still for 30 frames
 * after moving (at most 3 s).
 */
async function framesOf(page: Page, act: () => Promise<unknown>): Promise<number[]> {
  await page.evaluate(() => {
    const w = window as unknown as { hcFrames: Promise<number[]> };
    w.hcFrames = new Promise((done) => {
      const frames = [window.scrollY];
      const end = performance.now() + 3000;
      let still = 0;
      const tick = () => {
        const at = window.scrollY;
        still = at === frames[frames.length - 1] ? still + 1 : 0;
        frames.push(at);
        const moved = frames.some((y) => y !== frames[0]);
        if (performance.now() > end || (moved && still >= 30)) done(frames);
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  });
  await act();
  return page.evaluate(() => (window as unknown as { hcFrames: Promise<number[]> }).hcFrames);
}

/**
 * How many distinct places a move's last leg passed through on its way to rest: from the last place
 * the page held for three frames short of where it rests. A cut passes through none.
 */
function glidePlaces(frames: number[]): number {
  const rest = frames[frames.length - 1]!;
  let from = frames[0]!;
  for (let i = 0; i + 2 < frames.length; i++) {
    if (frames[i] !== rest && frames[i] === frames[i + 1] && frames[i] === frames[i + 2])
      from = frames[i]!;
  }
  const [low, high] = [Math.min(from, rest) + 1, Math.max(from, rest) - 1];
  return new Set(frames.filter((y) => y > low && y < high)).size;
}

test(
  'a wheel notch, Next and Previous still glide: only a focus moved into another scene cuts',
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    expect(await read(page)).toMatchObject({ layout: 'horizontal', pinned: true, current: 0 });
    // One notch rests short of the next scene, and the snap glides the strip on onto it.
    await page.mouse.move(720, 450);
    const wheel = await framesOf(page, () => page.mouse.wheel(0, 400));
    expect(glidePlaces(wheel), `wheel: ${wheel.join(' ')}`).toBeGreaterThanOrEqual(2);
    const after = (await read(page)).current;
    expect(after).toBeGreaterThan(0);
    await expectAt(page, after);
    const next = await framesOf(page, () =>
      page.getByRole('button', { name: 'Next scene' }).click(),
    );
    expect(glidePlaces(next), `Next: ${next.join(' ')}`).toBeGreaterThanOrEqual(2);
    await expectAt(page, after + 1);
    const previous = await framesOf(page, () =>
      page.getByRole('button', { name: 'Previous scene' }).click(),
    );
    expect(glidePlaces(previous), `Previous: ${previous.join(' ')}`).toBeGreaterThanOrEqual(2);
    await expectAt(page, after);
  },
);

test(
  'a larger text size fits the strip again at once, top to bottom where its scenes no longer fit',
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    expect(await read(page)).toMatchObject({ layout: 'horizontal', pinned: true });
    // The reader is on scene 6, a link in it focused: the change keeps them there, both ways.
    const next = page.getByRole('button', { name: 'Next scene' });
    for (let at = 1; at <= 6; at++) {
      await next.click();
      await expectAt(page, at);
    }
    const { scenes } = await read(page);
    const link = page.locator(`#${scenes[6]} a[href]`).first();
    await link.focus();
    const keeps = async () => {
      await expect.poll(async () => (await read(page)).current, { timeout: 1000 }).toBe(6);
      await expect(link).toBeFocused();
      await expect(link).toBeInViewport();
    };
    // The root's text doubled, as a reader's own setting does, with no resize of the window.
    await page.evaluate(() =>
      document.documentElement.style.setProperty('font-size', '200%', 'important'),
    );
    await expect
      .poll(
        async () => {
          const { layout, pinned, fit } = await read(page);
          return { layout, pinned, fit };
        },
        { timeout: 1000 },
      )
      .toEqual({ layout: 'vertical', pinned: false, fit: 'over' });
    // Top to bottom, scene 6 is at the top, still current, and the focused link is on screen.
    await keeps();
    const top = await page
      .locator(`#${scenes[6]}`)
      .evaluate((scene) => scene.getBoundingClientRect().top);
    expect(top).toBeGreaterThanOrEqual(-1);
    expect(top).toBeLessThanOrEqual(await page.evaluate(() => window.innerHeight * 0.3));
    // And back: at its own size the strip shows and pins again.
    await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
    await expect
      .poll(
        async () => {
          const { layout, pinned, fit } = await read(page);
          return { layout, pinned, fit };
        },
        { timeout: 1000 },
      )
      .toEqual({ layout: 'horizontal', pinned: true, fit: null });
    // Pinned again on scene 6, the link still focused and on screen.
    await expectAt(page, 6);
    await keeps();
  },
);

/**
 * In the page before its scripts, a lever for the refit's pin (row 53 r2, 1c): once armed, the first
 * page scroll event after a script's window.scrollTo (the refit's hold) is held back from every other
 * listener, and dispatched again 50 ms on ('delay') or never ('drop'), as CI's run once missed it (#201).
 */
function holdBack(): void {
  const lever = { mode: 'off', armed: false, holdNext: false, held: 0 };
  (window as unknown as { __kgnLever: typeof lever }).__kgnLever = lever;
  const scrollTo = window.scrollTo.bind(window) as (...args: unknown[]) => void;
  (window as unknown as { scrollTo: (...args: unknown[]) => void }).scrollTo = (
    ...args: unknown[]
  ) => {
    if (lever.armed) lever.holdNext = true;
    scrollTo(...args);
  };
  const again = new WeakSet<Event>();
  addEventListener(
    'scroll',
    (event) => {
      if (again.has(event) || !lever.holdNext || event.target !== document) return;
      lever.holdNext = false;
      lever.armed = false;
      lever.held++;
      event.stopImmediatePropagation();
      if (lever.mode === 'delay')
        setTimeout(() => {
          const later = new Event('scroll', { bubbles: true });
          again.add(later);
          document.dispatchEvent(later);
        }, 50);
    },
    { capture: true },
  );
}

/** In the page before its scripts: every page and strip scroll write a script makes, with its time. */
function recordWrites(): void {
  const writes: { at: number; write: string; args: string }[] = [];
  (window as unknown as { __kgnWrites: typeof writes }).__kgnWrites = writes;
  const name = (target: unknown) =>
    target === window
      ? 'window'
      : target instanceof Element
        ? `${target.tagName.toLowerCase()}.${[...target.classList].join('.')}`
        : String(target);
  const own = window as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const method of ['scrollTo', 'scrollBy', 'scroll']) {
    const original = own[method]!.bind(window);
    own[method] = (...args: unknown[]) => {
      writes.push({ at: performance.now(), write: `window.${method}`, args: JSON.stringify(args) });
      return original(...args);
    };
  }
  const proto = Element.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const method of ['scrollTo', 'scrollBy', 'scroll', 'scrollIntoView']) {
    const original = proto[method]!;
    proto[method] = function (this: Element, ...args: unknown[]) {
      writes.push({
        at: performance.now(),
        write: `${name(this)}.${method}`,
        args: JSON.stringify(args),
      });
      return original.apply(this, args);
    };
  }
  const left = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollLeft')!;
  Object.defineProperty(Element.prototype, 'scrollLeft', {
    get() {
      return left.get!.call(this);
    },
    set(value: number) {
      writes.push({
        at: performance.now(),
        write: `${name(this)}.scrollLeft=`,
        args: String(value),
      });
      left.set!.call(this, value);
    },
    configurable: true,
  });
}

// A pinned reader on scene 6, a link in it focused, the text at 200% (top to bottom) and back (pinned again,
// the scene's place along the strip moved): the refit brings the strip to the scene once, after the page is
// back where the reader was, not from wherever the browser carried the page as the pin came back; so even
// with the page's own scroll event after the hold lost, the strip shows scene 6 (row 53 r2, 1c; #201's :96).
// The link is focused so the refit holds scene 6 by focus: with no scene focused it holds the scene the page
// reads, row 93's path, which P3b pins.
for (const pinLever of ['no lever', 'drop lever'] as const) {
  test(
    `a refit that moves the reader's scene has the strip follow to it once, after the page (${pinLever})`,
    { annotation, tag },
    async ({ page }) => {
      await page.addInitScript(recordWrites);
      await page.addInitScript(holdBack);
      await load(page);
      const next = page.getByRole('button', { name: 'Next scene' });
      for (let at = 1; at <= 6; at++) {
        await next.click();
        await expectAt(page, at);
      }
      // As :96 does: a link in scene 6 focused, so the refit holds scene 6 by focus, not by the page's
      // reading of it (a reader with focus on the bar lands on scene 5 there, on a5055e196 and on 1c
      // alike, c-hc-r2-1c-lever: a separate finding, not this pin's).
      const { scenes } = await read(page);
      await page.locator(`#${scenes[6]} a[href]`).first().focus();
      const layout = async () => {
        const { layout, pinned, fit } = await read(page);
        return { layout, pinned, fit };
      };
      await page.evaluate(() =>
        document.documentElement.style.setProperty('font-size', '200%', 'important'),
      );
      await expect
        .poll(layout, { timeout: 1000 })
        .toEqual({ layout: 'vertical', pinned: false, fit: 'over' });
      await frames(page);
      await page.waitForTimeout(300);
      // The text back at its own size: the strip pins again, and scene 6's place along it moves.
      const from = await page.evaluate((pinLever) => {
        const n = (window as unknown as { __kgnWrites: unknown[] }).__kgnWrites.length;
        const l = (window as unknown as { __kgnLever: { mode: string; armed: boolean } })
          .__kgnLever;
        l.mode = pinLever === 'drop lever' ? 'drop' : 'off';
        l.armed = pinLever === 'drop lever';
        document.documentElement.style.removeProperty('font-size');
        return n;
      }, pinLever);
      await expect
        .poll(layout, { timeout: 1000 })
        .toEqual({ layout: 'horizontal', pinned: true, fit: null });
      await expectAt(page, 6);
      await page.waitForTimeout(300);
      const writes = await page.evaluate(
        (from) =>
          (
            window as unknown as { __kgnWrites: { at: number; write: string; args: string }[] }
          ).__kgnWrites.slice(from),
        from,
      );
      const strip = writes.filter((one) => one.write.startsWith('div.hc-stage.'));
      const moves = writes.filter((one) => one.write.startsWith('window.'));
      expect(moves.length, 'page writes').toBeGreaterThanOrEqual(1);
      expect(
        strip.map((one) => one.args),
        'strip writes',
      ).toHaveLength(1);
      // In call order, not by time: both come in the same task, often within the clock's 0.1 ms.
      expect(
        writes.indexOf(strip[0]!),
        'the strip write comes after the page write',
      ).toBeGreaterThan(writes.indexOf(moves[0]!));
      const now = await read(page);
      const to = Number((JSON.parse(strip[0]!.args) as { left: number }[])[0]!.left);
      expect(
        Math.abs(to - now.along),
        'the strip lands where it shows scene 6',
      ).toBeLessThanOrEqual(1);
    },
  );
}

test(
  'at 1440 by 900 the strip pins with its rail whole: nothing on the bar overlaps or runs out of it',
  { annotation },
  async ({ page }) => {
    await load(page);
    expect(await read(page)).toMatchObject({ layout: 'horizontal', pinned: true, fit: null });
    expect(await railClashes(page)).toEqual([]);
  },
);

test(
  "a rail that can't hold its labels stacks the strip top to bottom",
  { annotation },
  async ({ page }) => {
    await crowdRail(page);
    await load(page);
    await expect
      .poll(async () => {
        const { layout, pinned, fit } = await read(page);
        return { layout, pinned, fit };
      })
      .toEqual({ layout: 'vertical', pinned: false, fit: 'over' });
  },
);

/**
 * Stacked by a crowded rail at 1440 by 900, which holds on macOS and on CI Linux alike, so the chapter
 * control shows on the top edge: opens the chapter sheet from it by Enter, and returns the sheet's links.
 * Opened, the sheet has focus on the chapter the reader is in.
 */
async function openSheet(page: Page) {
  await crowdRail(page);
  await load(page);
  await expectLayout(page, 'stacked');
  const sheet = page.locator('.hc-jump__sheet');
  await page.locator('.hc-jump__button').focus();
  await page.keyboard.press('Enter');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('a[aria-current]')).toBeFocused();
  return { sheet, links: sheet.locator('a[href]') };
}

test(
  'stacked, Tab in the open chapter sheet goes on link by link, and from its last link round to its first',
  { annotation, tag },
  async ({ page }) => {
    const { links } = await openSheet(page);
    // Inside the sheet a Tab is the browser's own: from the first link to the second.
    await links.first().focus();
    await page.keyboard.press('Tab');
    await expect(links.nth(1)).toBeFocused();
    // At the end it goes round, so a Tab never leaves the open sheet for the page under it.
    await links.last().focus();
    await page.keyboard.press('Tab');
    await expect(links.first()).toBeFocused();
  },
);

test(
  'stacked, Shift+Tab in the open chapter sheet goes from its first link round to its last',
  { annotation, tag },
  async ({ page }) => {
    const { links } = await openSheet(page);
    await links.first().focus();
    await page.keyboard.press('Shift+Tab');
    await expect(links.last()).toBeFocused();
  },
);

test(
  'stacked, Escape closes the open chapter sheet and gives focus back to the chapter control',
  { annotation, tag },
  async ({ page }) => {
    const { sheet } = await openSheet(page);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(page.locator('.hc-jump__button')).toBeFocused();
  },
);

for (const [width, height] of [
  [1024, 768],
  [1280, 800],
] as const) {
  test(
    `at ${width} by ${height} nothing on the rail under the stage overlaps or runs out of its bar`,
    { annotation },
    async ({ page }) => {
      await page.setViewportSize({ width, height });
      await load(page);
      // Which layout the complete fixture renders here can differ by platform: at 1024 by 768 it
      // pins on macOS, and its layout on CI Linux is CI's to show. So the test reads the layout the
      // page rendered and checks that one's contract: pinned, the rail shows and holds its labels;
      // stacked, no bar is drawn.
      await renderedLayout(page);
      expect(await railClashes(page)).toEqual([]);
    },
  );
}

test(
  "at 1440 by 900, a rail whose years don't fit shortens them and keeps the strip pinned, its labels clear",
  { annotation },
  async ({ page }) => {
    await widenRailYears(page);
    await load(page);
    await expect
      .poll(async () => {
        const { layout, pinned, fit } = await read(page);
        const rail = await page.locator('.hc-shell').getAttribute('data-rail');
        return { layout, pinned, fit, rail };
      })
      .toEqual({ layout: 'horizontal', pinned: true, fit: null, rail: 'short' });
    expect(await railClashes(page)).toEqual([]);
  },
);

for (const [width, height] of [
  [1024, 768],
  [1152, 864],
  [1280, 800],
  [1366, 768],
] as const) {
  test(
    `at ${width} by ${height} a resize that changes nothing leaves the fit and the rail as they were`,
    { annotation },
    async ({ page }) => {
      await page.setViewportSize({ width, height });
      await load(page);
      const marks = () =>
        page.evaluate(() => {
          const shell = document.querySelector('.hc-shell')!;
          return { fit: shell.getAttribute('data-fit'), rail: shell.getAttribute('data-rail') };
        });
      const before = await marks();
      await page.evaluate(() => window.dispatchEvent(new Event('resize')));
      await page.waitForTimeout(600);
      expect(await marks()).toEqual(before);
    },
  );
}

test(
  "at 1024 by 768 the rail is fitted on the bar the visitor gets, before the page's load comes",
  { annotation },
  async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    // A picture that answers only after 3 s holds the page's load, so nothing measured at load can
    // stand in for the fit the controller makes as it starts.
    await page.route('**/__held-load.png', async (route) => {
      await new Promise((done) => setTimeout(done, 3000));
      await route.fulfill({ status: 404, body: '' });
    });
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const held = new Image();
        held.src = '/__held-load.png';
        document.body.append(held);
      });
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.hc-scrub[data-live]')).toHaveCount(1);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done(null))));
    expect(await page.evaluate(() => document.readyState)).not.toBe('complete');
    // The live bar, its transport and status in, holds its rail, or the strip has stacked: the
    // layout as it is now, before load, which differs by platform here (see the rail loop above).
    await renderedLayout(page, { wait: false });
    expect(await railClashes(page)).toEqual([]);
  },
);

test(
  "a pointer's click on a link in a later scene already in view lands on that link: the strip holds still under it",
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    const { scenes } = await read(page);
    // Step on until the current scene is four columns wide and the next one shows a link wholly in
    // the stage: the scene a press lands in is then a later one, in view, as a reader sees it.
    await page.locator('.hc-stage').focus();
    let found: { at: number; id: string; nth: number } | null = null;
    for (let at = 1; at < scenes.length - 1 && !found; at++) {
      await page.keyboard.press('ArrowRight');
      await expectAt(page, at);
      await page.waitForTimeout(300);
      found = await page.evaluate(
        ([here, next, index]) => {
          if (document.getElementById(here!)?.dataset.w !== '4') return null;
          const stage = document.querySelector('.hc-stage')!.getBoundingClientRect();
          const links = [...document.querySelectorAll<HTMLElement>(`#${next} a[href]`)];
          const nth = links.findIndex((link) => {
            const box = link.getBoundingClientRect();
            return (
              box.width > 0 &&
              box.left >= stage.left &&
              box.right <= stage.right &&
              box.top >= stage.top &&
              box.bottom <= stage.bottom
            );
          });
          return nth < 0 ? null : { at: index as number, id: next!, nth };
        },
        [scenes[at], scenes[at + 1], at] as const,
      );
    }
    expect(found, "a four-column scene with a later scene's link in view").not.toBeNull();
    const { at, id, nth } = found!;
    const link = page.locator(`#${id} a[href]`).nth(nth);
    await link.evaluate((element) => {
      element.addEventListener(
        'click',
        (event) => {
          event.preventDefault();
          (window as unknown as { clicked?: boolean }).clicked = true;
        },
        { once: true },
      );
    });
    // A real press: down, held 120 ms, up, as a hand clicks. Chromium focuses the link as it goes down.
    await link.click({ delay: 120 });
    expect(await page.evaluate(() => (window as unknown as { clicked?: boolean }).clicked)).toBe(
      true,
    );
    await page.waitForTimeout(500);
    expect((await read(page)).current).toBe(at);
  },
);

// The pin's snap, taken over. Seen from the page, its glide from 200 px eases in over its first 100
// ms or so, a sixth of the way, and reaches scene 1 some 450 ms after it sets out (a probe at 1440
// by 900). Until the stage's own snap was turned off for the travel (1.1.0's follow-up), it jumped
// the strip a scene at about half way and the page was cut to it, so the glide seemed to reach its
// scene in one frame (row 53 r2's probe). A visitor's hand takes it over inside the glide. What
// finishes the travel is the way their own input went, never the page's place: the browser's own
// scroll can step back a little as it takes a glide over. An instant scroll by script isn't folded
// into the glide: it stops it where it puts the page, and with no input the way that last step went
// says how it finishes. A wheel notch against the glide in those first frames is one Chromium doesn't
// apply: the page never steps back, and the glide goes on to its scene (r2/probe-de, on base and on
// the rework alike). Nor, mostly, later in the glide: in 1.1.0's follow-up probes 24 notches back
// whose events came from 316 to 922 px, the glide reaching 923, all let it arrive. But Chromium can
// hold a notch's scroll until the glide has got there (seen with events at 813 and 834 px), and it
// is then a fresh step from the scene, which travels on from it (inGlide's `late`).

/** Waits until the snap has set out from `from` the way `way` goes, `by` px: inside its first frames. */
async function glideSetOut(page: Page, from: number, way: 1 | -1, by = 8): Promise<void> {
  await page.waitForFunction(
    ([from, way, by]) => (way > 0 ? window.scrollY >= from + by : window.scrollY <= from - by),
    [from, way, by] as const,
    { polling: 'raf' },
  );
}

/** Waits until the page and the strip have held still for `ms`: past the pin's settle and its glide. */
async function rested(page: Page, ms = 400): Promise<void> {
  await page.evaluate(
    (ms) =>
      new Promise<void>((done) => {
        const stage = document.querySelector<HTMLElement>('.hc-stage')!;
        let last = '';
        let since = performance.now();
        const look = () => {
          const now = `${window.scrollY},${stage.scrollLeft}`;
          if (now !== last) {
            last = now;
            since = performance.now();
          } else if (performance.now() - since >= ms) {
            done();
            return;
          }
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }),
    ms,
  );
}

/** Scene `index` is current and on screen, and still is a second later: nothing carries it on or back. */
async function expectRestsOn(page: Page, index: number): Promise<void> {
  await expectAt(page, index);
  for (let wait = 0; wait < 1000; wait += 100) {
    await page.waitForTimeout(100);
    expect((await read(page)).current).toBe(index);
  }
}

/** From rest at the strip's start, a 200 px notch, applied; the snap's glide is yet to set out. */
async function notchFromStart(page: Page): Promise<void> {
  await load(page);
  await page.locator('.hc-stage').focus();
  await page.mouse.move(720, 450);
  await page.mouse.wheel(0, 200);
  await page.waitForFunction(() => window.scrollY >= 200, undefined, { polling: 'raf' });
}

/** From rest at the strip's start, a 200 px notch; the snap then glides on toward scene 1. */
async function snapFromStart(page: Page): Promise<void> {
  await notchFromStart(page);
  await glideSetOut(page, 200, 1);
}

/**
 * An input as its event came: the page's scroll then (`at`), in the three frames before it and in
 * the two after, beside where the snap comes to rest on scene 1 (`top`), and the set-ups it took.
 */
type NotchRead = {
  tries: number;
  top: number;
  at: number;
  before: number[];
  after: number[];
  late?: boolean;
};

/** What's sent inside the snap's glide: a wheel notch of `wheel` px, or a key pressed. */
type GlideInput = { readonly wheel: number } | { readonly key: string };

/**
 * How many set-ups an input gets to land inside the glide: after the round trip, many come once
 * the glide has arrived.
 */
const NOTCH_TRIES = 8;

/**
 * From rest at the strip's start, the snap's glide set out, then `input`, read as its event comes.
 * The input counts as one inside the glide only if `inside` holds of that read, beside where the
 * snap rests on scene 1, read first from a plain snap. One that comes as the glide arrives, or
 * after, is a fresh step on from that scene, not the take-over the test means, so the strip goes
 * back to its start and the input is sent again, up to NOTCH_TRIES set-ups. So is a notch whose
 * event came inside the glide but whose scroll Chromium held until the glide had arrived: `late`,
 * read once the page rests, when the page left scene 1 before the controller next moved it. A turn
 * of the controller's own, from scene 1 with nothing having moved the page off it, isn't late, and
 * fails the test. One that never lands inside the glide fails as that, with the last read.
 */
async function inGlide(
  page: Page,
  input: GlideInput,
  inside: (read: NotchRead) => boolean,
): Promise<NotchRead> {
  await snapFromStart(page);
  await expectAt(page, 1);
  await page.waitForTimeout(400);
  const top = (await read(page)).scrollY;
  const event = 'wheel' in input ? 'wheel' : 'keydown';
  let last: NotchRead | undefined;
  for (let tries = 1; tries <= NOTCH_TRIES; tries++) {
    await notchFromStart(page);
    // The watch starts before the glide sets out and resolves in the frame it first moves, so the
    // input comes as early in the glide as the round trip allows.
    await page.evaluate(
      ([event, top]) =>
        new Promise<void>((done) => {
          const notch = {
            at: null as number | null,
            before: [] as number[],
            after: [] as number[],
          };
          (window as unknown as { __notch?: typeof notch }).__notch = notch;
          // After the input: whether the page, once on scene 1, left it before the controller next
          // moved the page, which it does by window.scrollTo and scrollBy.
          const late = { arrived: false, moved: false, late: false };
          (window as unknown as { __late?: typeof late }).__late = late;
          const own = { scrollTo: window.scrollTo, scrollBy: window.scrollBy };
          const watch = (name: 'scrollTo' | 'scrollBy') =>
            ((...args: unknown[]) => {
              if (late.arrived && !late.moved) {
                late.moved = true;
                if (Math.abs(window.scrollY - top) > 1) late.late = true;
              }
              Reflect.apply(own[name], window, args);
            }) as typeof window.scrollTo;
          window.scrollTo = watch('scrollTo');
          window.scrollBy = watch('scrollBy');
          const until = performance.now() + 4000;
          const arrival = () => {
            if (notch.at !== null && !late.moved) {
              const on = Math.abs(window.scrollY - top) <= 1;
              if (on) late.arrived = true;
              else if (late.arrived) late.late = true;
            }
            if (performance.now() < until && !late.late) requestAnimationFrame(arrival);
            else Object.assign(window, own);
          };
          requestAnimationFrame(arrival);
          const seen: number[] = [];
          addEventListener(
            event,
            () => {
              notch.at = window.scrollY;
              notch.before = [...seen];
            },
            { capture: true, once: true, passive: true },
          );
          let out = false;
          const frame = () => {
            if (notch.at === null) {
              seen.push(window.scrollY);
              if (seen.length > 3) seen.shift();
            } else notch.after.push(window.scrollY);
            if (!out && window.scrollY > 200) {
              out = true;
              done();
            }
            if (notch.after.length < 2) requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        }),
      [event, top] as const,
    );
    if ('wheel' in input) await page.mouse.wheel(0, input.wheel);
    else await page.keyboard.press(input.key);
    const notch = (await (
      await page.waitForFunction(
        () => {
          const watched = (window as unknown as { __notch?: { after: number[] } }).__notch;
          return watched && watched.after.length >= 2 ? watched : null;
        },
        undefined,
        { polling: 'raf' },
      )
    ).jsonValue()) as Omit<NotchRead, 'tries' | 'top'>;
    last = { tries, top, ...notch };
    if (notch.before.length > 0 && inside(last)) {
      if ('wheel' in input) {
        await rested(page);
        last.late = await page.evaluate(
          () => (window as unknown as { __late: { late: boolean } }).__late.late,
        );
      }
      if (!last.late) {
        test.info().annotations.push({ type: event, description: JSON.stringify(last) });
        return last;
      }
    }
  }
  const what = 'wheel' in input ? `a ${input.wheel} px notch` : input.key;
  throw new Error(
    `${what} never landed inside the snap's glide in ${NOTCH_TRIES} set-ups (the last read ${JSON.stringify(last)})`,
  );
}

/**
 * A notch is inside the glide while the page is still short of scene 1, was short of it in the
 * frames before, and has moved on since the last of them, the way the glide goes. A wheel event
 * comes at the start of a frame, and the compositor can apply its scroll before it: the glide can
 * reach its scene between that frame and the event, or have reached it already and a notch back
 * taken it off again, so a page short of the scene at the event isn't enough. Inside the glide
 * Chromium never steps the page back for a notch against it (see above), so one that has is late.
 * Nor is one whose scroll comes once the glide has arrived (inGlide reads that as `late`).
 */
function notchInGlide(page: Page, by: number): Promise<NotchRead> {
  return inGlide(
    page,
    { wheel: by },
    ({ at, before, top }) => at > before[before.length - 1]! && Math.max(at, ...before) < top - 1,
  );
}

// A script's instant scroll back inside the glide, as the scroll bar drags it (row 123). Under CPU
// throttling the browser's own smooth glide can land its next frame over a scroll a separate evaluate
// makes, so the page never sits where the script put it and the test reads a premise that never held
// (probe: 10 to 30 of 50 red at 4x and 6x, every red's next frame ahead of the move). Here the move is
// made in the frame that sees the glide set out (glideSetOut's 208), and the next frame confirms the
// page is no further on than where it was put. If the glide took it over, the move is sent again from
// where the page is, at most 3 times, the count recorded; one that never holds fails as that.
async function moveBackInGlide(page: Page, by: number): Promise<void> {
  const sent = await page.evaluate(
    (by) =>
      new Promise<{ held: boolean; resends: number; reads: number[] }>((resolve) => {
        const reads: number[] = [];
        let target: number | null = null;
        let resends = 0;
        const until = performance.now() + 5000;
        const move = () => {
          target = window.scrollY - by;
          window.scrollTo({ top: target, behavior: 'instant' });
        };
        const frame = () => {
          if (target === null) {
            if (window.scrollY >= 208) move();
          } else {
            reads.push(window.scrollY);
            if (window.scrollY <= target + 1) return resolve({ held: true, resends, reads });
            if (resends === 3) return resolve({ held: false, resends, reads });
            resends += 1;
            move();
          }
          if (performance.now() > until) return resolve({ held: false, resends, reads });
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
    by,
  );
  test.info().annotations.push({
    type: 'premise-resends',
    description: `${sent.resends} (next-frame reads ${JSON.stringify(sent.reads)})`,
  });
  expect(
    sent.held,
    `premise never held: a ${by} px move back inside the glide, ${sent.resends} resends, next-frame reads ${JSON.stringify(sent.reads)}`,
  ).toBe(true);
}

/** How far an arrow key scrolls the page, in px: Chromium's step. */
const KEY_STEP = 40;

/**
 * ArrowDown's own scroll takes the glide over and goes a step on from where it found the page, at
 * most a frame of the glide after its event: inside the glide once it has set out and while that
 * step still ends short of scene 1. Past it, the page has got to the scene, and the rest of the
 * step is a fresh one on from there, which travels on to the next scene as a notch there does. A
 * key's event comes between frames, often with the page where the frame before had it, so the
 * frame of the glide is read from the frames before.
 */
function keyInGlide(page: Page): Promise<NotchRead> {
  return inGlide(page, { key: 'ArrowDown' }, ({ at, before, top }) => {
    const late = before[before.length - 1] ?? at;
    const early = before[before.length - 2] ?? late;
    const frame = Math.max(at - late, late - early);
    return Math.max(at, late) > 200 && at + frame + KEY_STEP < top - 1;
  });
}

test(
  "the pin's snap, taken over by a key's scroll inside its glide, finishes on the scene ahead",
  { annotation, tag },
  async ({ page }) => {
    const key = await keyInGlide(page);
    await expectRestsOn(page, 1).catch((error: Error) => {
      throw new Error(`${error.message}\n\nthe key as its event came: ${JSON.stringify(key)}`);
    });
  },
);

// A guard, not a pin: the snap before the rework passes it too, 10 of 10, so it keeps the rework from
// turning back a notch the way the glide goes; it doesn't prove the rework. The notch counts only when
// it comes inside the glide, and a failure carries its read: a page still short of the scene at the
// notch's event, and still carried on past it, is the controller's; one already there is a fresh step.
test(
  "the pin's snap, taken over by a wheel notch the way it glides, still finishes on the scene ahead",
  { annotation, tag },
  async ({ page }) => {
    const notch = await notchInGlide(page, 40);
    await expectRestsOn(page, 1).catch((error: Error) => {
      throw new Error(`${error.message}\n\nthe notch as its event came: ${JSON.stringify(notch)}`);
    });
  },
);

// A guard, not a pin: the snap before the rework finishes there too, so it keeps the rework from
// reading the unapplied notch as a turn. A notch back once the snap has arrived turns the strip back
// (the slow wheel's last notch, and the notch that comes as the snap arrives back on a scene), so the
// notch counts only when its event comes inside the glide and its scroll doesn't wait for the glide
// to arrive, as notchInGlide reads it. #334's flake was the stage's own snap cutting the glide short
// at about half way (styles.css, until 1.1.0's follow-up); with that gone, on a slow machine a notch
// sent as the glide sets out can still come once it has arrived, or have its scroll held until then,
// and that one turns back by design.
test(
  "the pin's snap, a wheel notch against it during its eased frames, finishes on scene 1 and stays",
  { annotation, tag },
  async ({ page }) => {
    const notch = await notchInGlide(page, -40);
    await expectRestsOn(page, 1).catch((error: Error) => {
      throw new Error(`${error.message}\n\nthe notch as its event came: ${JSON.stringify(notch)}`);
    });
  },
);

test(
  "the pin's snap, moved by a script's scroll inside its glide and by no input, finishes where it glided",
  { annotation, tag },
  async ({ page }) => {
    // As the scroll bar, find in page or a link move the page: no input of the visitor's says which
    // way, so the page's own last step does, here on the way it glided, and its scene stands.
    await snapFromStart(page);
    await page.evaluate(() => window.scrollTo({ top: window.scrollY + 60, behavior: 'instant' }));
    await expectRestsOn(page, 1);
  },
);

// A guard, not a pin: base turns back here too. It keeps a snap with no input from reading every
// stop short as one the way it glided: a move against the glide turns it back.
test(
  "the pin's snap, moved back by a script's scroll inside its glide and by no input, as the scroll bar drags it, finishes on the scene it left",
  { annotation, tag },
  async ({ page }) => {
    await notchFromStart(page);
    await moveBackInGlide(page, 60);
    await expectRestsOn(page, 0);
  },
);

test(
  "the pin's snap, a notch that comes as it arrives back on a scene travels on from that scene",
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    await page.locator('.hc-stage').focus();
    for (const at of [1, 2, 3]) {
      await page.keyboard.press('ArrowRight');
      await expectAt(page, at);
    }
    await page.waitForTimeout(400);
    const three = (await read(page)).scrollY;
    // Back a notch from scene 3: the snap glides back to scene 2. A notch on, sent the frame the glide
    // reaches scene 2, comes as it arrives (or just after), and travels on to 3 from there, not back
    // to 2 from scene 3 where the glide set out. The glide runs whole, some 450 ms; until 1.0.2's
    // follow-up the stage's own snap cut it short, so 100 px into it was already its arrival.
    await page.mouse.move(720, 450);
    await page.mouse.wheel(0, -300);
    await page.waitForFunction((y) => window.scrollY <= y + 1, three - 300, { polling: 'raf' });
    await glideSetOut(page, three - 300, -1);
    expect(await arrivedAt(page, 2), 'the glide back reaches scene 2').toBe(true);
    await page.mouse.wheel(0, 40);
    await expectRestsOn(page, 3);
  },
);

test(
  'a 3 px wheel nudge from rest on a scene returns to that scene, never on to the next',
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    await page.locator('.hc-stage').focus();
    for (const at of [1, 2]) {
      await page.keyboard.press('ArrowRight');
      await expectAt(page, at);
    }
    await page.waitForTimeout(400);
    const two = (await read(page)).scrollY;
    await page.mouse.move(720, 450);
    await page.mouse.wheel(0, 3);
    await expectRestsOn(page, 2);
    expect(Math.abs((await read(page)).scrollY - two)).toBeLessThanOrEqual(1);
  },
);

test(
  "coming back up from the credits, a stop just inside the strip's end keeps the end in view",
  { annotation, tag },
  async ({ page }) => {
    await load(page);
    await page.locator('.hc-stage').focus();
    await page.keyboard.press('End');
    await expect.poll(async () => (await read(page)).atEnd).toBe(true);
    await page.waitForTimeout(400);
    const end = (await read(page)).scrollY;
    // Into the credits, at rest there, then back up to 100 px inside the strip's end.
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), end + 300);
    await page.waitForTimeout(300);
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), end - 100);
    // The strip moves with the page, so it's 100 px short of its end view until the pin's snap has
    // glided the two back: the page back where the end view rests, and the strip at its end.
    await expect
      .poll(async () => {
        const { atEnd, scrollY } = await read(page);
        return atEnd && Math.abs(scrollY - end) <= 1;
      })
      .toBe(true);
    for (let wait = 0; wait < 1000; wait += 100) {
      await page.waitForTimeout(100);
      expect((await read(page)).atEnd).toBe(true);
    }
  },
);

test(
  "with a block above the strip, a first wheel notch from the page's top still travels on to scene 1",
  { annotation, tag },
  async ({ page }) => {
    // The strip then starts 24 px down the page: a notch from the top sets out from above it.
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const block = document.createElement('div');
        block.style.blockSize = '24px';
        document.body.prepend(block);
      });
    });
    await load(page);
    await page.mouse.move(720, 450);
    await page.mouse.wheel(0, 400);
    await expectAt(page, 1);
  },
);

/**
 * The pinned strip's reader on scene 6, by Next (focus on the bar, not in a scene), and a check that a
 * refit keeps them there: scene 6 current and its start within 1 px of where it was (row 53 r2, 1b).
 */
async function onSixKept(page: Page) {
  await load(page);
  expect(await read(page)).toMatchObject({ layout: 'horizontal', pinned: true });
  const next = page.getByRole('button', { name: 'Next scene' });
  for (let at = 1; at <= 6; at++) {
    await next.click();
    await expectAt(page, at);
  }
  const before = await sceneOffset(page, 6);
  return async (step: string) => {
    await expect
      .poll(
        async () => {
          const { layout, pinned, current } = await read(page);
          return { layout, pinned, current };
        },
        { message: step, timeout: 1000 },
      )
      .toEqual({ layout: 'horizontal', pinned: true, current: 6 });
    expect(
      Math.abs((await sceneOffset(page, 6)) - before),
      `${step}: the scene's place`,
    ).toBeLessThanOrEqual(1);
  };
}

test(
  'a reader on a scene of the pinned strip keeps it, in the same place, through a resize and back',
  { annotation, tag },
  async ({ page }) => {
    const keeps = await onSixKept(page);
    await resizeTo(page, { width: 1440, height: 800 });
    await keeps('at 1440 by 800');
    await resizeTo(page, { width: 1440, height: 900 });
    await keeps('back at 1440 by 900');
  },
);

test(
  'a reader on a scene of the pinned strip keeps it, in the same place, through a text size and back',
  { annotation, tag },
  async ({ page }) => {
    const keeps = await onSixKept(page);
    // The root's text a step larger and back, as a reader's own setting does: the sentinel refits at once.
    await page.evaluate(() =>
      document.documentElement.style.setProperty('font-size', '112.5%', 'important'),
    );
    await frames(page);
    await frames(page);
    await keeps('the text at 112.5%');
    await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
    await frames(page);
    await frames(page);
    await keeps('the text back at its own size');
  },
);

test(
  "a step the reader takes inside a resize's burst is kept by the strip's refit, not undone",
  { annotation, tag },
  async ({ page }) => {
    await onSixKept(page);
    // Next pressed between the burst's first resize and its refit (row 53 r2, 1b): the refit
    // holds the scene the step went to, not the one the resize found.
    await resizeWith(page, { width: 1440, height: 800 }, { press: 'Next scene' });
    await expectAt(page, 7);
  },
);

/** A jump the browser makes to something in a scene: a script's scroll into view, a focus, or a link. */
type Jump =
  { readonly into: ScrollLogicalPosition } | { readonly focus: true } | { readonly link: true };

/**
 * From rest at the strip's start, `jump` to `target`, then each frame read as it was painted (in a
 * task after the frame's callbacks) for a second: the page's and the strip's places it went through,
 * the scene at the stage's start at the end, whether the strip is in step with the page there, and
 * whether `target` shows whole in the stage. `target` is a selector, or `scene 6` and a selector in
 * it after that; a link goes to its id.
 */
async function jumpFromRest(page: Page, target: string, jump: Jump) {
  await load(page);
  await page.waitForTimeout(400);
  return page.evaluate(
    ([target, jump]) =>
      new Promise<{
        glides: number;
        places: string[];
        scene: number;
        inStep: boolean;
        shown: boolean;
      }>((done) => {
        const stage = document.querySelector<HTMLElement>('.hc-stage')!;
        const shell = document.querySelector<HTMLElement>('.hc-shell')!;
        const frame = document.querySelector<HTMLElement>('.hc-frame')!;
        // A scene by its place, `scene 6`, and what's in it after that, or a selector.
        const [, index, within] = /^scene (\d+) ?(.*)$/.exec(target) ?? [];
        const scene =
          index === undefined
            ? undefined
            : document.querySelectorAll<HTMLElement>('.hc-track .hc-scene')[Number(index)]!;
        const element = scene
          ? within
            ? scene.querySelector<HTMLElement>(within)!
            : scene
          : document.querySelector<HTMLElement>(target)!;
        const start =
          shell.getBoundingClientRect().top +
          scrollY -
          (Number.parseFloat(getComputedStyle(frame).top) || 0);
        const inset = Number.parseFloat(getComputedStyle(stage).scrollPaddingInlineStart) || 0;
        const places: string[] = [];
        // The pin's snap glides the page by a smooth scroll of the controller's: a cut never does.
        let glides = 0;
        const scrollTo = window.scrollTo;
        window.scrollTo = ((options: ScrollToOptions) => {
          if (options.behavior === 'smooth') glides++;
          Reflect.apply(scrollTo, window, [options]);
        }) as typeof window.scrollTo;
        const until = performance.now() + 1000;
        const look = () =>
          setTimeout(() => {
            const place = `${Math.round(scrollY - start)}/${Math.round(Math.abs(stage.scrollLeft))}`;
            if (places.at(-1) !== place) places.push(place);
            if (performance.now() < until) {
              requestAnimationFrame(look);
              return;
            }
            window.scrollTo = scrollTo;
            const view = stage.getBoundingClientRect();
            const scenes = [...document.querySelectorAll<HTMLElement>('.hc-track .hc-scene')];
            const box = element.getBoundingClientRect();
            done({
              glides,
              places,
              scene: scenes.findIndex(
                (one) => Math.abs(one.getBoundingClientRect().left - view.left - inset) <= 1,
              ),
              inStep: Math.abs(scrollY - start - Math.abs(stage.scrollLeft)) <= 1,
              shown: box.left >= view.left - 1 && box.right <= view.right + 1,
            });
          }, 0);
        look();
        if ('into' in jump)
          element.scrollIntoView({ block: 'nearest', inline: jump.into, behavior: 'instant' });
        else if ('focus' in jump) element.focus();
        else window.location.hash = `#${element.id}`;
      }),
    [target, jump] as const,
  );
}

// A jump the browser makes to something in a scene lands on its scene at once, as the stage's own
// snap lands it at rest, then holds still: the strip glides only with the page's scroll. The browser
// moves the strip and the controller cuts the page to it, with no glide of the pin's snap after. With
// the stage's snap off at rest as well, a scroll into view left the strip where the scroll put it, and
// the pin's snap then glided it to its scene for half a second. Find in page reveals its match with
// a scroll like these, and has no script of its own to test it by.
const LABEL = 'a[href$="#project-entry"] .hc-timeline-figure__title';
const jumps: readonly { name: string; target: string; jump: Jump; scene: number }[] = [
  {
    name: "a script's scroll into view (nearest) of a label in a later scene",
    target: LABEL,
    jump: { into: 'nearest' },
    scene: 4,
  },
  {
    name: "a script's scroll into view (centred) of a label in a later scene",
    target: LABEL,
    jump: { into: 'center' },
    scene: 4,
  },
  {
    name: 'a focus on a link in a later scene',
    target: 'scene 6 a[href]',
    jump: { focus: true },
    scene: 6,
  },
  { name: 'a link to a later scene', target: 'scene 6', jump: { link: true }, scene: 6 },
];
for (const { name, target, jump, scene } of jumps) {
  test(
    `${name} lands on that scene at once, and holds there`,
    { annotation, tag },
    async ({ page }) => {
      const landed = await jumpFromRest(page, target, jump);
      expect(landed, JSON.stringify(landed.places)).toMatchObject({
        glides: 0,
        scene,
        inStep: true,
        shown: true,
      });
      await expectRestsOn(page, scene);
    },
  );
}

test.describe('reduced motion', () => {
  test(
    'the strip stays, and every step is a cut onto its scene',
    { annotation, tag },
    async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await load(page);
      expect(await read(page)).toMatchObject({ layout: 'horizontal', pinned: true });
      await page.locator('.hc-stage').focus();
      for (const index of [1, 2, 3]) {
        await page.keyboard.press('ArrowRight');
        // A cut: the scene is at the stage's start straight away, with no travel to wait for.
        expect((await read(page)).onScreen).toBe(index);
        await expectAt(page, index);
      }
    },
  );

  test(
    'a Tab into a later scene is a cut there too, and the steps after it still cut',
    { annotation, tag },
    async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await load(page);
      expect(await tabIntoLaterScenes(page)).toBeGreaterThanOrEqual(2);
      // The keys from where the Tabs left the strip: each step still lands at once.
      const from = (await read(page)).current;
      await page.locator('.hc-stage').focus();
      for (const index of [from + 1, from + 2]) {
        await page.keyboard.press('ArrowRight');
        expect((await read(page)).onScreen).toBe(index);
        await expectAt(page, index);
      }
    },
  );

  test(
    'the title card’s name holds still from the first paint: no rise, no move',
    { annotation, tag },
    async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/', { waitUntil: 'load' });
      const name = page.locator('h1.hc-card__name');
      const still = () =>
        name.evaluate((element) => ({
          animations: element.getAnimations().length,
          transform: getComputedStyle(element).transform,
          opacity: getComputedStyle(element).opacity,
        }));
      expect(await still()).toEqual({ animations: 0, transform: 'none', opacity: '1' });
      await page.waitForTimeout(600);
      expect(await still()).toEqual({ animations: 0, transform: 'none', opacity: '1' });
    },
  );
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test(
    'every scene reads in a native scroller, with no pin and no live controller',
    { annotation, tag },
    async ({ page }) => {
      await page.goto('/', { waitUntil: 'load' });
      const state = await page.evaluate(() => ({
        scenes: document.querySelectorAll('.hc-track .hc-scene').length,
        pinned: document.querySelector('.hc-shell')!.hasAttribute('data-pin'),
        live: document.querySelectorAll('.hc-scrub[data-live]').length,
        scroller: getComputedStyle(document.querySelector('.hc-stage')!).overflowX,
      }));
      expect(state.scenes).toBeGreaterThan(5);
      expect(state).toMatchObject({ pinned: false, live: 0, scroller: 'auto' });
    },
  );

  test(
    'the title card’s name is there to read from the first paint, all through its rise',
    { annotation, tag },
    async ({ page }) => {
      await page.goto('/', { waitUntil: 'load' });
      // The rise, held at its start, through its delay, and halfway: the page's one heading shows at
      // every point, as a visitor reading at once, or a check reading the page, finds it.
      const seen = await page.evaluate(() => {
        const name = document.querySelector<HTMLElement>('h1.hc-card__name')!;
        const [rise] = name.getAnimations();
        if (!rise) return { animated: false, shown: [] as boolean[] };
        const timing = rise.effect!.getComputedTiming();
        const delay = Number(timing.delay ?? 0);
        const duration = Number(timing.duration ?? 0);
        rise.pause();
        return {
          animated: true,
          shown: [0, delay / 2, delay, delay + duration / 2].map((at) => {
            rise.currentTime = at;
            return (
              name.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
              getComputedStyle(name).opacity === '1'
            );
          }),
        };
      });
      expect(seen).toEqual({ animated: true, shown: [true, true, true, true] });
    },
  );
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test(
    'the scenes read top to bottom, the chapter sheet lands on its chapter, and a folded scene opens for its link',
    { annotation, tag },
    async ({ page }) => {
      await load(page);
      expect(await read(page)).toMatchObject({ layout: 'vertical', pinned: false });
      // The chapter control on the top edge opens the sheet; a chapter in it lands on its card.
      await page.locator('.hc-jump__button').click();
      const sheet = page.locator('.hc-jump__sheet');
      await expect(sheet).toBeVisible();
      // Its chapters are the sheet's top-level links; each chapter's scenes are listed under it.
      await sheet.locator(':scope > ol > li > a').nth(2).click();
      await expect(sheet).toBeHidden();
      await expect.poll(() => page.evaluate(() => location.hash)).toBe('#chapter-journey');
      // A scene in the sheet is one tap from it too: two taps reach any scene from anywhere.
      await page.locator('.hc-jump__button').click();
      await sheet.locator('.hc-jump__scenes a').first().click();
      await expect(sheet).toBeHidden();
      const sceneHash = await page.evaluate(() => location.hash);
      expect(sceneHash).toMatch(/^#(scene-\d+|chapter-[a-z]+)$/);
      const { scenes: placed } = await read(page);
      await expectAt(page, placed.indexOf(sceneHash.slice(1)), { landed: true });
      // The quieter scenes fold to their title; a link to one opens it and lands on it.
      const folded = page.locator('details[data-fold]');
      expect(await folded.count(), 'the complete fixture has scenes that fold').toBeGreaterThan(0);
      await expect(folded.first()).not.toHaveAttribute('open', '');
      const id = await folded.first().evaluate((one) => one.closest('.hc-scene')!.id);
      const { scenes } = await read(page);
      await load(page, `/#${id}`);
      await expect(page.locator(`[id="${id}"] details[data-fold]`)).toHaveAttribute('open', '');
      await expectAt(page, scenes.indexOf(id), { landed: true });
    },
  );

  test(
    'turning the phone to landscape and back keeps the chapter it was on',
    { annotation, tag },
    async ({ page }) => {
      await load(page, '/#chapter-craft');
      const { scenes } = await read(page);
      const craft = scenes.indexOf('chapter-craft');
      await expectAt(page, craft, { landed: true });
      for (const viewport of [
        { width: 844, height: 390 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(viewport);
        await page.waitForTimeout(600);
        // The controller brings the chapter back to the top as the folds turn over, a landing of its own.
        await expectAt(page, craft, { landed: true });
      }
    },
  );

  test(
    'a tap in the sheet on the chapter the URL already names lands on it and keeps it, a short card too',
    { annotation, tag },
    async ({ page }) => {
      await load(page);
      const { scenes } = await read(page);
      const craft = scenes.indexOf('chapter-craft');
      expect(craft).toBeGreaterThan(0);
      // The URL names the chapter already, with no landing of the page's own on it.
      await page.evaluate(() => history.replaceState(history.state, '', '#chapter-craft'));
      await page.locator('.hc-jump__button').click();
      // The same fragment fires no hashchange, but the tap lands as any link does.
      await page.locator('.hc-jump__sheet').locator(':scope > ol > li > a').nth(3).click();
      await expectAt(page, craft, { landed: true });
      await page.waitForTimeout(600);
      expect((await read(page, { landed: true })).current).toBe(craft);
    },
  );

  test(
    'reading on down, the next scene is current as soon as it crosses the reading line',
    { annotation, tag },
    async ({ page }) => {
      await load(page);
      const { scenes } = await read(page);
      // A scene taller than the reading line's depth, so resting with it at the top reads it, and a scene after it.
      const at = await page.evaluate(() =>
        [...document.querySelectorAll('.hc-track .hc-scene')].findIndex(
          (scene, index, all) =>
            index >= 2 &&
            index < all.length - 1 &&
            scene.getBoundingClientRect().height > innerHeight * 0.45,
        ),
      );
      expect(at, 'the fixture has a tall scene with one after it').toBeGreaterThanOrEqual(2);
      // The reader brings it to the top and rests there; the controller writes it to the URL.
      await page.evaluate(
        (index) =>
          document
            .querySelectorAll('.hc-track .hc-scene')
            [index]!.scrollIntoView({ block: 'start', behavior: 'instant' }),
        at,
      );
      await expect.poll(() => page.evaluate(() => location.hash)).toBe(`#${scenes[at]}`);
      await expectAt(page, at);
      // Then scrolls on until the next scene's top crosses the reading line, this one still on screen.
      await page.evaluate((index) => {
        const next = document.querySelectorAll('.hc-track .hc-scene')[index + 1]!;
        const by = next.getBoundingClientRect().top - innerHeight * 0.3 + 8;
        window.scrollBy({ top: by, behavior: 'instant' });
      }, at);
      await expectAt(page, at + 1);
    },
  );
  test(
    'reading down a scene, a resize and back keeps the reader in the same place in it',
    { annotation, tag },
    async ({ page }) => {
      await load(page);
      // A scene taller than the window's reading line and more, with one after it.
      const at = await page.evaluate(() =>
        [...document.querySelectorAll('.hc-track .hc-scene')].findIndex(
          (scene, index, all) =>
            index >= 2 &&
            index < all.length - 1 &&
            scene.getBoundingClientRect().height > innerHeight * 0.45,
        ),
      );
      expect(at, 'the fixture has a tall scene with one after it').toBeGreaterThanOrEqual(2);
      // The reader 120 px into it, as their own scroll puts them.
      await page.evaluate((index) => {
        const scene = document.querySelectorAll('.hc-track .hc-scene')[index]!;
        window.scrollBy({ top: scene.getBoundingClientRect().top + 120, behavior: 'instant' });
      }, at);
      await frames(page);
      await expectAt(page, at);
      const before = await sceneOffset(page, at);
      // A shorter window and back (row 53 r2, 1b): the refits keep them on it, where they were.
      await resizeTo(page, { width: 390, height: 700 });
      await resizeTo(page, { width: 390, height: 844 });
      await expectAt(page, at);
      expect(
        Math.abs((await sceneOffset(page, at)) - before),
        "the reader's place in the scene",
      ).toBeLessThanOrEqual(1);
    },
  );
  test(
    "a link followed inside a resize's burst lands on its chapter, and the strip's refit keeps it there",
    { annotation, tag },
    async ({ page }) => {
      await load(page);
      const { scenes } = await read(page);
      const craft = scenes.indexOf('chapter-craft');
      expect(craft).toBeGreaterThan(0);
      // The link followed between the burst's first resize and its refit (row 53 r2, 1b).
      await resizeWith(page, { width: 390, height: 700 }, { hash: '#chapter-craft' });
      await expectAt(page, craft, { landed: true });
    },
  );
});
