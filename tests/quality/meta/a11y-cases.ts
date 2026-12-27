// The accessibility suites' cases for `pnpm quality:meta` (#11, Slice 2,
// VR1 and VR2): a known-bad page for each check and a known-good one, each
// run through the check run-cell.ts runs, on a loopback stand-in host in
// Chromium. The known-bad pages are under tests/quality/fixtures/a11y/,
// and good.html is the page every suite passes. Each case's findings are
// the check's own, so a page that breaks some other rule doesn't count.
// The compiled-CSS audit needs no browser.

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrowserContextOptions, CDPSession, Page, TestInfo } from '@playwright/test';
import { defaultTuple, type Cell } from '../cells';
import { axeFor } from '../lib/axe';
import { checkEmulation } from '../lib/emulation';
import { DEFAULT_ROW, PREFERENCE_ROWS, VIEWPORTS } from '../lib/matrix';
import {
  animationsEnded,
  enhancementFindings,
  failureStateFindings,
  inventoryFindings,
  notBusy,
  reflowConditions,
  reflowFindings,
  scriptRequiredFindings,
  STILL_BUSY,
  STILL_ENHANCING,
  scriptingMediaFindings,
  transparencyFindings,
} from '../lib/a11y/conditions';
import {
  CONTRAST_RULE,
  ENHANCED_CONTRAST_RULE,
  incompleteContrastFindings,
  watchTurnsScript,
} from '../lib/a11y/contrast';
import {
  FRAME_PRESSES,
  frames,
  hoverFindings,
  keyboardFindings,
  overlayFindings,
  type Finding,
  type SettleRecord,
} from '../lib/a11y/interaction';
import { killSwitches, MOTION_SAMPLER, motionFindings, osWinsFindings } from '../lib/a11y/motion';
import { pinPageClock } from '../lib/clock';
import { decodePng, encodePng } from '../lib/pixels';
import { inPage, type Active } from '../lib/a11y/probe';
import { applyRow, audit, landscapeOcclusionFindings, loadForPass, runPass } from '../lib/run-cell';
import type { MetaCase, MetaOutcome } from './cases';
import { noteReach } from './reach';

/** An axe analysis's results, its incomplete contrast count noted for the reach file first. */
const reached = <R extends Parameters<typeof noteReach>[0]>(results: R): R => {
  noteReach(results);
  return results;
};

const FIXTURES = fileURLToPath(new URL('../fixtures/a11y/', import.meta.url));

const outcome = (findings: readonly Finding[]): MetaOutcome => ({
  passed: findings.length === 0,
  findings: findings.map((each) => `${each.gate} ${each.rule}: ${each.actual ?? ''}`),
});

interface PageOptions extends BrowserContextOptions {
  /** An init script, such as the motion sampler. */
  readonly init?: string;
  /** The path to load, its query included. */
  readonly at?: string;
  /** Media features through CDP, as a row sets them. */
  readonly features?: readonly { readonly name: string; readonly value: string }[];
  /** The media type, as the print row sets it. */
  readonly media?: 'print';
  /** JavaScript off, through CDP, as run-cell.ts turns it off for the no-JavaScript row. */
  readonly noScript?: boolean;
  /**
   * A lazy enhancement's chunk the stand-in serves too, at LAZY_CHUNK: after `delayMs` (LAZY_DELAY_MS
   * unless given), or never. A request whose query names `delay` waits that many ms instead, so a
   * page can ask for the chunk twice, each on its own schedule (push 3 r4).
   */
  readonly chunk?: { readonly body: string; readonly delayMs?: number } | 'never';
  /**
   * The page's own chunk, which its HTML names in a <script src>, served at once at OWN_CHUNK
   * (push 3 r5, item 4): failed enhancement must let it through.
   */
  readonly own?: { readonly body: string };
  /**
   * A lazy chunk's request whose query names `abort` fails at the network the first time each
   * document asks for it (route.abort, so Playwright reports requestfailed), and goes through the
   * next (push 3 r5c, item 2).
   */
  readonly abortFirst?: boolean;
}

/** Where a lazy enhancement's chunk is served: a chunk the page's HTML doesn't name, which failed enhancement blocks. */
const LAZY_CHUNK = '/_next/static/chunks/lazy-reveal.js';
/** How long the stand-in takes to serve it: longer than a read that doesn't wait for it takes. */
const LAZY_DELAY_MS = 750;
/** Where the page's own chunk is served: one its HTML names, which failed enhancement lets through. */
const OWN_CHUNK = '/_next/static/chunks/own-main.js';

/** The CDP session that turned script off on a fixture's page, when one did. */
const scriptless = new WeakMap<Page, CDPSession>();

/**
 * `file` served at / from a loopback host, open in Chromium at 1440x900
 * with `options`, and `check` run on it. The stand-in serves no other path
 * but a lazy chunk, when `options.chunk` gives one.
 */
async function onPage(
  file: string,
  check: (page: Page) => Promise<Finding[]>,
  options: PageOptions = {},
): Promise<MetaOutcome> {
  // A fixture's name, or a page built here.
  const html = file.startsWith('<') ? file : readFileSync(path.join(FIXTURES, file), 'utf8');
  const { init, at, features, media, noScript, chunk, own, abortFirst, ...context } = options;
  // The URLs asked for once already since the last document: a lazy chunk's request whose query
  // names `fail` fails the first time each document asks for it, a 404 nothing may store, and is
  // served the next (push 3 r5c, item 1: each reload's first ask fails, not only the case's first).
  const asked = new Set<string>();
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://stand-in');
    if (url.pathname === '/') asked.clear();
    const first = !asked.has(url.href);
    asked.add(url.href);
    if (own && url.pathname === OWN_CHUNK) {
      response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
      response.end(own.body);
      return;
    }
    if (chunk && url.pathname === LAZY_CHUNK) {
      // One that never comes holds its request open until the page goes.
      if (chunk === 'never') return;
      if (url.searchParams.has('fail') && first) {
        response.writeHead(404, {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
        });
        response.end('Not found');
        return;
      }
      setTimeout(
        () => {
          response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
          response.end(chunk.body);
        },
        Number(url.searchParams.get('delay') ?? chunk.delayMs ?? LAZY_DELAY_MS),
      );
      return;
    }
    const found = url.pathname === '/';
    response.writeHead(found ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
    response.end(found ? html : 'Not found');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await (
      await browser.newContext({
        viewport: { width: 1440, height: 900 },
        colorScheme: 'light',
        baseURL: origin,
        ...context,
      })
    ).newPage();
    if (init) await page.addInitScript(init);
    if (abortFirst) {
      // Each document's first ask of an `abort` chunk fails at the network; a reload's again.
      const aborted = new Set<string>();
      page.on('request', (request) => {
        if (request.resourceType() === 'document') aborted.clear();
      });
      await page.route(`**${LAZY_CHUNK}*`, (route) => {
        const asked = route.request().url();
        if (!new URL(asked).searchParams.has('abort') || aborted.has(asked))
          return route.fallback();
        aborted.add(asked);
        return route.abort('failed');
      });
    }
    if (media) await page.emulateMedia({ media });
    if (features) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setEmulatedMedia', { media: '', features: [...features] });
    }
    if (noScript) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setScriptExecutionDisabled', { value: true });
      scriptless.set(page, cdp);
    }
    await page.goto(at ?? '/', { waitUntil: 'load' });
    await frames(page);
    return outcome(await check(page));
  } finally {
    await browser.close();
    server.close();
  }
}

/** A known-bad case: `file` fails `check`, every finding `gate rule`. */
function bad(
  id: string,
  file: string,
  gate: string,
  rules: string,
  check: (page: Page) => Promise<Finding[]>,
  options?: PageOptions,
): MetaCase {
  return {
    id: `${gate}/${id}`,
    gate,
    input: `tests/quality/fixtures/a11y/${file}`,
    expect: 'fail',
    reason: new RegExp(`^${gate} (?:${rules}): `),
    browser: true,
    run: () => onPage(file, check, options),
  };
}

/** A known-bad case on a page built here, every finding matching `reason`. */
function builtCase(
  id: string,
  gate: string,
  input: string,
  html: string,
  reason: RegExp,
  check: (page: Page) => Promise<Finding[]>,
  options?: PageOptions,
): MetaCase {
  return {
    id: `${gate}/${id}`,
    gate,
    input,
    expect: 'fail',
    reason,
    browser: true,
    run: () => onPage(html, check, options),
  };
}

/** The known-good case for `gate`: good.html passes `check`. */
function good(
  gate: string,
  check: (page: Page) => Promise<Finding[]>,
  options?: PageOptions,
): MetaCase {
  return {
    id: `${gate}/good`,
    gate,
    input: 'tests/quality/fixtures/a11y/good.html',
    expect: 'pass',
    browser: true,
    run: () => onPage('good.html', check, options),
  };
}

/** A known-good case on a fixture of its own: `file` passes `check`. */
function goodFile(
  id: string,
  file: string,
  gate: string,
  check: (page: Page) => Promise<Finding[]>,
  options?: PageOptions,
): MetaCase {
  return {
    id: `${gate}/${id}`,
    gate,
    input: `tests/quality/fixtures/a11y/${file}`,
    expect: 'pass',
    browser: true,
    run: () => onPage(file, check, options),
  };
}

/** Whether the page settles, as settle() and the reload conditions wait for it. */
const settled = async (page: Page): Promise<Finding[]> =>
  (await notBusy(page)) ? [] : [{ gate: 'runner', rule: 'settled', actual: STILL_BUSY }];
const keyboard = (page: Page) => keyboardFindings(page);
/**
 * The walk after a check that left focus deep in the page: Chromium keeps its sequential focus
 * navigation starting point where focus last was, through a blur and a scroll to the top, so a
 * walk that doesn't set it at the top itself starts its first Tab mid-page.
 */
const keyboardAfterDeepFocus = async (page: Page) => {
  await page.locator('#deep').focus();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  return keyboardFindings(page);
};
/** The settle logs of the no-JavaScript walk cases, by case id, for a reader of a run (row 48). */
export const SETTLE_LOGS = new Map<string, readonly SettleRecord[]>();
/**
 * The walk on a page without script, which must be seen reading the scroll: a Tab whose polls
 * found it moving, then held, or the case fails with a finding of its own (row 48). Its log is
 * kept in SETTLE_LOGS under `id`.
 */
const scriptlessKeyboard =
  (id: string) =>
  async (page: Page): Promise<Finding[]> => {
    const settleLog: SettleRecord[] = [];
    const findings = await keyboardFindings(page, { settleLog });
    SETTLE_LOGS.set(id, settleLog);
    const glided = settleLog.some(
      ({ settled, polls }) =>
        settled && new Set(polls.map((poll) => JSON.stringify(poll.scroll))).size > 1,
    );
    if (!glided) {
      findings.push({
        gate: 'runner',
        rule: 'settle-unread',
        actual: `no Tab of ${settleLog.length} was read gliding and then at rest`,
      });
    }
    return findings;
  };
/** A page whose script didn't arrive, as failed enhancement reads it; axe has cases of its own. */
const failureState = (page: Page) => failureStateFindings(page, { axe: false });
/** A page that needs JavaScript, as the no-JavaScript checks read it; axe has cases of its own. */
const scriptRequired = (page: Page) =>
  scriptRequiredFindings(page, null, 'no-javascript', { axe: false });
/** The no-JavaScript row's axe pass on the page, as run-cell.ts runs it: script off, then audit(). */
const rowAudit = async (page: Page): Promise<Finding[]> => {
  const row = PREFERENCE_ROWS.find((each) => each.id === 'no-javascript')!;
  await applyRow(page, row);
  await page.reload({ waitUntil: 'load' });
  const { results } = await audit(page, row);
  return results.violations.map((rule) => ({
    gate: 'axe',
    rule: rule.id,
    actual: `${rule.nodes.length} element(s): ${rule.help}`,
  }));
};
/** The same, with axe, which turns script on for its pass through the page's own session. */
const scriptRequiredAxe = (page: Page) =>
  scriptRequiredFindings(page, scriptless.get(page) ?? null, 'no-javascript');
const focus = async (page: Page) =>
  (await keyboardFindings(page, { focus: true })).filter((each) => each.gate === 'focus');
/**
 * `check`'s findings, held to one per stop in `selectors`, each matched by the element its path
 * names: a stop with none, or more than one, or a finding on another element, adds a finding
 * that matches no case's reason, so a path that passes silently fails the case.
 */
const onePerStop =
  (check: (page: Page) => Promise<Finding[]>, selectors: readonly string[]) =>
  async (page: Page): Promise<Finding[]> => {
    const findings = await check(page);
    const owners = await page.evaluate(
      ([paths, wanted]) =>
        paths.map((path) => {
          const el = path ? document.querySelector(path) : null;
          return wanted.findIndex(
            (selector) => el !== null && el === document.querySelector(selector),
          );
        }),
      [findings.map((each) => each.path ?? ''), [...selectors]] as const,
    );
    const misses: Finding[] = selectors.flatMap((selector, index) => {
      const count = owners.filter((owner) => owner === index).length;
      return count === 1
        ? []
        : [{ gate: 'meta', rule: 'per-stop', actual: `${count} findings on ${selector}, not one` }];
    });
    const strays: Finding[] = findings
      .filter((_, index) => owners[index] === -1)
      .map((each) => ({ gate: 'meta', rule: 'per-stop', actual: `a finding on ${each.path}` }));
    return [...findings, ...misses, ...strays];
  };
const occlusion = async (page: Page) =>
  (await keyboardFindings(page, { occlusion: true })).filter((each) => each.gate === 'occlusion');
const overlays = (page: Page) => overlayFindings(page, []);
const baseline = (page: Page) => inPage<string[]>(page, { kind: 'inventory' });
const inventory = async (page: Page) => inventoryFindings(page, '/', await baseline(page));
/** What a failed-enhancement case gives when its baseline would miss the control the case reveals. */
const BASELINE_MISSED = 'baseline missed the revealed control';

/**
 * Failed enhancement as a row's pass reads it: the page loaded through loadForPass(), whose read
 * of the HTML as served gives the scripts it lets through; then, when `ready` is given, the case's
 * own wait on that load, since a case's wait on its first load doesn't carry over to this one, and
 * no floor or timer decides what the baseline holds (push 3 r5); then its baseline, then the read.
 */
const enhancementAfter =
  (ready?: (page: Page) => Promise<unknown>) =>
  async (page: Page): Promise<Finding[]> => {
    const { served } = await loadForPass(page, '/');
    if (ready) {
      await ready(page).catch(() => undefined);
      // And loudly (push 3 r5): a baseline without the control the case reveals would pass a
      // known-bad, so the case fails as a runner finding instead, known-bad and known-good alike.
      const shown = await page.evaluate(
        () => document.querySelector('[data-lazy]:not([hidden])') !== null,
      );
      if (!shown) return [{ gate: 'runner', rule: 'baseline', actual: BASELINE_MISSED }];
    }
    return enhancementFindings(page, '/', await baseline(page), served);
  };
const enhancement = enhancementAfter();

/**
 * A page whose lazy enhancement reveals `control`, hidden in its server
 * markup, as Shell's palette reveals its jump buttons: once the page has
 * loaded, its island goes live, as the host marks one, and loads its chunk
 * from LAZY_CHUNK, which the stand-in serves late. The chunk's script
 * element stays once it has run and goes only if it fails, as Turbopack's
 * runtime leaves it (push 3 r4): the page's HTML, as served, names no chunk
 * of its own. If it fails, the island marks itself failed and keeps its markup.
 */
const lazyReveal = (title: string, control: string, head = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}</head><body><a href="#main">Skip to content</a><main id="main" tabindex="-1"><h1>${title}</h1><div data-enhancement-island="reveal" data-island="markup"><p>The page reads without its enhancement.</p>${control}</div></main><script>
addEventListener('load', () => setTimeout(() => {
  const island = document.querySelector('[data-enhancement-island]');
  island.setAttribute('data-island', 'live');
  const chunk = document.createElement('script');
  chunk.src = '${LAZY_CHUNK}';
  chunk.onerror = () => { chunk.remove(); island.setAttribute('data-island', 'failed'); };
  document.head.append(chunk);
}));
</script></body></html>`;

/**
 * The chunk lazyReveal() loads: it shows what its island's markup holds
 * hidden, 400 ms after it lands, on a timer, as React's Suspense throttle
 * reveals a lazy enhancement a while after its chunk, the page idle between.
 * At the same time it changes what [data-later] elements, shown in the
 * server's markup, name: a role (data-role), the data-script-only mark
 * (data-mark), or where they sit (data-move-into, a selector they move into).
 */
/**
 * The reveal's chunk body, its timer `ms` after the chunk lands: REVEAL's and REVEAL_LATE's one
 * source, so neither can drift from the other (push 3 r5c).
 */
const revealAfter = (ms: number) => ({
  body: `setTimeout(() => { for (const el of document.querySelectorAll('[data-later]')) { if (el.dataset.role) el.setAttribute('role', el.dataset.role); if ('mark' in el.dataset) el.setAttribute('data-script-only', ''); if (el.dataset.moveInto) document.querySelector(el.dataset.moveInto).append(el); } for (const el of document.querySelectorAll('[data-lazy]')) { if (el.dataset.words) el.textContent = el.dataset.words; if (el.dataset.html) el.innerHTML = el.dataset.html; el.hidden = false; } }, ${ms});`,
});
const REVEAL = revealAfter(400);

/**
 * REVEAL, its reveal 900 ms after it lands, past the enhancements' 500 ms floor (push 3 r5): only
 * the helper's own revealed() wait puts the control in the baseline.
 */
const REVEAL_LATE = revealAfter(900);

/**
 * What a lazy chunk reveals that no condition misses, a button that submits nothing alone in its
 * block, so a page whose other fields the server shows has something to wait for.
 */
const LATER_ANCHOR = '<p><button type="button" hidden data-lazy>Next scene</button></p>';

/** The one script-only-text record a case's `words` give. */
const scriptOnlyText = (words: string) =>
  new RegExp(
    `^inventory script-only-text: 1 element\\(s\\) with script-only words without JavaScript, here "${escaped(words)}"$`,
  );

/** The lazy enhancement's control, revealed: what revealed() waits for. */
const revealWait = (page: Page) =>
  page.waitForSelector('[data-lazy]:not([hidden])', { timeout: 5_000 });

/** `check` once the lazy enhancement has revealed its control, as the cell reads its baseline once axe has run. */
const revealed =
  (check: (page: Page) => Promise<Finding[]>) =>
  async (page: Page): Promise<Finding[]> => {
    await revealWait(page);
    return check(page);
  };

/**
 * Failed enhancement once the lazy enhancement has revealed its control: on the case's first load,
 * and again on the helper's own load, before its baseline (push 3 r5), so the baseline holds the
 * control whatever the enhancements' wait does about REVEAL's 400 ms timer.
 */
const revealedEnhancement = revealed(enhancementAfter(revealWait));

/**
 * The conditions that let a button that submits nothing go, on a page whose
 * lazy enhancement has revealed it: no JavaScript, then print over the page
 * live again, as the print row reads it, against the one baseline.
 */
const scriptlessInventory = async (page: Page): Promise<Finding[]> => {
  const before = await baseline(page);
  const scriptless = await inventoryFindings(page, '/', before, ['no-javascript']);
  await page.waitForSelector('[data-lazy]:not([hidden])', { timeout: 5_000 });
  return [...scriptless, ...(await inventoryFindings(page, '/', before, ['print']))];
};

/**
 * `check`'s findings, each with the condition it was read under, and one
 * more for each condition in `under` that found nothing missing, so a case
 * holds only when every one of them still counts what it hid.
 */
const missingUnder =
  (under: readonly string[], check: (page: Page) => Promise<Finding[]>) =>
  async (page: Page): Promise<Finding[]> => {
    const findings = await check(page);
    // A runner finding means the read didn't happen: it passes through as it is, with no line of
    // this helper's own, so it never reads as a guard's red (push 3 r5c).
    if (findings.some(({ gate }) => gate === 'runner')) return findings;
    return [
      ...findings.map((each) => ({ ...each, actual: `${each.expected}: ${each.actual}` })),
      ...under
        .filter(
          (condition) =>
            !findings.some(({ expected }) => expected === `present under ${condition}`),
        )
        .map((condition) => ({
          gate: 'meta',
          rule: 'per-condition',
          actual: `nothing missing under ${condition}`,
        })),
    ];
  };

/**
 * A page whose lazy enhancement, an island that goes live once the page has loaded and loads its
 * chunk from LAZY_CHUNK, which the stand-in serves late, mounts a fixed footer: occlusion.html's,
 * over the link below the fold, but late.
 */
const LATE_OCCLUDER = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>A late footer</title><style>:focus-visible { outline: 2px solid #000; outline-offset: 2px; } footer { position: fixed; inset: auto 0 0 0; height: 160px; background: #222; color: #fff; } .spacer { height: 1600px; }</style></head><body><main><h1>A link under a late footer</h1><div data-enhancement-island="late" data-island="markup"><p>The page reads without its enhancement.</p></div><div class="spacer"></div><p><a href="#below" id="below">Below the fold</a></p></main><script>
addEventListener('load', () => setTimeout(() => {
  const island = document.querySelector('[data-enhancement-island]');
  island.setAttribute('data-island', 'live');
  const chunk = document.createElement('script');
  chunk.src = '${LAZY_CHUNK}';
  chunk.onerror = () => { chunk.remove(); island.setAttribute('data-island', 'failed'); };
  document.head.append(chunk);
}));
</script></body></html>`;

/** The late-occluder case's chunk: it mounts the footer at once, as it runs. */
const LATE_OCCLUDER_CHUNK = {
  body: "{ const footer = document.createElement('footer'); footer.innerHTML = '<p>A late fixed footer</p>'; document.body.append(footer); }",
};

/** What the late-overflow case's enhancement mounts. */
const LATE_WIDE_WHAT = 'A block 1100 x 16 / root px wide';

/**
 * A page whose lazy enhancement, an island that goes live once the page has loaded and loads its
 * chunk from LAZY_CHUNK, which the stand-in serves late, mounts a block in main (its chunk sizes
 * it). Its own #root-wide, 40rem, fits 1024 only at 100% root text.
 */
const LATE_WIDE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>A late enhancement</title></head><body><a href="#main">Skip to content</a><main id="main" tabindex="-1"><h1>A late enhancement</h1><p id="root-wide" style="width: 40rem">A block 40rem wide: 640 px at 16 px root text, which 1024 holds, and 1280 px at 200%.</p><div data-enhancement-island="late" data-island="markup"><p>The page reads without its enhancement.</p></div></main><script>
addEventListener('load', () => setTimeout(() => {
  const island = document.querySelector('[data-enhancement-island]');
  island.setAttribute('data-island', 'live');
  const chunk = document.createElement('script');
  chunk.src = '${LAZY_CHUNK}';
  chunk.onerror = () => { chunk.remove(); island.setAttribute('data-island', 'failed'); };
  document.head.append(chunk);
}));
</script></body></html>`;

/**
 * The late-overflow case's chunk: it mounts the block at once, as it runs, sized from the root font
 * as it mounts, 1100 x 16 / the root's px. At 16 px that's 1100 px, wider than every reflow
 * viewport; mounted after the 200% root-text switch, 550 px, which 1024 holds. So only a mount
 * before the switch overflows at root-text.
 */
const LATE_WIDE_CHUNK = {
  body: "{ const root = parseFloat(getComputedStyle(document.documentElement).fontSize); const wide = document.createElement('p'); wide.id = 'late-wide'; wide.style.width = `${(1100 * 16) / root}px`; wide.textContent = 'A late block, wider than any reflow viewport at 16 px root text.'; document.querySelector('[data-enhancement-island]').append(wide); }",
};

/**
 * The late-overflow page's chunk on React's own schedule (FALLBACK_THROTTLE_MS, 300, in next@16.4.1's
 * vendored React 19.3 canary): React.lazy under Suspense, no island hold, commits the content no
 * sooner than 300 ms after the latest fallback shown or hidden on the page, on a timer, the page
 * idle in between. So the chunk lands, and the block mounts 300 ms later: this case takes the
 * worst case, a reveal 300 ms after the land.
 */
const RETRY_WIDE_CHUNK = {
  body: "setTimeout(() => { const wide = document.createElement('p'); wide.id = 'late-retry'; wide.style.width = '1400px'; wide.textContent = 'A block React commits on its retry, wider than any reflow viewport.'; document.querySelector('[data-enhancement-island]').append(wide); }, 300);",
};

/**
 * A page whose lazy chunk, asked for as the page parses and served at once, lands before the
 * load event, so before the enhancements' wait begins; it commits its block 300 ms after it runs,
 * on React's schedule (push 3 r3, item 1). Its script element stays once it has run, as
 * Turbopack's runtime leaves it (push 3 r4, item 1): the live page names the chunk, and only its
 * HTML as served doesn't.
 */
const earlyRetry = (onload: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>An early chunk</title></head><body><a href="#main">Skip to content</a><main id="main" tabindex="-1"><h1>An early chunk</h1><div id="early-host"><p>The page reads without its enhancement.</p></div></main><script>
const chunk = document.createElement('script');
chunk.src = '${LAZY_CHUNK}';${onload}
chunk.onerror = () => chunk.remove();
document.head.append(chunk);
</script></body></html>`;
const EARLY_RETRY = earlyRetry('');
/** EARLY_RETRY's twin whose chunk's element goes once it has run, as webpack's runtime has it. */
const EARLY_RETRY_REMOVED = earlyRetry('\nchunk.onload = () => chunk.remove();');

/** EARLY_RETRY's chunk, served at once: it commits a 1400 px block 300 ms after it runs. */
const EARLY_RETRY_CHUNK = {
  delayMs: 0,
  body: "setTimeout(() => { const wide = document.createElement('p'); wide.id = 'early-retry'; wide.style.width = '1400px'; wide.textContent = 'A block React commits on its retry, from a chunk that landed before the wait.'; document.getElementById('early-host').append(wide); }, 300);",
};

/**
 * A page that asks for two lazy chunks as it parses, both in before the load event (push 3 r4,
 * item 1): the first served at once, the second 400 ms later, which commits its block 300 ms after
 * it runs. The floor starts from the later of the two.
 */
const TWO_EARLY = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Two early chunks</title></head><body><a href="#main">Skip to content</a><main id="main" tabindex="-1"><h1>Two early chunks</h1><div id="early-host"><p>The page reads without its enhancements.</p></div></main><script>
for (const query of ['first', 'second&delay=400']) {
  const chunk = document.createElement('script');
  chunk.src = '${LAZY_CHUNK}?' + query;
  chunk.onerror = () => chunk.remove();
  document.head.append(chunk);
}
</script></body></html>`;

/** TWO_EARLY's chunks: the second commits a 1400 px block 300 ms after it runs; the first, nothing. */
const TWO_EARLY_CHUNK = {
  delayMs: 0,
  body: "if (document.currentScript.src.includes('second')) setTimeout(() => { const wide = document.createElement('p'); wide.id = 'early-second'; wide.style.width = '1400px'; wide.textContent = 'A block React commits on its retry, from the later of two chunks that landed before the wait.'; document.getElementById('early-host').append(wide); }, 300);",
};

/**
 * A page whose lazy chunk, asked for as it parses, fails before the load event, so before the
 * enhancements' wait begins: the stand-in's first answer to each document's ask is a 404 (`fail`),
 * or the ask is aborted at the network (`abort`, with onPage's abortFirst); as Turbopack's runtime does,
 * the page drops the element and asks again, here `retryMs` later (the runtime's retry falls 200 to
 * 600 ms after a failure: push 3 r5, item 4). The retried chunk commits its block 300 ms after it
 * runs, on React's schedule. Nothing on the page is marked pending.
 */
const failedRetry = (retryMs: number, how: 'fail' | 'abort' = 'fail') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>A failed chunk, retried</title></head><body><a href="#main">Skip to content</a><main id="main" tabindex="-1"><h1>A failed chunk, retried</h1><div id="early-host"><p>The page reads without its enhancement.</p></div></main><script>
const src = '${LAZY_CHUNK}?${how}';
const chunk = document.createElement('script');
chunk.src = src;
chunk.onerror = () => {
  chunk.remove();
  setTimeout(() => { const again = document.createElement('script'); again.src = src; document.head.append(again); }, ${retryMs});
};
document.head.append(chunk);
</script></body></html>`;

/** failedRetry()'s chunk, served at once the second time: it commits a 1400 px block 300 ms after it runs. */
const FAILED_RETRY_CHUNK = {
  delayMs: 0,
  body: "setTimeout(() => { const wide = document.createElement('p'); wide.id = 'failed-retry'; wide.style.width = '1400px'; wide.textContent = 'A block React commits on its retry, from a chunk the runtime asked for again.'; document.getElementById('early-host').append(wide); }, 300);",
};

/**
 * A page whose HTML names its own chunk (OWN_CHUNK, in a <script src>), which renders its link,
 * and loads a lazy one once it has loaded, which reveals a button (push 3 r5, item 4). Failed
 * enhancement blocks the lazy chunk alone: the own chunk runs, so its link is there.
 */
const OWN_AND_LAZY = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>An own chunk and a lazy one</title><script src="${OWN_CHUNK}"></script></head><body><a href="#main">Skip to content</a><main id="main" tabindex="-1"><h1>An own chunk and a lazy one</h1><div id="own-host"></div><button type="button" hidden data-lazy>jump</button></main><script>
addEventListener('load', () => setTimeout(() => {
  const chunk = document.createElement('script');
  chunk.src = '${LAZY_CHUNK}';
  chunk.onerror = () => chunk.remove();
  document.head.append(chunk);
}));
</script></body></html>`;

/** OWN_AND_LAZY's own chunk: it renders the page's link as it runs, before the page parses on. */
const OWN_MAIN = {
  body: "addEventListener('DOMContentLoaded', () => { const link = document.createElement('a'); link.href = '/elsewhere'; link.textContent = 'Elsewhere, from the own chunk'; document.getElementById('own-host').append(link); });",
};

/** OWN_AND_LAZY's lazy chunk: it reveals the button. */
const OWN_LAZY_CHUNK = {
  delayMs: 0,
  body: "document.querySelector('[data-lazy]').hidden = false;",
};

/**
 * Failed enhancement on OWN_AND_LAZY, as `enhancement` reads it (its inventory finds the own
 * chunk's link missing if that chunk is blocked), and a meta finding unless the script requests it
 * blocked are the lazy chunk's alone.
 */
const ownChunkThrough = async (page: Page): Promise<Finding[]> => {
  const blocked: string[] = [];
  const onFailed = (request: import('@playwright/test').Request) => {
    if (
      request.resourceType() === 'script' &&
      /BLOCKED_BY_CLIENT/.test(request.failure()?.errorText ?? '')
    )
      blocked.push(new URL(request.url()).pathname);
  };
  page.on('requestfailed', onFailed);
  let findings: Finding[];
  try {
    const { served } = await loadForPass(page, '/');
    const before = await baseline(page);
    findings = await enhancementFindings(page, '/', before, served);
  } finally {
    page.off('requestfailed', onFailed);
  }
  const wrong = [...new Set(blocked)].filter((each) => each !== LAZY_CHUNK);
  return [
    ...findings,
    ...(wrong.length > 0 || !blocked.includes(LAZY_CHUNK)
      ? [
          {
            gate: 'meta',
            rule: 'own-chunk',
            actual: `failed enhancement blocked ${JSON.stringify(blocked)}, not the lazy chunk alone`,
          },
        ]
      : []),
  ];
};

/**
 * A page held, then flipped, on React's schedule (push 3 r3, item 2): its status is marked
 * enhancement-pending from load to +200 ms; at +100 its first island goes live and asks for a
 * chunk served at once, which commits #held-a 300 ms after the flip; at +500, inside the floor
 * that first change began, its second island goes live and #held-b commits 300 ms after that; at
 * +900, inside the floor the second change began, it asks for a chunk alone, no island changing,
 * served 100 ms later, which commits #held-c 300 ms after it runs (push 3 r4, item 1).
 */
const HELD_FLIP = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>A held flip</title></head><body><a href="#main">Skip to content</a><main id="main" tabindex="-1"><h1>A held flip</h1><p data-enhancement-pending>Getting ready</p><div data-enhancement-island="first" data-island="markup"><p>The page reads without its first enhancement.</p></div><div data-enhancement-island="second" data-island="markup"><p>The page reads without its second enhancement.</p></div></main><script>
addEventListener('load', () => {
  setTimeout(() => {
    document.querySelector('[data-enhancement-island="first"]').setAttribute('data-island', 'live');
    const chunk = document.createElement('script');
    chunk.src = '${LAZY_CHUNK}';
    document.head.append(chunk);
  }, 100);
  setTimeout(() => document.querySelector('[data-enhancement-pending]').removeAttribute('data-enhancement-pending'), 200);
  setTimeout(() => {
    const second = document.querySelector('[data-enhancement-island="second"]');
    second.setAttribute('data-island', 'live');
    setTimeout(() => { const wide = document.createElement('p'); wide.id = 'held-b'; wide.style.width = '1400px'; wide.textContent = 'The second island, committed on its retry.'; second.append(wide); }, 300);
  }, 500);
  setTimeout(() => {
    const third = document.createElement('script');
    third.src = '${LAZY_CHUNK}?third&delay=100';
    document.head.append(third);
  }, 900);
});
</script></body></html>`;

/**
 * HELD_FLIP's chunk, served at once unless asked otherwise: it commits #held-a in the first island
 * 300 ms after it runs, or, asked for as the third change, #held-c in main.
 */
const HELD_FLIP_CHUNK = {
  delayMs: 0,
  body: "{ const third = document.currentScript.src.includes('third'); setTimeout(() => { const wide = document.createElement('p'); wide.id = third ? 'held-c' : 'held-a'; wide.style.width = '1400px'; wide.textContent = third ? 'A chunk alone, committed on its retry.' : 'The first island, committed on its retry.'; document.querySelector(third ? 'main' : '[data-enhancement-island=\"first\"]').append(wide); }, 300); }",
};

/**
 * `check`'s findings, and one more for each of `rules` none of them names `path` under: under
 * each rule, a record must name the element.
 */
const namingUnder =
  (path: string, rules: readonly string[], check: (page: Page) => Promise<Finding[]>) =>
  async (page: Page): Promise<Finding[]> => {
    const findings = await check(page);
    return [
      ...findings,
      ...rules
        .filter((rule) => !findings.some((each) => each.rule === rule && each.path === path))
        .map((rule) => ({
          gate: 'meta',
          rule: 'element',
          actual: `no ${rule} record names ${path}`,
        })),
    ];
  };

/**
 * `check`'s findings, and one more unless they're exactly the runner findings `wanted` lists, each
 * by its rule, what it expected and the viewport it names, no more and no fewer.
 */
const exactlyRunner =
  (
    wanted: readonly {
      readonly rule: string;
      readonly expected: string;
      readonly viewport: string;
    }[],
    check: (page: Page) => Promise<Finding[]>,
  ) =>
  async (page: Page): Promise<Finding[]> => {
    const findings = await check(page);
    const key = (each: { rule: string; expected?: string; viewport?: string }) =>
      `${each.rule} | ${each.expected ?? ''} | ${each.viewport ?? 'no viewport'}`;
    const got = findings
      .filter((each) => each.gate === 'runner')
      .map(key)
      .sort();
    const want = wanted.map(key).sort();
    return JSON.stringify(got) === JSON.stringify(want) && got.length === findings.length
      ? findings
      : [
          ...findings,
          {
            gate: 'meta',
            rule: 'runner-records',
            actual: `wanted ${want.join(' ; ')}, got ${findings.map((each) => `${each.gate} ${key(each)}`).join(' ; ') || 'none'}`,
          },
        ];
  };

/** A lazy enhancement whose chunk never comes, on lazyReveal's page: its words stay hidden. */
const NEVER_ENHANCED = lazyReveal(
  'An enhancement that never settles',
  '<p hidden data-lazy data-words="Opening, 1 of 21"></p>',
);

/** A page whose status says it's busy for good, and no enhancement. */
const ALWAYS_BUSY =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Busy for good</title></head><body><main><h1>Busy for good</h1><p aria-busy="true">Loading the draft…</p></main></body></html>';

/** Hides the lazy enhancement in print too, as Flux's print sheet hides Copy email, and styles .button as one (shown only, so hidden still hides it). */
const PRINT_HIDES =
  '<style>@media print { [data-lazy] { display: none !important; } } .button:not([hidden]) { display: inline-block; padding: 8px 16px; border: 2px solid #1a1a1a; border-radius: 6px; background: #f2f2f2; color: #1a1a1a; text-decoration: none; }</style>';

/** Flux's Copy email: a type=button alone in its <p>, beside an empty polite status. */
const BUTTON_LABEL =
  '<p><button type="button" hidden data-lazy>Copy email</button><span role="status" aria-live="polite"></span></p>';

/** What the button-label rule must still count: each guard's markup, and the fields it hides under each condition. */
const LABEL_GUARDS = [
  {
    id: 'hidden-text',
    what: 'A hidden paragraph',
    html: '<p hidden data-lazy>The address is on the card.</p>',
    scriptless: ['text: The address is on the card.'],
    print: ['text: The address is on the card.'],
  },
  {
    id: 'hidden-link-text',
    what: 'A hidden link',
    html: '<p><a href="/elsewhere" hidden data-lazy>Elsewhere</a></p>',
    scriptless: ['text: Elsewhere', 'link: /elsewhere Elsewhere'],
    print: ['text: Elsewhere', 'link: /elsewhere Elsewhere'],
  },
  {
    id: 'submit-label',
    what: 'A hidden submit button',
    html: '<form action="/"><p><button type="submit" hidden data-lazy>Send</button></p></form>',
    scriptless: ['text: Send', 'control: button:submit Send'],
    // Print lets every control go, a submit button too, but not its label.
    print: ['text: Send'],
  },
  {
    id: 'link-button-label',
    what: 'A link styled as a button',
    html: '<p><a href="/elsewhere" class="button" hidden data-lazy>Copy email</a></p>',
    scriptless: ['text: Copy email', 'link: /elsewhere Copy email'],
    print: ['text: Copy email', 'link: /elsewhere Copy email'],
  },
] as const;

/** Swiss's Back to the top, alone: a same-document skip link, which print hides. */
const SKIP_LINK = '<a href="#main" class="top" hidden data-lazy>Back to the top</a>';

/** Swiss's colophon cell: a short label, its skip link, and a button that submits nothing. */
const CONTROL_LABEL =
  '<p hidden data-lazy><b>This page</b> <a href="#main">Back to the top</a> <button type="button">Print as a résumé</button></p>';

/** What the skip-link and control-label rules must still count, as LABEL_GUARDS words it. */
const SKIP_GUARDS = [
  {
    id: 'fragment-link',
    what: 'A hidden link to a section of the page',
    html: '<a href="#section-x" hidden data-lazy>Section X</a><p id="section-x">Section X starts here.</p>',
    scriptless: ['link: #section-x Section X'],
    print: ['link: #section-x Section X'],
  },
  {
    id: 'own-words-and-button',
    what: 'A hidden paragraph with words of its own beside a button',
    html: '<p hidden data-lazy>The address is on the card below. <button type="button">Copy email</button></p>',
    scriptless: ['text: The address is on the card below. Copy email'],
    print: ['text: The address is on the card below. Copy email'],
  },
  {
    id: 'label-and-link',
    what: 'A short label and a real link',
    html: '<p hidden data-lazy><b>This page</b> <a href="/elsewhere">Elsewhere</a></p>',
    scriptless: ['text: This page Elsewhere', 'link: /elsewhere Elsewhere'],
    print: ['text: This page Elsewhere', 'link: /elsewhere Elsewhere'],
  },
] as const;

/**
 * HC's position status: a live status, role="status", whose words only live script sets, marked
 * data-script-only. The server renders it empty; the chunk sets its words (data-words, which
 * REVEAL writes in) as it reveals it.
 */
const SCRIPT_ONLY =
  '<p role="status" data-script-only hidden data-lazy data-words="Opening, 1 of 21"></p>';

/** The same status as an aria-live region, the other live status the mark counts on. */
const SCRIPT_ONLY_LIVE =
  '<p aria-live="polite" data-script-only hidden data-lazy data-words="Opening, 1 of 21"></p>';

/** What the script-only mark must still count, as LABEL_GUARDS words it. */
const SCRIPT_GUARDS = [
  {
    // The mark counts only on a live status (the lead, 6 Nov 2026): on an ordinary element it's
    // ignored, and the words its script sets are missing without it.
    id: 'script-only-ordinary',
    what: 'The same words, marked, on an ordinary element',
    html: '<p data-script-only hidden data-lazy data-words="Opening, 1 of 21"></p>',
    scriptless: ['text: Opening, 1 of 21'],
    print: ['text: Opening, 1 of 21'],
  },
  {
    id: 'script-only-live-off',
    what: 'The same words, marked, on an aria-live="off" element',
    html: '<p aria-live="off" data-script-only hidden data-lazy data-words="Opening, 1 of 21"></p>',
    scriptless: ['text: Opening, 1 of 21'],
    print: ['text: Opening, 1 of 21'],
  },
  // Not live as ARIA reads it (the coordinator, 7 Nov 2026, F2): an empty, upper-case "off" or
  // unknown aria-live is off, and an explicit aria-live="off" overrides a status's polite.
  ...(
    [
      ['script-only-live-empty', 'an aria-live=""', '<p aria-live=""'],
      ['script-only-live-upper-off', 'an aria-live="OFF"', '<p aria-live="OFF"'],
      ['script-only-live-bogus', 'an aria-live="bogus"', '<p aria-live="bogus"'],
      [
        'script-only-status-off',
        'a role="status" aria-live="off"',
        '<p role="status" aria-live="off"',
      ],
    ] as const
  ).map(([id, on, open]) => ({
    id,
    what: `The same words, marked, on ${on} element`,
    html: `${open} data-script-only hidden data-lazy data-words="Opening, 1 of 21"></p>`,
    scriptless: ['text: Opening, 1 of 21'],
    print: ['text: Opening, 1 of 21'],
  })),
  // The mark is what counts (the coordinator, 7 Nov 2026, F3): a live status, unmarked, and an
  // unmarked live region, still count their words; and so do a status inside a marked element
  // that isn't one, and a marked element inside a live region, since the mark and the liveness
  // are read on the one element.
  {
    id: 'unmarked-status',
    what: 'The same status, unmarked',
    html: '<p role="status" hidden data-lazy data-words="Opening, 1 of 21"></p>',
    scriptless: ['text: Opening, 1 of 21'],
    print: ['text: Opening, 1 of 21'],
  },
  {
    id: 'unmarked-live',
    what: 'The same live region, unmarked',
    html: '<p aria-live="polite" hidden data-lazy data-words="Opening, 1 of 21"></p>',
    scriptless: ['text: Opening, 1 of 21'],
    print: ['text: Opening, 1 of 21'],
  },
  {
    id: 'script-only-outer-mark',
    what: 'A status inside a marked element that is no status',
    html: '<div data-script-only><p role="status" hidden data-lazy data-words="Opening, 1 of 21"></p></div>',
    scriptless: ['text: Opening, 1 of 21'],
    print: ['text: Opening, 1 of 21'],
  },
  {
    id: 'script-only-inner-mark',
    what: 'A marked element, no status, inside a live region',
    html: '<div aria-live="polite"><p data-script-only hidden data-lazy data-words="Opening, 1 of 21"></p></div>',
    scriptless: ['text: Opening, 1 of 21'],
    print: ['text: Opening, 1 of 21'],
  },
  {
    id: 'script-only-link',
    what: 'A link inside a script-only status',
    html: '<div role="status" data-script-only hidden data-lazy data-html="<p>Opening, 1 of 21</p><a href=&quot;/elsewhere&quot;>Elsewhere</a>"></div>',
    scriptless: ['link: /elsewhere Elsewhere'],
    print: ['link: /elsewhere Elsewhere'],
  },
  {
    // Text only (the coordinator, 6 Nov 2026): a block holding a link is no script-only field, its
    // words included, whatever marks it.
    id: 'script-only-block-link',
    what: 'A script-only status whose words hold a link',
    html: '<div role="status" data-script-only hidden data-lazy data-html="<p>Read <a href=&quot;/elsewhere&quot;>Elsewhere</a></p>"></div>',
    scriptless: ['text: Read Elsewhere', 'link: /elsewhere Elsewhere'],
    print: ['text: Read Elsewhere', 'link: /elsewhere Elsewhere'],
  },
  {
    id: 'script-only-heading',
    what: 'A heading inside a script-only status',
    html: '<div role="status" data-script-only hidden data-lazy data-html="<h2>Opening</h2>"></div>',
    scriptless: ['heading: Opening'],
    print: ['heading: Opening'],
  },
  // Text only, whatever the kind (the coordinator, 7 Nov 2026, F4): a block holding an image, a
  // submit button or a focusable span inside a marked status still counts, words and all.
  {
    id: 'script-only-image',
    what: 'A script-only status whose words hold an image',
    html: '<div role="status" data-script-only hidden data-lazy data-html="<p>Map <img alt=&quot;Route map&quot; width=&quot;16&quot; height=&quot;16&quot; src=&quot;data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7&quot;></p>"></div>',
    scriptless: ['text: Map', 'image: Route map'],
    print: ['text: Map', 'image: Route map'],
  },
  {
    id: 'script-only-submit',
    what: 'A script-only status whose words hold a submit button',
    html: '<div role="status" data-script-only hidden data-lazy data-html="<form action=&quot;/&quot;><p>Saved. <button type=&quot;submit&quot;>Undo</button></p></form>"></div>',
    // Print counts no control, so the button is missing without JavaScript alone.
    scriptless: ['text: Saved. Undo', 'control: button:submit Undo'],
    print: ['text: Saved. Undo'],
  },
  {
    id: 'script-only-tabindex',
    what: 'A script-only status whose words hold a focusable span',
    html: '<div role="status" data-script-only hidden data-lazy data-html="<p>Step <span tabindex=&quot;0&quot;>two</span></p>"></div>',
    scriptless: ['text: Step two'],
    print: ['text: Step two'],
  },
  {
    id: 'script-only-control',
    what: 'A control inside a script-only status',
    html: '<div role="status" data-script-only hidden data-lazy data-html="<p>Where <input type=&quot;text&quot; aria-label=&quot;Where to&quot;></p>"></div>',
    // Print counts no control, so the control is missing without JavaScript alone.
    scriptless: ['text: Where', 'control: input Where to'],
    print: ['text: Where'],
  },
] as const;

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every finding is `check` missing exactly `fields` under one of the conditions, as missingUnder() words it. */
const missingFields = (check: string, under: Record<string, readonly string[]>) =>
  new RegExp(
    `^${check}: (?:${Object.entries(under)
      .map(
        ([condition, fields]) =>
          `present under ${escaped(condition)}: ${fields.length} field\\(s\\) missing, here (?:${fields.map(escaped).join('|')})`,
      )
      .join('|')})$`,
  );

/**
 * A page whose enhancement swaps a control once it mounts, as Aurora's sky
 * marks the page live and its plain Index link gives way to the capsule's
 * popover button: the plain link in `plain`, the live button in `live`, on
 * white, at 16px. The chunk (LAZY_CHUNK, 750 ms late) marks the root
 * data-live as it runs, and the stylesheet does the rest.
 */
const liveSwap = (title: string, plain: string, live: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>
body { margin: 0; background: #fff; color: #111; font: 16px/1.5 system-ui, sans-serif; }
main { padding: 1rem; }
.plain { color: ${plain}; }
.live { color: ${live}; background: #fff; border: 1px solid #111; font: inherit; }
:root:not([data-live]) .live, :root[data-live] .plain { display: none; }
</style></head><body><a href="#main">Skip to content</a><main id="main" tabindex="-1"><h1>${title}</h1><p>The page's own words, dark on white.</p><nav aria-label="Index"><a class="plain" href="#index">Index</a><button class="live" type="button">Index</button></nav><p id="index">The contents.</p></main><script>
addEventListener('load', () => setTimeout(() => {
  const chunk = document.createElement('script');
  chunk.src = '${LAZY_CHUNK}';
  document.head.append(chunk);
}));
</script></body></html>`;

/** The chunk liveSwap() loads: it marks the page live as it runs, as an enhancement's mount does. */
const GO_LIVE = { body: "document.documentElement.setAttribute('data-live', '');" };

/**
 * A row's main pass as run-cell.ts's runPass() reads it: the page loaded and
 * its enhancements in (loadForPass()), then audit(), its contrast rules'
 * violations and the sampler's findings, and the runner's if it never
 * enhanced or was read before it went live.
 */
const mainPassContrast = async (page: Page): Promise<Finding[]> => {
  const { enhanced } = await loadForPass(page, '/');
  const live = await page.evaluate(() => document.documentElement.hasAttribute('data-live'));
  return [
    ...(enhanced ? [] : [{ gate: 'runner', rule: 'enhanced', actual: STILL_ENHANCING }]),
    ...(live
      ? []
      : [{ gate: 'runner', rule: 'enhanced', actual: 'audited before the page went live' }]),
    ...(await rowContrast('default')(page)),
  ];
};

/**
 * A page that paints once, 1.5 s after load: `depth` requestAnimationFrame calls nested in each other
 * (1, a single one-shot; 2, the double rAF), then nothing, as a font-ready repaint that lands late.
 */
const lateFrames = (depth: number) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>One late repaint</title></head><body><main><h1>Painted once</h1><p id="painted">no</p></main>
<script>
  const paint = () => { document.getElementById('painted').textContent = 'yes'; };
  let left = ${depth};
  const step = () => { left -= 1; if (left > 0) requestAnimationFrame(step); else paint(); };
  addEventListener('load', () => setTimeout(() => requestAnimationFrame(step), 1500));
</script></body></html>`;

/** The touch condition alone on a page whose enhancement's chunk never comes. */
const touchInventory = async (page: Page) =>
  inventoryFindings(page, '/', await baseline(page), ['touch']);

/** axe's violations of `rule` alone: what the axe gate reports for it. */
const axeRule =
  (rule: string) =>
  async (page: Page): Promise<Finding[]> =>
    reached(await axeFor(page).analyze())
      .violations.filter((each) => each.id === rule)
      .flatMap((each) =>
        each.nodes.map((node) => ({ gate: 'axe', rule: each.id, actual: node.failureSummary })),
      );
const axeAll = async (page: Page): Promise<Finding[]> =>
  reached(await axeFor(page).analyze()).violations.map((each) => ({
    gate: 'axe',
    rule: each.id,
    actual: each.help,
  }));
const contrast = async (page: Page) =>
  incompleteContrastFindings(page, reached(await axeFor(page).analyze()));
/** The sampler with every element read on its own path, as one the batch path leaves to it is. */
const contrastAlone = async (page: Page) =>
  incompleteContrastFindings(page, reached(await axeFor(page).analyze()), false, { batch: false });
/**
 * Where scrollIntoViewIfNeeded(), the scroll the sampler's own path makes before it reads an
 * element, leaves words cut at a strip's end (contrast-scroll-into-view-edge.html): on a strip
 * that doesn't snap, the smallest scroll that shows them, their end on the strip's; on one that
 * snaps, mandatory, back on the first item with the words still cut. Any other is a finding, so a
 * Playwright or Chromium whose scroll into view centres or snaps to the item fails here, before
 * contrast-snap-peek.html's red can pass at the red unnoticed.
 */
const scrollIntoViewEdge = async (page: Page): Promise<Finding[]> => {
  const findings: Finding[] = [];
  const at = (strip: string, words: string) =>
    page.evaluate(
      ([strip, words]) => {
        const box = document.getElementById(strip)!;
        const own = box.getBoundingClientRect();
        const word = document.getElementById(words)!.getBoundingClientRect();
        return { scroll: box.scrollLeft, stripEnd: own.right, start: word.left, end: word.right };
      },
      [strip, words] as const,
    );
  await page.locator('#plain-words').scrollIntoViewIfNeeded();
  const plain = await at('plain', 'plain-words');
  if (Math.abs(plain.end - plain.stripEnd) > 1)
    findings.push({
      gate: 'contrast',
      rule: 'scroll-into-view',
      actual: `on a strip that doesn't snap, the words end at ${Math.round(plain.end)}, the strip at ${Math.round(plain.stripEnd)}: not the smallest scroll that shows them`,
    });
  await page.locator('#snapping-words').scrollIntoViewIfNeeded();
  await page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
  const snapping = await at('snapping', 'snapping-words');
  if (snapping.scroll > 1 || snapping.end <= snapping.stripEnd)
    findings.push({
      gate: 'contrast',
      rule: 'scroll-into-view',
      actual: `on a strip that snaps, it rests at ${Math.round(snapping.scroll)} with the words at ${Math.round(snapping.start)} to ${Math.round(snapping.end)}, the strip ending at ${Math.round(snapping.stripEnd)}: not back on the first item with them cut`,
    });
  return findings;
};

/** The item at the end of contrast-marquee.html's track, the one a case adds at its marker. */
const MARQUEE_EDGE_ITEM = '.belt > .item:nth-child(3)';
/**
 * The sampler on contrast-marquee.html's edge item, named to it as axe names a ticker's item it
 * leaves incomplete, and held to one more thing: the belt it held for its shots runs again, at its
 * own rate, once the call ends. One that doesn't adds a finding no case's reason matches. Whether
 * axe leaves the item incomplete is a race with the belt: only when its box sits over the toggle
 * as axe reads it, which axe's own clip to the track mostly hides. Named here, the sampler reads it
 * mid-crawl every time.
 */
const marqueeContrast = async (page: Page): Promise<Finding[]> => {
  const findings = await incompleteContrastFindings(page, {
    incomplete: [{ id: CONTRAST_RULE, nodes: [{ target: [MARQUEE_EDGE_ITEM] }] }],
  } as unknown as Parameters<typeof incompleteContrastFindings>[1]);
  const belt = await page.evaluate(async () => {
    const animation = document.querySelector('.belt')?.getAnimations()[0];
    if (!animation) return 'no animation on the belt';
    const before = Number(animation.currentTime);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const after = Number(animation.currentTime);
    return animation.playbackRate === 1 && animation.playState === 'running' && after > before
      ? null
      : `rate ${animation.playbackRate}, ${animation.playState}, ${before} ms to ${after} ms`;
  });
  return belt === null
    ? findings
    : [
        ...findings,
        {
          gate: 'contrast',
          rule: 'marquee-resumes',
          actual: `the belt isn't running again at its own rate once the sampler is done: ${belt}`,
        },
      ];
};

/** How many changes the sampler's watch of the page may hold at once (row25-quiet-rc2-hardening). */
const TURNS_BOUND = 1000;

/**
 * The sampler's findings, and a `contrast turns-bound` finding when its watch of the page's
 * changes (watchTurnsScript()) ever holds more than TURNS_BOUND at once, polled from the page
 * every 20 ms while it runs: a page that churns attributes every frame must not grow it without
 * bound (row25-quiet-rc2-hardening, part 3).
 */
const contrastTurnsBounded = async (page: Page): Promise<Finding[]> => {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__metaTurnsMost = 0;
    setInterval(() => {
      for (const name of Object.keys(w)) {
        if (!name.startsWith('__qualityTurns_')) continue;
        const state = w[name] as { records?: unknown[]; last?: Map<unknown, number> } | undefined;
        const held = Array.isArray(state?.records)
          ? state.records.length
          : state?.last instanceof Map
            ? state.last.size
            : 0;
        if (held > (w.__metaTurnsMost as number)) w.__metaTurnsMost = held;
      }
    }, 20);
  });
  const findings = await contrast(page);
  const most = await page.evaluate(
    () => (window as unknown as Record<string, number | undefined>).__metaTurnsMost ?? 0,
  );
  return most > TURNS_BOUND
    ? [
        ...findings,
        {
          gate: 'contrast',
          rule: 'turns-bound',
          actual: `the sampler's watch held ${most} changes at once, over ${TURNS_BOUND}`,
        },
      ]
    : findings;
};

/**
 * The sampler's findings, the batch path's, and a `contrast batch`
 * finding as well when the per-element path, run on the same page after
 * it, finds anything else, record for record (row 14's equivalence).
 */
const contrastBothWays = async (page: Page): Promise<Finding[]> => {
  const results = reached(await axeFor(page).analyze());
  const batched = await incompleteContrastFindings(page, results);
  const alone = await incompleteContrastFindings(page, results, false, { batch: false });
  const records = (each: readonly Finding[]) => each.map((finding) => JSON.stringify(finding));
  const [a, b] = [records(batched), records(alone)];
  return a.join('\n') === b.join('\n')
    ? batched
    : [
        ...batched,
        {
          gate: 'contrast',
          rule: 'batch',
          actual: `the batch path found ${a.join(' | ') || 'nothing'}, and each element on its own ${b.join(' | ') || 'nothing'}`,
        },
      ];
};

/** How many round trips to the page, and how many screenshots, the sampler may take for `elements` incomplete ones in one viewport. */
const tripsFor = (elements: number) => Math.ceil(elements / 2) + 20;

/**
 * The sampler's findings, and a `contrast round-trips` finding when it
 * takes more round trips to the page (evaluates, and a locator's
 * evaluates and scrolls), or more screenshots, than tripsFor() allows:
 * the per-element cost that ran Schematic's cells past their limit (row
 * 14), about fifteen round trips and three shots an element.
 */
const contrastTrips = async (page: Page): Promise<Finding[]> => {
  const results = reached(await axeFor(page).analyze());
  let trips = 0;
  let shots = 0;
  const counted = <T extends object>(target: T, calls: readonly string[]): T =>
    new Proxy(target, {
      get(of, name) {
        const value = Reflect.get(of, name, of) as unknown;
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          if (calls.includes(String(name))) trips++;
          if (name === 'screenshot') shots++;
          const out = (value as (...a: unknown[]) => unknown).apply(of, args);
          // A locator's first() is a locator too.
          return name === 'locator' || name === 'first'
            ? counted(out as object, ['evaluate', 'scrollIntoViewIfNeeded'])
            : out;
        };
      },
    });
  const findings = await incompleteContrastFindings(counted(page, ['evaluate']), results);
  const elements = results.incomplete
    .filter((rule) => rule.id === CONTRAST_RULE)
    .reduce((sum, rule) => sum + rule.nodes.length, 0);
  const over = [
    ...(trips > tripsFor(elements) ? [`${trips} round trips to the page`] : []),
    ...(shots > tripsFor(elements) ? [`${shots} screenshots`] : []),
  ];
  return over.length === 0
    ? findings
    : [
        ...findings,
        {
          gate: 'contrast',
          rule: 'round-trips',
          actual: `${over.join(' and ')} for ${elements} elements in one viewport, over ${tripsFor(elements)}`,
        },
      ];
};

/** `count` short texts on a near-white gradient, in one 1440x900 viewport, far apart. */
const manyTexts = (count: number) =>
  built(
    'Many texts on a gradient',
    'main { display: grid; grid-template-columns: repeat(5, 1fr); gap: 24px 48px; } p { margin: 0; font: 16px/1.5 Arial, sans-serif; color: #444; background: linear-gradient(90deg, #fff, #fafafa); }',
    Array.from({ length: count }, (_, at) => `<p>Text number ${at + 1}.</p>`).join(''),
  );

/** `count` faint texts, #bbb, about 1.9:1, on the same gradient, in one viewport, far apart. */
const manyFaintTexts = (count: number) =>
  built(
    'Many faint texts on a gradient',
    'main { display: grid; grid-template-columns: repeat(5, 1fr); gap: 24px 48px; } p { margin: 0; font: 16px/1.5 Arial, sans-serif; color: #bbb; background: linear-gradient(90deg, #fff, #fafafa); }',
    Array.from({ length: count }, (_, at) => `<p>Faint text ${at + 1}.</p>`).join(''),
  );

/**
 * The sampler, every screenshot that takes in more than the last text's own box (the batch
 * path's union, cutShots()) given a one-pixel column of that text's ink down the middle of its
 * line, the same in each of a batch's three shots, as the CI Linux union of one batch kept a
 * glyph's subpixel fringe its member's own shots never showed. The last text, so the camera's
 * check of the first member of each sub-pixel way against its own shot doesn't meet it. Its own
 * path's shots are left as they are.
 */
const contrastUnionStale = async (page: Page): Promise<Finding[]> => {
  const results = reached(await axeFor(page).analyze());
  const shoot = page.screenshot.bind(page);
  const stale = new Proxy(page, {
    get(of, name) {
      const value = Reflect.get(of, name, of) as unknown;
      if (name !== 'screenshot') return typeof value === 'function' ? value.bind(of) : value;
      return async (options: Parameters<Page['screenshot']>[0] = {}) => {
        const shot = await shoot(options);
        const clip = options.clip;
        if (!clip) return shot;
        const at = await of.evaluate(() => {
          const texts = [...document.querySelectorAll('main p')];
          const last = texts[texts.length - 1]!;
          const box = last.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(last);
          const line = range.getBoundingClientRect();
          const ink = (getComputedStyle(last).color.match(/[\d.]+/g) ?? []).map(Number);
          return {
            box: { width: box.width, height: box.height },
            x: Math.floor(line.left + line.width / 2),
            top: Math.ceil(line.top),
            bottom: Math.floor(line.bottom),
            ink,
          };
        });
        const own = clip.width <= at.box.width + 2 && clip.height <= at.box.height + 2;
        if (own || at.x < clip.x || at.x >= clip.x + clip.width) return shot;
        const image = decodePng(shot);
        const x = at.x - Math.round(clip.x);
        for (let y = at.top; y < at.bottom; y++) {
          const row = y - Math.round(clip.y);
          if (row < 0 || row >= image.height) continue;
          const i = (row * image.width + x) * 4;
          [image.data[i], image.data[i + 1], image.data[i + 2]] = [
            at.ink[0]!,
            at.ink[1]!,
            at.ink[2]!,
          ];
        }
        return Buffer.from(encodePng(image));
      };
    },
  });
  return incompleteContrastFindings(stale, results);
};

/** The most batch findings one sampler call confirms on their own path (contrast.ts). */
const CONFIRMED_AT_MOST = 20;

/**
 * The sampler's findings, and a `contrast confirmed` finding unless exactly as many elements
 * were read on their own path (a locator's scroll into view, which only that path takes) as the
 * batch path found failing, up to CONFIRMED_AT_MOST: a finding the batch path reads is its own
 * path's to confirm, and past that many the batch path's own read stands.
 */
const contrastConfirmed = async (page: Page): Promise<Finding[]> => {
  const results = reached(await axeFor(page).analyze());
  let own = 0;
  const counted = <T extends object>(target: T): T =>
    new Proxy(target, {
      get(of, name) {
        const value = Reflect.get(of, name, of) as unknown;
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          if (name === 'scrollIntoViewIfNeeded') own++;
          const out = (value as (...a: unknown[]) => unknown).apply(of, args);
          return name === 'locator' || name === 'first' ? counted(out as object) : out;
        };
      },
    });
  const findings = await incompleteContrastFindings(counted(page), results);
  const want = Math.min(findings.length, CONFIRMED_AT_MOST);
  return own === want
    ? findings
    : [
        ...findings,
        {
          gate: 'contrast',
          rule: 'confirmed',
          actual: `${own} element(s) read on their own path, where the batch path's ${findings.length} finding(s) want ${want}`,
        },
      ];
};

/**
 * A row's axe pass and its sampler, as run-cell.ts's audit() runs them on
 * `rowId`: the contrast rules' violations, color-contrast-enhanced's among
 * them where the page renders high contrast, and the incomplete items
 * resampled.
 */
const rowContrast =
  (rowId: string) =>
  async (page: Page): Promise<Finding[]> => {
    const row = PREFERENCE_ROWS.find((each) => each.id === rowId)!;
    const { results, contrast: resampled } = await audit(page, row);
    reached(results);
    const axe = results.violations
      .filter((rule) => rule.id === CONTRAST_RULE || rule.id === ENHANCED_CONTRAST_RULE)
      .flatMap((rule) =>
        rule.nodes.map((node) => ({
          gate: 'axe',
          rule: rule.id,
          actual: node.failureSummary ?? rule.help,
        })),
      );
    return [...axe, ...resampled];
  };

/**
 * 16px text at `color` on white, and over a near-white gradient that axe
 * leaves to the sampler, inside a presentation boundary rendering `mode`.
 * #696969 on white is 5.49:1, past AA's 4.5 and short of high contrast's
 * 7; #545454 is 7.57:1.
 */
const modeText = (
  title: string,
  color: string,
  mode: string,
  over: 'solid' | 'gradient' | 'both',
) =>
  built(
    title,
    `.on { color: ${color}; background: #fff; } .over { color: ${color}; background-image: linear-gradient(#fff, #fefefe); } p { font-size: 16px; font-weight: 400; }`,
    `<div data-appearance-boundary="document" data-display-mode="${mode}" data-contrast="no-preference">${
      over === 'gradient' ? '' : '<p class="on">Text on a solid surface.</p>'
    }${over === 'solid' ? '' : '<p class="over">Text over a gradient.</p>'}</div>`,
  );

const REDUCED: BrowserContextOptions = { reducedMotion: 'reduce' };

/** A page of `body`, built here for the cases that need many of one thing. */
const built = (title: string, style: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>:focus-visible { outline: 2px solid #000; outline-offset: 2px; } ${style}</style></head><body><main><h1>${title}</h1>${body}</main></body></html>`;

/** More :hover subjects than the check takes, the one that reveals content last in the page. */
const MANY_HOVERS = built(
  'Many hover rules',
  `${Array.from({ length: 45 }, (_, i) => `.h${i}:hover { color: #000; }`).join(' ')} .card .more { display: none; } .card:hover .more { display: block; }`,
  `${Array.from({ length: 45 }, (_, i) => `<p class="h${i}">Item ${i}</p>`).join('')}<div class="card"><a href="#card">A card</a><p class="more">Only a pointer finds this.</p></div>`,
);

/** Sixty links under one :hover rule that styles only the link: one hover stands for them all. */
const MANY_LINKS = built(
  'Many links',
  'a:hover { color: #000; }',
  Array.from({ length: 60 }, (_, i) => `<p><a href="#l${i}">Link ${i}</a></p>`).join(''),
);

/**
 * A nav of three links across its width, each naming what it holds above it on hover or on focus,
 * the nav quieting the others while one is hovered: hovered at its centre, the middle link's shows,
 * and focusing that link shows the same.
 */
const NAV_REVEALS = built(
  'A nav of reveals',
  'nav { margin-block-start: 6rem; } nav ol { display: grid; grid-template-columns: repeat(3, 1fr); margin: 0; padding: 0; list-style: none; } nav li { position: relative; } nav a { display: block; padding: 1rem; } nav:hover li:not(:hover) { opacity: 0.45; } .holds { position: absolute; inset-block-end: 100%; visibility: hidden; } nav a:is(:hover, :focus-visible) .holds { visibility: visible; }',
  '<nav aria-label="Chapters"><ol><li><a href="#one">One<span class="holds">What one holds</span></a></li><li><a href="#two">Two<span class="holds">What two holds</span></a></li><li><a href="#three">Three<span class="holds">What three holds</span></a></li></ol></nav>',
);

/**
 * The same nav, its links naming what they hold on hover alone: hovered at its centre, the middle
 * link's words show, and focusing that link shows nothing, so the check still finds the gap.
 */
const NAV_HOVER_ONLY = built(
  'A nav of hover-only reveals',
  'nav { margin-block-start: 6rem; } nav ol { display: grid; grid-template-columns: repeat(3, 1fr); margin: 0; padding: 0; list-style: none; } nav li { position: relative; } nav a { display: block; padding: 1rem; } nav:hover li:not(:hover) { opacity: 0.45; } .holds { position: absolute; inset-block-end: 100%; visibility: hidden; } nav a:hover .holds { visibility: visible; }',
  '<nav aria-label="Chapters"><ol><li><a href="#one">One<span class="holds">What one holds</span></a></li><li><a href="#two">Two<span class="holds">What two holds</span></a></li><li><a href="#three">Three<span class="holds">What three holds</span></a></li></ol></nav>',
);

/**
 * A page with a link before and after a sandboxed frame of `links` links, as
 * Demo Studio's Content task frames the sample: opaque, scripts alone. With
 * `trap`, the frame's document keeps Tab on its first link.
 */
function framedPage(links: number, trap = false): string {
  const inner = `<!doctype html><html lang='en'><body>${Array.from(
    { length: links },
    (_, i) => `<p><a href='#f${i}'>Framed ${i}</a></p>`,
  ).join('')}${
    trap
      ? "<script>document.addEventListener('keydown', (event) => { if (event.key === 'Tab') { event.preventDefault(); document.querySelector('a').focus(); } });</script>"
      : ''
  }</body></html>`;
  const srcdoc = inner.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  return built(
    'A page with a frame',
    'iframe { display: block; width: 40rem; height: 20rem; }',
    `<p><a href="#before" id="before">Before</a></p><iframe title="Framed" sandbox="allow-scripts" srcdoc="${srcdoc}"></iframe><p><a href="#after" id="after">After</a></p>`,
  );
}
const FRAMED_MANY = framedPage(60);
const FRAMED_TRAP = framedPage(3, true);
/** The keyboard walk, with the focus check, as a framed surface's cells run it. */
const framedWalk = (page: Page) => keyboardFindings(page, { focus: true, framed: true });
/**
 * The framed walk under a ceiling a little past the frame's own bound: its
 * page takes two presses to reach the frame and FRAME_PRESSES + 1 inside it,
 * so a walk that lost that bound stops here with another reason, and fails
 * its case at once rather than running on.
 */
const FRAMED_TRAP_CEILING = FRAME_PRESSES + 50;
const framedTrapWalk = (page: Page) =>
  keyboardFindings(page, { focus: true, framed: true, pressCeiling: FRAMED_TRAP_CEILING });
/** The keyboard walk alone, as a cell without the flag runs it. */
const unframedWalk = (page: Page) => keyboardFindings(page);

/** More controls that toggle something than the overlay check takes. */
const MANY_TRIGGERS = built(
  'Many toggles',
  '',
  Array.from(
    { length: 21 },
    (_, i) =>
      `<button type="button" aria-expanded="false" onclick="this.setAttribute('aria-expanded', String(this.getAttribute('aria-expanded') !== 'true'))">Toggle ${i}</button>`,
  ).join(''),
);

/**
 * Forty-five light bands axe can't judge, and a dark one last: no cap stops the resampling
 * before it. The last band is darkest at its start, under its words, where the sampler looks.
 */
const MANY_BANDS = built(
  'Many bands',
  'body { font: 16px/1.5 system-ui, sans-serif; background: #fff; } .ok { background: linear-gradient(90deg, #fff, #ddd); color: #111; } .bad { background: linear-gradient(90deg, #8a8a8a, #fff); color: #6a6a6a; }',
  `${Array.from({ length: 45 }, (_, i) => `<p class="ok">Readable band ${i}.</p>`).join('')}<p class="bad">The last band fades into its text.</p>`,
);
/** A known-good fixture's page, with `marker` (an HTML comment in it) replaced by `html`. */
const withFixture = (file: string, marker: string, html: string) => {
  const page = readFileSync(path.join(FIXTURES, file), 'utf8');
  if (!page.includes(marker)) throw new Error(`${file} has no ${marker}`);
  return page.replace(marker, html);
};

/** The walk's findings, each naming its stop, so a case can say which control Tab skipped. */
const keyboardAt = async (page: Page): Promise<Finding[]> =>
  (await keyboardFindings(page)).map((each) => ({
    ...each,
    actual: `${each.actual ?? ''} (${each.path ?? ''})`,
  }));

/** keyboard-folded.html with a script that moves focus past the fold's own summary. */
const SUMMARY_SKIPPED = withFixture(
  'keyboard-folded.html',
  '<!-- skip -->',
  "<script>document.getElementById('record-summary').addEventListener('focus', () => document.getElementById('last').focus());</script>",
);

/** keyboard-late-bar.html with a script that moves focus past the link the bar shows at the top. */
const LATE_BAR_SKIPPED = withFixture(
  'keyboard-late-bar.html',
  '<!-- skip -->',
  "<script>document.getElementById('to-one').addEventListener('focus', () => document.getElementById('in-one').focus());</script>",
);
/**
 * The walk on a page an earlier check left at its end and puts back at its top in the same task the
 * walk lists its controls in, so a list taken with no wait is taken before the frame that follows
 * the scroll, however fast the runner is, and Tab comes after it.
 */
const keyboardPutBack = async (page: Page): Promise<Finding[]> => {
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await frames(page, 50);
  const evaluate = page.evaluate.bind(page) as (...given: unknown[]) => Promise<unknown>;
  let listed = false;
  page.evaluate = (async (...given: unknown[]) => {
    if (listed || typeof given[0] !== 'string' || !given[0].includes('"kind":"tabbables"'))
      return evaluate(...given);
    listed = true;
    const list = await evaluate(`(scrollTo(0, 0), ${given[0]})`);
    await frames(page, 50);
    return list;
  }) as typeof page.evaluate;
  return keyboardAt(page);
};

/**
 * A link a stuck header covers as it takes focus, which the page's own script then brings down, in
 * five frames from 200 ms on, to rest with its top at `to`: clear of the header's 120px, or not.
 */
const glidesClear = (to: number) =>
  built(
    'A link that comes out from under a header',
    'body { margin: 0; } header { position: fixed; inset: 0 0 auto; z-index: 1; height: 120px; background: #222; } main { padding-top: 400px; } #under { position: absolute; top: 40px; left: 48px; color: #222; }',
    `<p><a href="#first">A link in the clear</a></p><a id="under" href="#under">A link under it</a><header></header>
  <script>document.getElementById('under').addEventListener('focus', ({ target }) => { let step = 0; const glide = () => { target.style.top = 40 + ((${to} - 40) * ++step) / 5 + 'px'; if (step < 5) requestAnimationFrame(glide); }; setTimeout(glide, 200); }, { once: true });</script>`,
  );
/**
 * A link a band of the page covers as it takes focus, the band 85% opaque, so the check reads the
 * pixels under it. Half a second on, the page either moves focus to the link after it and scrolls
 * the band 80px up off the link's place (`moves`), or takes the band away and sets the link swaying
 * for good (`sways`): the read after the wait is of another stop's box, or of a page still moving.
 */
const LEFT_UNDER = (then: 'moves' | 'sways') =>
  built(
    'A link a band covers as it takes focus',
    'body { margin: 0; } main { height: 3000px; } .band { position: absolute; inset: 280px 0 auto; height: 80px; background: rgb(34 34 34 / 0.85); } #under { position: absolute; top: 300px; left: 48px; color: #222; } #after { position: absolute; top: 600px; left: 48px; color: #222; }',
    `<a id="under" href="#under">A link under the band</a><a id="after" href="#after">The link after it</a><div class="band"></div>
  <script>document.getElementById('under').addEventListener('focus', ({ target }) => setTimeout(() => {
    ${
      then === 'moves'
        ? "scrollBy(0, 80); document.getElementById('after').focus({ preventScroll: true });"
        : "document.querySelector('.band').remove(); let at = 0; const step = () => { at = (at + 1) % 120; target.style.translate = (at < 60 ? at : 120 - at) + 'px'; requestAnimationFrame(step); }; step();"
    }
  }, 500), { once: true });</script>`,
  );
/** A link under a grain at 3%, whose own stripes run for half a second once it takes focus. */
const GRAIN_OVER_MOTION = built(
  'A link whose stripes run',
  'a { display: inline-block; padding: 24px 48px; color: #222; background: repeating-linear-gradient(90deg, #fff 0 24px, #999 24px 48px); } .grain { position: fixed; inset: 0; pointer-events: none; opacity: 0.03; background: #000; }',
  `<p><a id="striped" href="#striped">A striped link</a></p><div class="grain"></div>
  <script>document.getElementById('striped').addEventListener('focus', ({ target }) => { const end = performance.now() + 500; let at = 0; const run = () => { target.style.backgroundPositionX = (at += 7) + 'px'; if (performance.now() < end) requestAnimationFrame(run); }; run(); }, { once: true });</script>`,
);

/**
 * A control whose dialog the page opens when `come()` is called, once the control has been asked:
 * `at` what it does in that task, and `later` what follows two frames on. Escape closes it, and
 * focus goes back, unless `stays`; Tab stays on its one control.
 */
const comingDialog = (title: string, at: string, later: string, stays = false) =>
  built(
    title,
    '[role=dialog] { border: 1px solid #222; padding: 12px; background: #fff; }',
    `<p><button type="button" id="open" aria-haspopup="dialog" aria-expanded="false">Open it</button></p>
  <div role="dialog" aria-label="A dialog" id="dialog" hidden><button type="button" id="inside">Inside</button></div>
  <script>
    const [opener, dialog, inside] = ['open', 'dialog', 'inside'].map((id) => document.getElementById(id));
    const say = (open) => opener.setAttribute('aria-expanded', String(open));
    let asked = false;
    opener.addEventListener('click', () => { asked = dialog.hidden; });
    globalThis.come = () => {
      if (!asked) return;
      asked = false;
      ${at}
      requestAnimationFrame(() => requestAnimationFrame(() => { ${later} }));
    };
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') event.preventDefault();
      if (${String(stays)} || event.key !== 'Escape') return;
      dialog.hidden = true;
      say(false);
      opener.focus();
    });
  </script>`,
  );
/** Its dialog shows, and focus goes in two frames later. */
const LATE_FOCUS = comingDialog(
  'A dialog whose focus follows it',
  'dialog.hidden = false; say(true);',
  'inside.focus();',
);
/** Its control says it's open, and the dialog, which Escape doesn't close, shows two frames later. */
const LATE_DIALOG = comingDialog(
  'A dialog that follows its control',
  'say(true);',
  'dialog.hidden = false; inside.focus();',
  true,
);
/** The overlay check, with the dialog coming in the same task that looks for one. */
const overlaysAsTheyCome = (page: Page): Promise<Finding[]> => {
  const evaluate = page.evaluate.bind(page) as (...given: unknown[]) => Promise<unknown>;
  page.evaluate = (async (...given: unknown[]) =>
    typeof given[0] === 'string' && given[0].includes('"kind":"overlays"')
      ? evaluate(`(globalThis.come(), ${given[0]})`)
      : evaluate(...given)) as typeof page.evaluate;
  return overlays(page);
};

/** A page that starts its 200 ms animation again each time it ends. */
const RESTARTED_ENTRANCE = built(
  'An entrance that starts again',
  '',
  `<p id="again">A paragraph that fades in, again and again.</p>
  <script>const again = document.getElementById('again'); const enter = () => { again.animate({ opacity: [0, 1] }, 200).onfinish = enter; }; enter();</script>`,
);

/** A paragraph that fades in over 200 ms, on a page where no animation's finished promise settles. */
const UNSETTLED_ENTRANCE = built(
  'An entrance that ends unannounced',
  '',
  `<script>Object.defineProperty(Animation.prototype, 'finished', { get: () => new Promise(() => {}) });</script>
  <p id="once">A paragraph that fades in once.</p>
  <script>document.getElementById('once').animate({ opacity: [0, 1] }, 200);</script>`,
);

/** A surface of `fill` below the fold, which the scroll that brings it into view sets gliding 60px. */
const arrivingSurface = (fill: string) =>
  built(
    'A surface that arrives',
    `body { margin: 0; background: #345; } main { padding: 1600px 48px; } [data-ui-slot='surface'] { width: 400px; height: 200px; background: ${fill}; transform: translateY(60px); }`,
    `<section data-ui-slot="surface"><h2>A surface</h2></section>
  <script>addEventListener('scroll', () => { const surface = document.querySelector('[data-ui-slot=surface]'); let left = 60; const glide = () => { surface.style.transform = 'translateY(' + (left -= 6) + 'px)'; if (left > 0) requestAnimationFrame(glide); }; glide(); }, { once: true });</script>`,
  );

/**
 * A paragraph below the fold, and a fixed panel that shows `when` the page is at its top or away
 * from it, as a frame after each scroll finds it, from 48px down by `height`.
 */
const scrolledPanel = (title: string, when: 'top' | 'away', height: string) =>
  built(
    title,
    `body { margin: 0; font: 16px/24px Arial, sans-serif; } h1 { margin: 0; font-size: 16px; line-height: 24px; } .band { margin: 1600px 0; inline-size: 20ch; background: linear-gradient(90deg, #fff, #f6f6f6); color: #222; } .panel { position: fixed; inset: 48px 0 auto; block-size: ${height}; background: #222; }`,
    `<p class="band">A paragraph three lines long, below the fold, which is read once it shows.</p><div class="panel"${when === 'away' ? ' hidden' : ''}></div>
  <script>const panel = document.querySelector('.panel'); addEventListener('scroll', () => requestAnimationFrame(() => { panel.hidden = (scrollY > 10) !== ${String(when === 'away')}; }));</script>`,
  );
/** It covers the viewport at the top, with no room beside it, and goes with the scroll. */
const PANEL_GOES = scrolledPanel('A panel that goes with the scroll', 'top', '90vh');
/** It comes with the scroll, over the middle of the viewport, with room under it. */
const PANEL_COMES = scrolledPanel('A panel that comes with the scroll', 'away', '60vh');
/**
 * A paragraph below the fold, on a page that notes, each frame, where the frame before it stood,
 * and the furthest down a frame has stood.
 */
const NOTES_SCROLL = built(
  'A page that notes its scroll',
  '.band { margin: 1600px 0; background: linear-gradient(90deg, #fff, #f6f6f6); color: #222; }',
  '<p class="band">A paragraph below the fold.</p><script>let last = 0; globalThis.noted = 0; globalThis.furthest = 0; const note = () => { globalThis.noted = last; globalThis.furthest = Math.max(globalThis.furthest, last); last = scrollY; requestAnimationFrame(note); }; note();</script>',
);
/**
 * The sampler, `check`, with a finding when it hands the page back before the page has painted
 * where it put it, and one when no frame it painted had the paragraph in view: a sampler that
 * never scrolls leaves the page at its top, where it painted, so the hand-back alone proves
 * nothing (Sourcery on #331, item (e) after 1.0.2).
 */
const handedBackPainted =
  (check: (page: Page) => Promise<Finding[]>) =>
  async (page: Page): Promise<Finding[]> => {
    const findings = await check(page);
    const { at, noted, furthest, top } = await page.evaluate(() => ({
      at: scrollY,
      noted: (globalThis as unknown as { noted: number }).noted,
      furthest: (globalThis as unknown as { furthest: number }).furthest,
      // How far down the page must stand for the paragraph's top to be in view.
      top: document.querySelector('.band')!.getBoundingClientRect().top + scrollY - innerHeight,
    }));
    return [
      ...findings,
      ...(at === noted
        ? []
        : [{ gate: 'meta', rule: 'unpainted', actual: `at ${at}, painted at ${noted}` }]),
      ...(furthest > top
        ? []
        : [
            {
              gate: 'meta',
              rule: 'unscrolled',
              actual: `no frame was painted with the paragraph in view: the furthest stood at ${furthest}, and it shows past ${Math.round(top)}`,
            },
          ]),
    ];
  };

/** contrast-stuck.html with text at 1.00:1 that nothing covers. */
const STUCK_FAINT = withFixture(
  'contrast-stuck.html',
  '<!-- faint -->',
  '<p class="faint">Text at 1.00:1 that nothing covers.</p>',
);

/** contrast-halo.html with a plate whose star, in its name's color, touches the name's last letter. */
const HALO_CROWDED = withFixture(
  'contrast-halo.html',
  '<!-- crowd -->',
  '<p class="plate">Ceres<span class="star" aria-hidden="true"></span></p>',
);

/** contrast-halo.html with a plate whose name is faint, #bbb, and nothing else in its box. */
const HALO_FAINT = withFixture(
  'contrast-halo.html',
  '<!-- faint -->',
  '<p class="plate faint">Eris</p>',
);

/** contrast-animated.html with text over a gradient that pulses for good. */
const ARRIVAL_PULSING = withFixture(
  'contrast-animated.html',
  '<!-- infinite -->',
  '<p class="band pulse">Text over a gradient that pulses for good.</p>',
);

/** contrast-marquee.html with a readable item straddling the end of the track that clips the belt. */
const MARQUEE_EDGE = withFixture(
  'contrast-marquee.html',
  '<!-- edge -->',
  '<p class="item">Third item, at the end of the track</p>',
);

/** contrast-marquee.html with a faint item straddling the end of the track that clips the belt. */
const MARQUEE_EDGE_FAINT = withFixture(
  'contrast-marquee.html',
  '<!-- edge -->',
  '<p class="item faint">Third item, at the end of the track</p>',
);

/** contrast-animated.html with a figure a scroll-driven animation slides in as it comes into view. */
const ARRIVAL_SCROLL_DRIVEN = withFixture(
  'contrast-animated.html',
  '<!-- scroll-driven -->',
  '<figure class="arrives later"><p class="band">Text whose figure slides in as it scrolls into view.</p></figure>',
);

/**
 * The sampler on ARRIVAL_SCROLL_DRIVEN, held to two more things (row25-quiet-rc2-hardening,
 * part 2a). Its own pins, the style writes stillnessScript() and releaseScript() make on the
 * figure, are never the page's changes: the page never writes the figure's attributes, so the
 * sampler's watch must never hold it, polled every 10 ms while it runs. And a page change still
 * pending when the sampler writes its own is kept, as the watch's observer would have delivered
 * it: in one task, under a watch of its own, the page sets an attribute on the figure's parent,
 * then a pin's write is made the way the sampler makes it; the parent must be held, the figure not.
 * Each that fails adds a finding no case's reason matches.
 */
const ownPinStill = async (page: Page): Promise<Finding[]> => {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    const figure = document.querySelector('figure.arrives')!;
    w.__metaPinHeld = false;
    setInterval(() => {
      for (const name of Object.keys(w)) {
        if (!name.startsWith('__qualityTurns_')) continue;
        const state = w[name] as
          { records?: { target: Node }[]; last?: Map<Node, number> } | undefined;
        const held = Array.isArray(state?.records)
          ? state.records.some((record) => record.target === figure)
          : state?.last instanceof Map && state.last.has(figure);
        if (held) w.__metaPinHeld = true;
      }
    }, 10);
  });
  const findings = await contrast(page);
  const meta: Finding[] = [];
  if (await page.evaluate(() => (window as unknown as Record<string, boolean>).__metaPinHeld))
    meta.push({
      gate: 'contrast',
      rule: 'own-pin',
      actual: "the sampler's watch held the figure, which only its own pins wrote",
    });
  await page.evaluate(watchTurnsScript, { key: 'metapin', own: '^data-quality-' });
  const kept = await page.evaluate(async () => {
    const w = window as unknown as Record<string, unknown>;
    const figure = document.querySelector('figure.arrives') as HTMLElement;
    const parent = figure.parentElement!;
    const own = w.__qualityTurnsOwn_metapin as { take: () => void; drop: () => void } | undefined;
    parent.setAttribute('data-meta-beat', 'on');
    own?.take();
    figure.style.setProperty('translate', '0px', 'important');
    own?.drop();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const state = w.__qualityTurns_metapin as { last?: Map<Node, number> } | undefined;
    return {
      parent: state?.last instanceof Map && state.last.has(parent),
      figure: state?.last instanceof Map && state.last.has(figure),
    };
  });
  if (!kept.parent)
    meta.push({
      gate: 'contrast',
      rule: 'own-pin',
      actual: "a page change pending at the sampler's own write wasn't kept",
    });
  if (kept.figure)
    meta.push({
      gate: 'contrast',
      rule: 'own-pin',
      actual: "the sampler's own write, made through its watch's own-write guard, was held",
    });
  return [...findings, ...meta];
};

/** contrast-animated.html with a block whose outline and --x pulse for good, beside a spinning sibling. */
const ARRIVAL_UNRELATED = withFixture(
  'contrast-animated.html',
  '<!-- unrelated -->',
  '<div class="glow"><p class="band">Text in a block whose outline pulses for good.</p><span class="spinner" aria-hidden="true"></span></div>',
);

/** contrast-animated.html with faint text whose figure, `figure`, rests part-way through a scroll-driven slide. */
const RESTING_FIGURE =
  '<figure class="rests later"><p class="ramp">Faint text whose figure rests part-way in.</p></figure>';
const ARRIVAL_RESTING = withFixture('contrast-animated.html', '<!-- resting -->', RESTING_FIGURE);

/**
 * The contrast sampler on ARRIVAL_RESTING, held to three more things: the
 * figure's style attribute is as it was, byte for byte, once the sampler is
 * done, absent when it had none, and its own when it had one; its scroll-driven animation is still attached and follows the
 * scroll; and the ratio is exactly the one its static twin reads, the same
 * page with the figure's resting transform written plainly and no
 * animation. Each that fails adds a finding no case's reason matches.
 */
const restingContrast = async (page: Page): Promise<Finding[]> => {
  const figure = 'figure.rests';
  const style = () =>
    page.evaluate((selector) => document.querySelector(selector)!.getAttribute('style'), figure);
  const meta: Finding[] = [];
  const restored = (before: string | null, after: string | null) => {
    if (after !== before) {
      meta.push({
        gate: 'meta',
        rule: 'restore',
        actual: `its style attribute reads ${JSON.stringify(after)}, not ${JSON.stringify(before)}`,
      });
    }
  };
  // With no style attribute, then with one of its own, oddly spaced, in a fresh load.
  const before = await style();
  const findings = await contrast(page);
  restored(before, await style());
  await page.reload({ waitUntil: 'load' });
  const own = '--seed:1 ;  outline: 0px  solid transparent';
  await page.evaluate(
    ([selector, value]) => document.querySelector(selector)!.setAttribute('style', value),
    [figure, own] as const,
  );
  await frames(page);
  await contrast(page);
  restored(own, await style());
  // At rest in view, as the sampler had it, then scrolled back a little: its progress must move.
  await page.locator(`${figure} p`).scrollIntoViewIfNeeded();
  await frames(page, 200);
  const rest = await page.evaluate(async (selector) => {
    const el = document.querySelector(selector)!;
    const animation = el.getAnimations()[0];
    const progress = () => animation?.effect?.getComputedTiming().progress ?? null;
    const at = progress();
    const transform = getComputedStyle(el).transform;
    scrollBy({ top: -120, behavior: 'instant' });
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    return { attached: animation !== undefined, at, moved: progress(), transform };
  }, figure);
  if (!rest.attached || rest.at === rest.moved) {
    meta.push({
      gate: 'meta',
      rule: 'tracking',
      actual: rest.attached
        ? `its progress held at ${rest.at} as the page scrolled`
        : 'its animation is gone',
    });
  }
  await page.setContent(
    withFixture(
      'contrast-animated.html',
      '<!-- resting -->',
      RESTING_FIGURE.replace(
        'class="rests later"',
        `class="later" style="transform: ${rest.transform}"`,
      ),
    ),
  );
  await frames(page);
  const twin = await contrast(page);
  const said = (each: readonly Finding[]) => JSON.stringify(each.map((one) => one.actual));
  if (said(findings) !== said(twin)) {
    meta.push({
      gate: 'meta',
      rule: 'twin',
      actual: `it read ${said(findings)}, and its static twin, at ${rest.transform}, ${said(twin)}`,
    });
  }
  return [...findings, ...meta];
};

/** Text a fixed header covers on a page too short to scroll it out from under. */
const STUCK_FOR_GOOD = built(
  'Under a fixed header',
  'body { margin: 0; font: 16px/1.5 Arial, sans-serif; } header { position: fixed; inset: 0 0 auto; height: 14rem; background: #222; } .band { background: linear-gradient(90deg, #fff, #f6f6f6); color: #222; }',
  '<header></header><p class="band">A paragraph the fixed header always covers.</p>',
);

/** Row 152's plants: a page too short to scroll, line boxes 24 px tall, a 20ch measure, a fixed bar. */
const COVER_STYLE =
  'body { margin: 0; font: 16px/24px Arial, sans-serif; } main { padding: 0; } h1 { margin: 0; font-size: 16px; line-height: 24px; } .band { margin: 0; inline-size: 20ch; background: linear-gradient(90deg, #fff, #f6f6f6); color: #222; } .bar { position: fixed; background: #222; }';

/** A fixed bar over a paragraph's first line (the header's 40 px reach the paragraph's 24 px to 48 px). */
const COVER_FIRST_LINE = built(
  'A bar over the first line',
  `${COVER_STYLE} .bar { inset: 0 0 auto; block-size: 40px; }`,
  '<div class="bar"></div><p class="band">A paragraph whose first line the fixed bar covers, three lines long.</p>',
);

/**
 * A paragraph whose box is a pixel tall, its lines painting below it, and a fixed bar from 60 px to 100 px over
 * its second and third lines: its glyphs are under the bar, its box's corners aren't.
 */
const COVER_GLYPHS_NOT_BOX = built(
  'Glyphs under the bar, the box clear of it',
  `${COVER_STYLE} .band { block-size: 1px; overflow: visible; } .bar { inset: 60px 0 auto; block-size: 40px; }`,
  '<div class="bar"></div><p class="band">A paragraph a pixel tall, whose later lines the fixed bar covers.</p>',
);

/**
 * A skip link out of sight until focused, as the kit's primitives set one (a pixel's box, overflow hidden,
 * clip-path inset(50%)), at the page's top under a fixed bar (row 152's reach): its line runs past its box, but
 * none of it paints, so no cover hides anything a visitor reads, and nothing is unresolved. The paragraph after it
 * starts below the bar, so the skip link is the one thing the bar sits over.
 */
const COVER_CLIPPED_SKIP = built(
  'A hidden skip link under the bar',
  `${COVER_STYLE} .bar { inset: 0 0 auto; block-size: 40px; } #text { margin-block-start: 3rem; } .skip { position: absolute; inset: 0 auto auto 0; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; color: #222; }`,
  '<a class="skip" href="#text">Skip to the content</a><div class="bar"></div><p class="band" id="text">A paragraph clear of the bar.</p>',
);

/** A block across the page whose short line is clear of a fixed bar over its box's empty top-right corner. */
const COVER_EMPTY_CORNER = built(
  "A bar over a block's empty corner",
  `${COVER_STYLE} .band { inline-size: auto; } .bar { inset: 0 0 auto auto; inline-size: 120px; block-size: 30px; }`,
  '<div class="bar"></div><p class="band">Short text.</p>',
);

/**
 * An underlined link whose words sit in an inline span, on a gradient (row 157): the link paints the underline, and
 * it reaches the span by propagation, in the text's own color. The span is what axe names; while the sampler reads
 * its background, the line the link paints under it must go with its glyphs, or it reads as background at 1:1.
 */
const UNDERLINE_FROM_LINK = built(
  'A link whose span takes its underline',
  `${COVER_STYLE} .band a { color: #222; text-decoration: underline; }`,
  '<p class="band"><a href="#words"><span>Linked words in a span</span></a></p>',
);

/** contrast-rotated.html with a second sticker whose line is its own background's color. */
const ROTATED_FAINT = withFixture(
  'contrast-rotated.html',
  '<!-- faint -->',
  '<div class="sticker"><p class="faint">A faint line on a sticker</p></div>',
);

/**
 * focus-stuck.html with three links whose 1px ring is faint, #ccc on white: one in view, one
 * focus leaves under the header, which the check scrolls clear, and one rotated.
 */
const FOCUS_FAINT = withFixture(
  'focus-stuck.html',
  '<!-- faint -->',
  `<p><a class="faint" id="faint-visible" href="#faint">A visible link with a faint 1px ring</a></p>
  <p style="margin-top: 4rem"><a class="faint" id="faint-lifted" href="#faint-lifted">A faint link focus leaves under the header</a></p>
  <p style="margin-top: 4rem"><a class="faint turned" id="faint-turned" href="#faint-turned">A faint rotated link</a></p>
  <script>document.getElementById('faint-lifted').addEventListener('focus', (event) => { const top = event.target.getBoundingClientRect().top + scrollY; scrollTo(0, top - 64 + 2); });</script>`,
);

/** focus-snap.html with both links' rings faint 1px ones, #ccc on white. */
const SNAP_FAINT = withFixture(
  'focus-snap.html',
  '/* faint */',
  'main a:focus-visible { outline: 1px solid #ccc; }',
);
/** focus-snap.html with the skip link in place all along, its whole ring over the edge of the panel below it: not its own indicator. */
const SNAP_BESIDE = withFixture('focus-snap.html', 'top: -100px;', 'top: 10px;');
/** focus-snap.html whose snap waits for focus to come back to a link, which the check gives it once both clips are shot. */
const SNAP_LATE = withFixture(
  'focus-snap.html',
  'const PAUSE = 60;',
  `const PAUSE = 1e6;
  addEventListener('focusin', () => { if (!gliding && !SCENES.includes(scrollY)) glide(0); });`,
);
/** The focus check on the page's first two stops, with a finding if it leaves the page scrolling. */
const leftAtRest = async (page: Page): Promise<Finding[]> => {
  const findings = (await keyboardFindings(page, { focus: true, pressCeiling: 2 })).filter(
    (each) => each.gate === 'focus',
  );
  const left = await page.evaluate(() => scrollY);
  await frames(page, 300);
  const now = await page.evaluate(() => scrollY);
  return now === left
    ? findings
    : [...findings, { gate: 'meta', rule: 'gliding', actual: `left at ${left}, then at ${now}` }];
};
/** The focus check on the page's first stop alone, with a finding if the check scrolled the page. */
const firstUnscrolled = async (page: Page): Promise<Finding[]> => {
  await page.evaluate(() => {
    document.documentElement.dataset.scrolls = '0';
    addEventListener('scroll', () => {
      const { dataset } = document.documentElement;
      dataset.scrolls = String(Number(dataset.scrolls) + 1);
    });
  });
  const findings = (await keyboardFindings(page, { focus: true, pressCeiling: 1 })).filter(
    (each) => each.gate === 'focus',
  );
  await frames(page, 100);
  const scrolls = await page.evaluate(() => Number(document.documentElement.dataset.scrolls));
  return scrolls === 0
    ? findings
    : [...findings, { gate: 'meta', rule: 'scrolled', actual: `the check scrolled the page` }];
};

/**
 * A list that scrolls, whose second group is folded unless the keyboard is on one of its rows, as
 * Shell's index pane is. Focus on that group's last row unfolds it and scrolls the list to it; the
 * blur folds it, and the list, with nothing left to scroll, goes back to its top. The page holds
 * still with focus and without it, in two places.
 */
const FOLDS = (ring: string): string =>
  built(
    'A list that folds',
    `.list { height: 160px; width: 400px; overflow: auto; }
     ul { list-style: none; margin: 0; padding: 10px; }
     .fold:not(:has(a:focus-visible)) { block-size: 0; padding-block: 0; overflow: hidden; }
     .list a { display: block; height: 30px; color: #222; }
     .list a:focus-visible { outline: ${ring}; }`,
    `<div class="list"><ul><li><a href="#first">First row</a></li></ul>
     <ul class="fold"><li style="height: 300px">A long row</li><li><a id="folded" href="#folded">Last row</a></li></ul></div>`,
  );
/**
 * A page that never comes to rest: from its link's focus on it scrolls to and fro, a pixel a
 * frame, so no two clips are of the same page, whatever its whole 2px ring is.
 */
const NEVER_RESTS = built(
  'A page that never rests',
  'main { height: 3000px; padding-top: 12rem; } a { display: inline-block; padding: 0.5rem 2rem; }',
  `<p><a id="adrift" href="#adrift">A link adrift</a></p>
  <script>document.getElementById('adrift').addEventListener('focus', () => { let at = 0; const step = () => { at = (at + 1) % 120; scrollTo(0, at < 60 ? at : 120 - at); requestAnimationFrame(step); }; step(); }, { once: true });</script>`,
);

/** A link with a faint 1px ring whose first blur alone scrolls the page 30px on, for good. */
const SHIFTS_ONCE = built(
  'A page its first blur moves',
  'main { height: 3000px; padding-top: 12rem; } a { display: inline-block; padding: 0.5rem 2rem; color: #222; } a:focus-visible { outline: 1px solid #ccc; }',
  `<p><a id="shifted" href="#shifted">A link its blur moves</a></p>
  <script>document.getElementById('shifted').addEventListener('blur', () => scrollTo(0, 30), { once: true });</script>`,
);

/** A link with the ring given, on a page long enough to scroll. */
const LONG = (ring: string): string =>
  built(
    'A long page',
    `main { height: 3000px; padding-top: 12rem; } a { display: inline-block; padding: 0.5rem 2rem; color: #222; } a:focus-visible { outline: ${ring}; }`,
    '<p><a id="long" href="#long">A link on a long page</a></p>',
  );
/** The focus check, with the page scrolled 30px on, once, as its `nth` clip is asked for. */
const movedUnder =
  (nth: number) =>
  (page: Page): Promise<Finding[]> => {
    const shot = page.screenshot.bind(page);
    let asked = 0;
    page.screenshot = async (options) => {
      if (++asked === nth) await page.evaluate(() => scrollTo(0, 30));
      return shot(options);
    };
    return focus(page);
  };

/** The focus check, with the page scrolled the link off it for good just before its box is read. */
const carriedOff = (page: Page): Promise<Finding[]> => {
  const evaluate = page.evaluate.bind(page) as (...given: unknown[]) => Promise<unknown>;
  let gone = false;
  page.evaluate = (async (...given: unknown[]) => {
    if (!gone && typeof given[0] === 'string' && given[0].includes('"kind":"stop"')) {
      gone = true;
      await evaluate(() => scrollTo(0, 2000));
    }
    return evaluate(...given);
  }) as typeof page.evaluate;
  return focus(page);
};
/** focus-arrival.html with its last link's ring a faint 1px one, #ccc on white. */
const ARRIVAL_FAINT = withFixture(
  'focus-arrival.html',
  '/* faint */',
  '#last:focus-visible { outline: 1px solid #ccc; }',
);
/**
 * The focus check, with the page taken back to its top, once, and to the first link again in the
 * same task its box is read in, so that read comes before the frame that brings the link into
 * place, however fast the runner is.
 */
const readMidArrival = (page: Page): Promise<Finding[]> => {
  const evaluate = page.evaluate.bind(page) as (...given: unknown[]) => Promise<unknown>;
  let read = false;
  page.evaluate = (async (...given: unknown[]) => {
    if (read || typeof given[0] !== 'string' || !given[0].includes('"kind":"stop"'))
      return evaluate(...given);
    read = true;
    const at = await evaluate(() => scrollY);
    await evaluate(() => scrollTo(0, 0));
    await frames(page);
    return evaluate(`(scrollTo(0, ${String(at)}), ${given[0]})`);
  }) as typeof page.evaluate;
  return focus(page);
};
/**
 * The focus check, with a finding for each stop whose box it read before the page had painted two
 * frames since Tab: what the scroll to it moves, such as an arrival, isn't in place until then.
 */
const paintedFirst = async (page: Page): Promise<Finding[]> => {
  const evaluate = page.evaluate.bind(page) as (...given: unknown[]) => Promise<unknown>;
  let tabbed = false;
  let unpainted = 0;
  page.evaluate = (async (...given: unknown[]) => {
    const request = typeof given[0] === 'string' ? given[0] : '';
    if (tabbed && request.includes('"kind":"stop"')) {
      tabbed = false;
      if (!(await evaluate(() => 'painted' in document.documentElement.dataset))) unpainted += 1;
    }
    const answer = await evaluate(...given);
    if (request.includes('"kind":"active"')) {
      tabbed = true;
      await evaluate(() => {
        const { dataset } = document.documentElement;
        delete dataset.painted;
        requestAnimationFrame(() => requestAnimationFrame(() => (dataset.painted = '')));
      });
    }
    return answer;
  }) as typeof page.evaluate;
  const findings = await focus(page);
  return unpainted === 0
    ? findings
    : [...findings, { gate: 'meta', rule: 'unpainted', actual: `${unpainted} boxes read early` }];
};
/**
 * A link that never holds still, with a whole ring and no scroll: from its focus on it goes to and
 * fro, a pixel a frame, so its ring is never where its box was read.
 */
const NEVER_STILL = built(
  'A link that never holds still',
  'main { padding-top: 12rem; } a { display: inline-block; padding: 0.5rem 2rem; color: #222; }',
  `<p><a id="swaying" href="#swaying">A swaying link</a></p>
  <script>document.getElementById('swaying').addEventListener('focus', ({ target }) => { let at = 0; const step = () => { at = (at + 1) % 120; target.style.translate = (at < 60 ? at : 120 - at) + 'px'; requestAnimationFrame(step); }; step(); }, { once: true });</script>`,
);

/**
 * A card link, its border #222, that `move` moves while focus is within its card, as the lifting
 * cards of aurora-glass, raw-grid and spatial-bento do (a translate), and raw-grid's stickers (a
 * rotation the card takes back on the blur), with the ring given: the blur puts the card back, so
 * the check's two clips are of it in two places unless it holds the card where focus had it.
 */
const MOVED_CARD = (ring: string, move: string, rest = 'none'): string =>
  built(
    'A card that moves on focus',
    `main { padding-top: 6rem; } .cards { list-style: none; margin: 0; padding: 0 0 0 4rem; }
     .card { width: 480px; rotate: ${rest}; transition: transform 150ms ease, rotate 150ms ease; }
     .card:focus-within { ${move}; }
     .card a { display: block; padding: 16px 20px; border: 2px solid #222; color: #222; font: 700 20px/1.4 Arial, sans-serif; text-decoration: none; }
     .card a:focus-visible { outline: ${ring}; }`,
    '<ul class="cards"><li class="card"><a id="card" href="#card">A card that moves when it has focus</a></li></ul>',
  );
/** An inline link that takes 8px margins while it has focus, as obsidian-atelier's do, so the words after it move. */
const MARGINED = (ring: string): string =>
  built(
    'A link that takes margins on focus',
    `main { padding-top: 6rem; width: 520px; font: 20px/1.5 Arial, sans-serif; color: #222; }
     a { color: #222; } a:focus-visible { outline: ${ring}; margin-inline: 8px; }`,
    '<p>Words before <a id="margined" href="#margined">a link with margins</a> and words after it, on a line of their own.</p>',
  );
/**
 * A link a line above it pushes 40px down while focus is in their list, by its height alone, its
 * ring `ring`: no transform, translate, scale, rotate, margin or inset of the link's or an
 * ancestor's moves it, so nothing the check can hold puts it back where focus had it. `top` is
 * how far down the page the list starts.
 */
const PUSHED = (ring: string, top = '6rem'): string =>
  built(
    'A link its list pushes down on focus',
    `body { margin: 0; } main { padding-top: ${top}; } main > h1 { display: none; }
     .list .lead { height: 0; overflow: hidden; margin: 0; } .list:focus-within .lead { height: 40px; }
     .list a { display: inline-block; padding: 8px 20px; color: #222; } .list a:focus-visible { outline: ${ring}; }`,
    '<div class="list"><p class="lead">Shown while focus is in the list</p><a id="pushed" href="#pushed">A link the list pushes</a></div>',
  );

/**
 * An index of two lists that fold once focus leaves it, as shell's index pane does, its link's
 * ring `ring`: the second list's link, its only stop, moves up 32px on blur, and its own list
 * clips it away there, under a fixed dark band that never reaches where focus had it. A clip cut
 * where it went shows the band, not the link, so it differs from the focused clip all round the
 * link, ring or none.
 */
const FOLDED = (ring: string): string =>
  built(
    'A link its index folds away on blur',
    `body { margin: 0; } main { padding-top: 96px; } main > h1 { display: none; }
   .idx p { margin: 0; height: 24px; line-height: 24px; } .idx ul { margin: 0; padding: 0 0 0 2rem; list-style: none; }
   .idx li { height: 32px; } .idx:not(:focus-within) ul { height: 0; overflow: hidden; }
   .idx a { display: inline-block; height: 32px; box-sizing: border-box; padding: 4px 12px; line-height: 24px; color: #222; }
   .idx a:focus-visible { outline: ${ring}; outline-offset: 2px; }
   .band { position: fixed; left: 0; right: 0; top: 138px; height: 32px; background: #222; }`,
    '<div class="idx"><p>One</p><ul><li>Not a link</li></ul><p>Two</p><ul><li><a id="folded" href="#folded">A link it folds away</a></li></ul></div><div class="band"></div>',
  );

/** A box of text that takes focus and scrolls, with a faint 1px ring. */
const SCROLLS_ITSELF = built(
  'A box that scrolls',
  '#box { height: 120px; width: 400px; overflow: auto; color: #222; } #box:focus-visible { outline: 1px solid #ccc; }',
  `<div id="box" tabindex="0" role="region" aria-label="A long text">${'<p>A line of the long text.</p>'.repeat(30)}</div>`,
);
/** The focus check, with that box's own text scrolled 33px on, once, as its second clip is asked for. */
const scrolledWithin = (page: Page): Promise<Finding[]> => {
  const shot = page.screenshot.bind(page);
  let asked = 0;
  page.screenshot = async (options) => {
    if (++asked === 2) await page.evaluate(() => document.getElementById('box')!.scrollTo(0, 33));
    return shot(options);
  };
  return focus(page);
};
/**
 * A link with a whole ring, its top under a stuck panel where focus brings it, so the check scrolls
 * it clear; put back where it was, the page scrolls to and fro from then on.
 */
const RESTLESS_AFTER = built(
  'A page that won\u2019t settle again',
  'h1 { margin: 0; } body { margin: 0; } main { height: 3000px; padding-top: 48px; } .panel { position: sticky; top: 48px; z-index: 2; height: 60px; background: #ddd; } #under { position: absolute; top: 510px; left: 50px; width: 600px; height: 40px; color: #222; }',
  `<div class="panel">A stuck panel</div><a id="under" href="#under">A link under it</a>
  <script>
    document.getElementById('under').addEventListener('focus', () => scrollTo(0, 400), { once: true });
    let cleared = false;
    addEventListener('scroll', () => {
      if (scrollY > 300 && scrollY < 400) cleared = true;
      else if (cleared && scrollY === 400) {
        cleared = null;
        let at = 0;
        const step = () => { at = (at + 1) % 120; scrollTo(0, 400 + (at < 60 ? at : 120 - at)); requestAnimationFrame(step); };
        step();
      }
    });
  </script>`,
);

/** contrast-stuck.html with text at 1.00:1 the header covers until the sampler scrolls it clear. */
const STUCK_FAINT_UNDER = withFixture(
  'contrast-stuck.html',
  '<!-- under -->',
  '<p class="faint">Faint text the header covers until it is scrolled clear.</p>',
);

/** Text over a gradient in a box turned in 3D. */
const TURNED_3D = built(
  'Turned in 3D',
  'body { font: 16px/1.5 Arial, sans-serif; } .tilt { transform: perspective(400px) rotateX(25deg); } .band { background: linear-gradient(90deg, #fff, #f6f6f6); color: #222; }',
  '<div class="tilt"><p class="band">Text in a box tilted back in 3D.</p></div>',
);

/** An inline span over a gradient, split across two lines, in a rotated block. */
const TURNED_SPLIT = built(
  'Turned and split',
  'body { font: 16px/1.5 Arial, sans-serif; } .tilt { width: 14rem; rotate: 4deg; background: #fff; } .band { background: linear-gradient(90deg, #fff, #f6f6f6); color: #222; }',
  '<div class="tilt"><p>Plain words, then <span class="band">an inline span over a gradient that wraps onto another line</span>.</p></div>',
);

/** focus-wrapped.html with a second wrapped link whose 1px ring is faint, #ccc on white. */
const WRAPPED_FAINT = withFixture(
  'focus-wrapped.html',
  '<!-- faint -->',
  '<p><a class="faint" href="#faint">A second link long enough to wrap onto three lines</a></p>',
);

/**
 * focus-wrapped.html with a link wrapped onto two lines, the first on a band the ring's own #222:
 * its ring is whole on the second line and lost on the first.
 */
const WRAPPED_HALF = withFixture(
  'focus-wrapped.html',
  '<!-- faint -->',
  '<p style="width: 20rem; background: linear-gradient(#222 0 24px, transparent 24px)"><a href="#half">A two-line link,<br />its first line on the ring\'s color</a></p>',
);

/**
 * focus-straight.html with a second plate at the same sub-pixel offset, whose straight ring fails
 * however it's measured: a square one a box clips along its right side, or an opaque neighbour
 * in the stage's colour covers along its top (each a quarter of its ring, so its pixels reach a
 * 1px ring's and it's held to its centre line, which refuses it); one 1px (held to its pixels);
 * or one whose colour is under 3:1 (2.4:1).
 */
const straightTwin = (html: string) => withFixture('focus-straight.html', '<!-- twin -->', html);
const STRAIGHT_CLIPPED = straightTwin(
  '<div class="clip"><a class="plate square" id="clipped" href="#clipped" style="top: 20px">Writing</a></div>',
);
const STRAIGHT_THIN = straightTwin(
  '<a class="plate thin" id="thin" href="#thin" style="top: 300px">Record, 12 years</a>',
);
const STRAIGHT_FAINT = straightTwin(
  '<a class="plate faint" id="faint" href="#faint" style="top: 300px">Personal, now</a>',
);
const STRAIGHT_COVERED = straightTwin(
  '<a class="plate square" id="covered" href="#covered" style="top: 600px">Personal</a><div class="cover" style="top: 594px"></div>',
);

/**
 * An underlined inline link at a 1px offset, as Obsidian Atelier's links under Primer: the ring's
 * inner bottom row lies on the underline, and changes from it under 3:1 (2.37:1), so the ring is
 * one row thick there. The centre line, 2px out, reads that row, or the outer one, and must not
 * pass it (the lead's ruling, 3 Nov 2026).
 */
const STRAIGHT_UNDERLINED = built(
  'An underlined link at a 1px offset',
  `body { margin: 0; padding: 2rem; font: 16px/1.5 Arial, 'Liberation Sans', Helvetica, sans-serif; background: #f0e7d6; color: #2b241c; }
  p { margin: 0 0 2rem; }
  a { color: #2b241c; text-decoration-line: underline; text-decoration-thickness: 1px; text-underline-offset: 0.3em; }
  a:focus-visible { outline: 2px solid #8e4d2b; outline-offset: 1px; }`,
  '<p><a id="underlined" href="#underlined">An underlined link, its underline at 0.3em</a></p>',
);

/**
 * A ring whose bottom edge the next line's box paints over, as Obsidian Atelier's episode title
 * in forced colours: an opaque box in the ground's colour, a quarter px into the ring's outer
 * row, so that row shows a quarter of the ring and the inner one all of it. The stop sits at whole
 * px (fixed), as the case measures it, so the outline's own snapping doesn't move the rows. The centre line,
 * crediting the inner row, must not pass it.
 */
const STRAIGHT_LIDDED = built(
  "A ring the next line's box covers",
  `body { margin: 0; padding: 2rem; font: 16px/1.5 Arial, 'Liberation Sans', Helvetica, sans-serif; background: #fff; color: #000; }
  .holder { position: fixed; top: 200px; left: 80px; display: inline-flex; }
  .holder a { display: inline-block; height: 18px; line-height: 18px; color: #000; text-decoration: none; }
  .holder a:focus-visible { outline: 2px solid #37336d; outline-offset: 1px; }
  .lid { position: absolute; left: -8px; right: -8px; top: calc(100% + 2px); translate: 0 0.25px; height: 18px; background: #fff; }`,
  '<p><span class="holder"><a id="lidded" href="#lidded">A link the next line covers</a><span class="lid"></span></span></p>',
);

/**
 * focus-only-shown.html with a menu open only on :focus-within, whose items have no ring: the
 * blur hides each item with the list that holds it.
 */
const MENU_WITHIN = withFixture(
  'focus-only-shown.html',
  '<!-- twin -->',
  `<style>
    .menu ul { display: none; }
    .menu:focus-within ul { display: block; }
    .menu a:focus-visible { outline: none; }
    .menu button:focus-visible { outline: 2px solid #222; outline-offset: 2px; }
  </style>
  <nav class="menu"><button type="button">Menu</button><ul><li><a href="#m1">First</a></li><li><a href="#m2">Second</a></li></ul></nav>`,
);

/**
 * focus-only-shown.html with a dropdown moved off-screen until :focus-within, whose items have no
 * ring: the blur moves each item off-screen with the list that holds it.
 */
const MENU_OFFSCREEN = withFixture(
  'focus-only-shown.html',
  '<!-- twin -->',
  `<style>
    .menu { position: relative; }
    .menu ul { position: absolute; left: -9999px; }
    .menu:focus-within ul { left: 0; }
    .menu a:focus-visible { outline: none; }
    .menu button:focus-visible { outline: 2px solid #222; outline-offset: 2px; }
  </style>
  <nav class="menu"><button type="button">Menu</button><ul><li><a href="#m1">First</a></li><li><a href="#m2">Second</a></li></ul></nav>`,
);

/**
 * focus-only-shown.html with a menu whose items are visibility: hidden until :focus-within, and
 * have no ring: the blur hides each item by its own visibility while its list item still shows.
 */
const MENU_INVISIBLE = withFixture(
  'focus-only-shown.html',
  '<!-- twin -->',
  `<style>
    .menu a { visibility: hidden; }
    .menu:focus-within a { visibility: visible; }
    .menu a:focus-visible { outline: none; }
    .menu button:focus-visible { outline: 2px solid #222; outline-offset: 2px; }
  </style>
  <nav class="menu"><button type="button">Menu</button><ul><li><a href="#m1">First</a></li><li><a href="#m2">Second</a></li></ul></nav>`,
);

/**
 * focus-only-shown.html with a second skip link with no ring, in an sr-only wrapper, 1px both
 * ways, clipped, and off-screen at left: -10000px, that it grows into view on :focus-within: the
 * blur takes the link off-screen with its wrapper, so the exemption rests on the wrapper having
 * grown into the viewport, and the skip link's showing is its indicator, as the first one's is.
 * `stays` keeps the wrapper off-screen on focus too: a stop focused out of view.
 */
const skipSrOnly = (stays: boolean) =>
  withFixture(
    'focus-only-shown.html',
    '<!-- twin -->',
    `<style>
    .sr-only { position: absolute; left: -10000px; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    ${stays ? '' : '.sr-only:focus-within { position: static; width: auto; height: auto; overflow: visible; clip-path: none; }'}
    .sr-only a:focus-visible { outline: none; }
  </style>
  <div class="sr-only"><a href="#content">Skip to the content again</a></div>`,
  );

/**
 * focus-only-shown.html with a padded panel, a stop with a ring, whose content is
 * content-visibility: hidden until :focus-within, and a link in it with no ring: the blur skips the
 * link while the panel still shows.
 */
const PANEL_SKIPPED = withFixture(
  'focus-only-shown.html',
  '<!-- twin -->',
  `<style>
    .panel { padding: 1rem; border: 1px solid #222; }
    .panel:focus-visible { outline: 2px solid #222; outline-offset: 2px; }
    .panel:not(:focus-within) { content-visibility: hidden; }
    .panel a:focus-visible { outline: none; }
  </style>
  <div class="panel" tabindex="0"><p><a href="#p1">In the panel</a></p></div>`,
);

/**
 * focus-only-shown.html with a menu whose items are opacity: 0 until :focus-within, and have no
 * ring: the blur hides each item by its own opacity while its list item still shows.
 */
const MENU_TRANSPARENT = withFixture(
  'focus-only-shown.html',
  '<!-- twin -->',
  `<style>
    .menu a { opacity: 0; }
    .menu:focus-within a { opacity: 1; }
    .menu a:focus-visible { outline: none; }
    .menu button:focus-visible { outline: 2px solid #222; outline-offset: 2px; }
  </style>
  <nav class="menu"><button type="button">Menu</button><ul><li><a href="#m1">First</a></li><li><a href="#m2">Second</a></li></ul></nav>`,
);

/** focus-only-shown.html with a link that no longer takes focus once it's blurred. */
const GONE_ON_BLUR = withFixture(
  'focus-only-shown.html',
  '<!-- twin -->',
  `<p><a id="gone" href="#gone">A link gone once blurred</a></p>
  <script>document.getElementById('gone').addEventListener('blur', (event) => event.target.removeAttribute('href'));</script>`,
);

/** Each button of focus-rounded.html, and the corners the probe should read for it. */
const ROUNDED_READS = [
  ['.circle', [60, 60]],
  ['.long', [999, 999]],
  ['.ellipse', [80, 40]],
] as const;
/** The probe's rounding of each button of focus-rounded.html, focused: a finding where it's off. */
const roundedReads = async (page: Page): Promise<Finding[]> => {
  const findings: Finding[] = [];
  for (const [selector, [h, v]] of ROUNDED_READS) {
    await page.focus(selector);
    const active = await inPage<Active>(page, { kind: 'active' });
    const read = JSON.stringify(active.rounding ?? null);
    const want = JSON.stringify({
      corners: [
        [h, v],
        [h, v],
        [h, v],
        [h, v],
      ],
      offset: 2,
      width: 2,
    });
    if (read !== want) {
      findings.push({
        gate: 'focus',
        rule: 'rounding',
        path: selector,
        actual: `read ${read}, not ${want}`,
      });
    }
  }
  return findings;
};

/** Print's inventory, read after an earlier check left the page scrolled to its end. */
const printAfterScroll = async (page: Page): Promise<Finding[]> => {
  const before = await baseline(page);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await frames(page, 100);
  return inventoryFindings(page, '/', before, ['print']);
};

/** The checks whose failures defaultPassContent() keeps: the content conditions', and the runner's. */
const CONTENT_GATES = new Set(['inventory', 'enhancement', 'runner']);

/**
 * The stand-in's page as a cell's default row at 1440x900 runs it, through
 * run-cell.ts's own runPass(), in its order: the load, axe and the contrast
 * sampler, then the suites, the inventory's conditions and failed
 * enhancement among them. Its findings are what those conditions and the
 * runner record. What the pass writes goes to a folder of its own, gone
 * once it has run.
 */
const defaultPassContent = async (page: Page): Promise<Finding[]> => {
  const out = mkdtempSync(path.join(tmpdir(), 'quality-meta-pass-'));
  try {
    const testInfo = {
      outputPath: (name: string) => path.join(out, name),
      attach: async () => undefined,
    } as unknown as TestInfo;
    const cell: Cell = {
      id: 'surface:meta-stand-in / meta-stand-in/platform-neutral/warm-parchment/humanist-ui/system',
      kind: 'surface',
      target: 'meta-stand-in',
      owner: '#11',
      profile: 'read-only',
      performanceTier: 'light',
      tuple: defaultTuple('meta-stand-in', 'system'),
      path: '/',
      route: '/',
      state: 'complete',
      expectedStatus: 200,
      source: 'complete',
      sentinel: true,
      fixture: true,
    };
    const pass = await runPass(
      {
        page,
        cell,
        viewport: VIEWPORTS[0]!,
        row: DEFAULT_ROW,
        conditions: true,
        testInfo,
        expect: undefined as never,
      },
      { reemulate: false },
    );
    return pass.suiteFailures
      .filter((failure) => CONTENT_GATES.has(failure.check))
      .map((failure) => ({
        gate: failure.check,
        rule: failure.rule,
        actual: String(failure.actual),
      }));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
};

const TRANSPARENCY = [
  { name: 'prefers-color-scheme', value: 'light' },
  { name: 'prefers-reduced-transparency', value: 'reduce' },
];

/**
 * The ignored-emulation check (Slice 1's fail-closed rule) on one of Slice
 * 2's rows, with the row applied as run-cell.ts applies it, or left off.
 */
function emulationCase(rowId: string, applied: boolean): MetaCase {
  const row = PREFERENCE_ROWS.find((each) => each.id === rowId)!;
  const { context } = row;
  const options: PageOptions = applied
    ? {
        noScript: context.javaScriptEnabled === false,
        media: context.media,
        features: context.features,
        at: context.displayMode ? `/?mode=${context.displayMode}` : '/',
      }
    : { at: context.displayMode ? `/?mode=${context.displayMode}&ignore` : '/' };
  return {
    id: `runner/ignored-${rowId}-${applied ? 'emulated' : 'ignored'}`,
    gate: 'runner',
    input: `the ${rowId} row ${applied ? 'applied' : 'left off'}, on tests/quality/fixtures/a11y/display-mode.html`,
    expect: applied ? 'pass' : 'fail',
    reason: applied ? undefined : new RegExp(`^runner media-emulation: ${rowId}: .*ignored$`),
    browser: true,
    run: () =>
      onPage(
        'display-mode.html',
        async (page) =>
          (await checkEmulation(page, row)).map((problem) => ({
            gate: 'runner',
            rule: 'media-emulation',
            actual: problem,
          })),
        options,
      ),
  };
}

const KILL_SWITCH = `@media (prefers-reduced-motion: reduce) {
  [data-variant='acme'] *, [data-variant='acme'] *::before { animation: none !important; transition: none !important; }
}`;
const TOKENS = `*, *::before, *::after { box-sizing: border-box; }
[data-variant='acme'] .card { transition: opacity var(--ui-motion-fast) var(--ui-motion-easing); }
[data-variant='acme'] .card:hover { transform: var(--ui-state-hover-transform); }
[data-variant='acme'][data-motion='reduced'] .drift { animation: none; }`;

const auditOutcome = (css: string): MetaOutcome => {
  const found = killSwitches(css);
  return {
    passed: found.length === 0,
    findings: found.map(
      ({ selector, declaration }) => `motion kill-switch: ${selector} { ${declaration} }`,
    ),
  };
};

// Harness push 2's follow-up (item 9, row 65): a requestAnimationFrame loop re-armed every 250 ms,
// so about 12 frames with callbacks in the window, past rafFrames: a loop, however slow.
const loopEvery250 = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>A slow loop</title></head><body><main><h1>A slow loop</h1><p id="tick">0</p></main>
<script>
  const tick = () => {
    document.getElementById('tick').textContent = String(Date.now());
    setTimeout(() => requestAnimationFrame(tick), 250);
  };
  addEventListener('load', () => requestAnimationFrame(tick));
</script></body></html>`;

/**
 * Harness push 2's follow-up (INV-N1): a marked status the script alone fills, beside the same
 * words as another field, which the page without JavaScript still shows.
 */
const filledStatus =
  '<div role="status" data-script-only><p hidden data-lazy data-words="Opening, 1 of 21"></p></div>';

// Row 92 (the coordinator, 7 Nov 2026), in a block of its own: Spatial Bento's case-page hint,
// "Press Esc to close. The field keeps your place.", which only a fine pointer is shown and only
// the client renders, once CaseFocus listens. The key-hint allowance lets it go under touch,
// without JavaScript and in print while the control it names, "Back to the field", is there.
const KEY_HINT_WORDS = 'Press Esc to close. The field keeps your place.';
/** The hint as the client renders it: a marked <p> with a <kbd>, naming #back, or `attrs`. */
const keyHintHtml = (
  attrs = 'data-script-only data-key-hint-for="back"',
  words = 'Press <kbd>Esc</kbd> to close. The field keeps your place.',
) => `<p class="key-hint" ${attrs}>${words}</p>`;
/** The hint the client renders: the server sends an empty, hidden holder, which the chunk fills. */
const clientHint = (hint = keyHintHtml()) =>
  `<div hidden data-lazy data-html="${hint.replace(/"/g, '&quot;')}"></div>`;
/** The control the hint stands for, "Back to the field", a link alone in its box. */
const BACK = '<div><a id="back" href="/field">Back to the field</a></div>';
/** Shown to a fine pointer alone, and never in print, as Spatial Bento shows it. */
const KEY_HINT_STYLE =
  '<style>.key-hint { display: none; } @media (pointer: fine) { .key-hint { display: block; } } @media print { .key-hint { display: none !important; } } @media (pointer: coarse) { .touch-hidden { display: none; } } @media (scripting: none) { .needs-script { display: none; } }</style>';
const keyHintPage = (title: string, body: string) => lazyReveal(title, body, KEY_HINT_STYLE);
/** The inventory under `only`, read once the hint has come. */
const keyHintUnder = (only: readonly string[]) =>
  revealed(async (page: Page) => inventoryFindings(page, '/', await baseline(page), only));
/** A key hint gone without its control as the condition needs it. */
const keyHintGone = (control: string, under: string, id = 'back') =>
  `a key hint gone, its control #${id} ${control} under ${under}, here key-hint: #${escaped(id)} ${escaped(KEY_HINT_WORDS)}`;
/** The hint missing as a plain field, here as `kind`: what the allowance doesn't cover. */
const hintMissing = (kind = 'text', words = KEY_HINT_WORDS) =>
  `\\d+ field\\(s\\) missing, here ${kind}: ${escaped(words)}`;
/** Print, after no JavaScript, reads the live page: only no JavaScript misses what the script shows. */
const LIVE_WORDS = '<p hidden data-lazy data-words="Scenes run left to right."></p>';

export const A11Y_CASES: readonly MetaCase[] = [
  bad('trap', 'keyboard-trap.html', 'keyboard', 'trap|reachable', keyboard),
  {
    id: 'keyboard/framed-many-links',
    gate: 'keyboard',
    input:
      "a framed surface's page with a sandboxed frame of sixty links between two of its own: Tab goes in, through, and out",
    expect: 'pass',
    browser: true,
    run: () => onPage(FRAMED_MANY, framedWalk),
  },
  builtCase(
    'unframed-many-links',
    'keyboard',
    'the same page, with no framed flag: the page sees the frame at every press, and calls it a trap',
    FRAMED_MANY,
    /^(?:keyboard trap: focus came back to it after \d+ stops, short of the end|keyboard reachable: Tab never reached it)$/,
    unframedWalk,
  ),
  builtCase(
    'framed-trap',
    'keyboard',
    `a framed surface's page whose frame keeps Tab on its first link: past ${FRAME_PRESSES} presses inside it, a trap`,
    FRAMED_TRAP,
    new RegExp(
      `^(?:keyboard trap: focus never left the frame after ${FRAME_PRESSES} presses inside it|keyboard reachable: Tab never reached it)$`,
    ),
    framedTrapWalk,
  ),
  bad('hidden-focusable', 'keyboard-hidden.html', 'keyboard', 'hidden-focusable', keyboard),
  bad('unreachable', 'keyboard-unreachable.html', 'keyboard', 'reachable', keyboard),
  // A closed fold's own summary is a stop; what it folds away, nested summaries, a closed
  // dialog's or popover's controls, and hidden and inert ones, isn't owed.
  goodFile('folded', 'keyboard-folded.html', 'keyboard', keyboard),
  // Focus left deep in the page by an earlier check: the walk still starts at the top, so its
  // first Tab is the skip link and every control before the deep one is reached.
  goodFile('deep-start', 'keyboard-deep-start.html', 'keyboard', keyboardAfterDeepFocus),
  // Without script, a smooth scroll-into-view still glides after Tab: the walk reads each stop
  // where the scroll comes to rest (row 48), and one that rests out of view still fails.
  goodFile(
    'no-js-smooth-scroll',
    'keyboard-smooth-scroll.html',
    'keyboard',
    scriptlessKeyboard('keyboard/no-js-smooth-scroll'),
    { noScript: true },
  ),
  bad(
    'no-js-smooth-scroll-out',
    'keyboard-smooth-scroll-out.html',
    'keyboard',
    'hidden-focusable',
    scriptlessKeyboard('keyboard/no-js-smooth-scroll-out'),
    { noScript: true },
  ),
  // A glide the page drives that stalls part way, as a loaded runner's frames can stall a smooth
  // scroll-into-view: a stop that reads out of view is judged only once the focused box and the
  // scroll chain hold still 600 ms, so one the glide brings into view passes, and one it leaves
  // out of view still fails.
  goodFile('glide-stall', 'keyboard-glide-stall.html', 'keyboard', keyboard),
  {
    id: 'keyboard/glide-short',
    gate: 'keyboard',
    input: 'tests/quality/fixtures/a11y/keyboard-glide-short.html',
    expect: 'fail',
    reason: /^keyboard hidden-focusable: it has focus outside the viewport$/,
    browser: true,
    run: () => onPage('keyboard-glide-short.html', keyboard),
  },
  builtCase(
    'summary-skipped',
    'keyboard',
    "tests/quality/fixtures/a11y/keyboard-folded.html, with a script that moves focus past the fold's own summary",
    SUMMARY_SKIPPED,
    /^keyboard reachable: Tab never reached it \(#record-summary\)$/,
    keyboardAt,
  ),
  // A bar that shows only the current section's link, as Flux's does at a phone's width, marks it a
  // frame after a scroll. The walk lists its controls once the page is at its top and has painted:
  // listed straight after the scroll back, the link the bar showed below is owed, and gone by the
  // first Tab (local run, 17 Dec 2026). One the bar does show there, and Tab skips, still fails.
  goodFile('late-bar', 'keyboard-late-bar.html', 'keyboard', keyboardPutBack),
  builtCase(
    'late-bar-skipped',
    'keyboard',
    'tests/quality/fixtures/a11y/keyboard-late-bar.html, with a script that moves focus past the link its bar shows at the top',
    LATE_BAR_SKIPPED,
    /^keyboard reachable: Tab never reached it \(#to-one\)$/,
    keyboardPutBack,
  ),
  good('keyboard', keyboard),
  bad('no-indicator', 'focus-none.html', 'focus', 'visible', focus),
  bad('faint-indicator', 'focus-faint.html', 'focus', 'contrast', focus),
  bad('thin-indicator', 'focus-thin.html', 'focus', 'perimeter', focus),
  // A ring under a sticky header is measured once it's scrolled clear, and a rotated one round
  // its own sides; a faint 1px ring still fails, in view, scrolled clear of the header, and
  // rotated, one finding on each.
  goodFile('stuck-and-rotated', 'focus-stuck.html', 'focus', focus),
  builtCase(
    'faint-visible',
    'focus',
    'tests/quality/fixtures/a11y/focus-stuck.html, with links whose 1px ring is #ccc on white: in view, under the header until scrolled clear, and rotated',
    FOCUS_FAINT,
    /^focus contrast: /,
    onePerStop(focus, ['#faint-visible', '#faint-lifted', '#faint-turned']),
  ),
  // A page that answers the check's own scroll with a glide, as a snap does (1.0.2-rc.3 shard
  // 639), is measured once it's at rest: a whole ring the glide was under passes, a faint one
  // still fails, and on a page that never rests no ring is judged: the stop is unresolved. A
  // stop that passes where Tab left it, a cover beside it or not, scrolls nothing, and one the
  // check did scroll for leaves the page at rest for the walk's next stop.
  goodFile('snap', 'focus-snap.html', 'focus', focus),
  goodFile('snap-unscrolled', 'focus-snap.html', 'focus', firstUnscrolled),
  {
    ...goodFile('snap-beside-unscrolled', 'focus-snap.html', 'focus', firstUnscrolled),
    input:
      'tests/quality/fixtures/a11y/focus-snap.html, whose skip link stays in view without focus',
    run: () => onPage(SNAP_BESIDE, firstUnscrolled),
  },
  {
    ...goodFile('snap-left-at-rest', 'focus-snap.html', 'focus', leftAtRest),
    input:
      'tests/quality/fixtures/a11y/focus-snap.html, whose snap waits for focus to come back to the link',
    run: () => onPage(SNAP_LATE, leftAtRest),
  },
  builtCase(
    'snap-faint',
    'focus',
    'tests/quality/fixtures/a11y/focus-snap.html, whose two links have a 1px ring, #ccc on white',
    SNAP_FAINT,
    /^focus contrast: 0 of \d+ changed pixels/,
    onePerStop(focus, ['#lifted', '#next']),
  ),
  builtCase(
    'never-rests',
    'focus',
    'a page of its own: a link with a 2px ring, on a page that scrolls to and fro from its focus on',
    NEVER_RESTS,
    /^focus visible: unresolved: the page still scrolls/,
    onePerStop(focus, ['#adrift']),
  ),
  // A list that folds when focus leaves its row scrolls back by the blur alone, and focus puts
  // it back: the page holds still both ways, so the row is judged, never unresolved.
  {
    ...goodFile('folds-on-blur', 'focus-snap.html', 'focus', focus),
    input: 'a page of its own: a row with a 2px ring, in a scrolled list that folds on its blur',
    run: () => onPage(FOLDS('2px solid #222'), focus),
  },
  builtCase(
    'folds-on-blur-faint',
    'focus',
    'a page of its own: a row with a faint 1px ring, in a scrolled list that folds on its blur',
    FOLDS('1px solid #ccc'),
    /^focus (contrast|perimeter): /,
    onePerStop(focus, ['#folded', '.list > ul:nth-child(1) > li > a']),
  ),
  // One its first blur moves for good isn't put back by focus: shot again, its ring alone changes.
  builtCase(
    'blur-shifts-once',
    'focus',
    'a page of its own: a link with a faint 1px ring, whose first blur scrolls the page 30px on',
    SHIFTS_ONCE,
    /^focus contrast: 0 of \d+ changed pixels/,
    onePerStop(focus, ['#shifted']),
  ),
  // A page that moves as a clip is shot, the first or the second, then rests: both are shot again.
  {
    ...goodFile('moved-under-first', 'focus-snap.html', 'focus', focus),
    input: 'a page of its own: a link with a 2px ring, on a page that moves under its first clip',
    run: () => onPage(LONG('2px solid #222'), movedUnder(1)),
  },
  builtCase(
    'moved-under-second',
    'focus',
    'a page of its own: a link with a faint 1px ring, on a page that moves under its second clip',
    LONG('1px solid #ccc'),
    /^focus contrast: 0 of \d+ changed pixels/,
    onePerStop(movedUnder(2), ['#long']),
  ),
  // A stop the page carries out of the viewport before its clips isn't passed unmeasured, one that
  // scrolls its own text under them is shot again, and a page that won't settle once the check has
  // put it back leaves the stop unresolved.
  builtCase(
    'carried-off',
    'focus',
    'a page of its own: a link with a 2px ring, which the page scrolls out of view as it is read',
    LONG('2px solid #222'),
    /^focus visible: unresolved: the page scrolled it out of the viewport/,
    onePerStop(carriedOff, ['#long']),
  ),
  builtCase(
    'scrolls-itself',
    'focus',
    'a page of its own: a focusable box with a faint 1px ring, whose own text scrolls between its clips',
    SCROLLS_ITSELF,
    /^focus contrast: 0 of \d+ changed pixels/,
    onePerStop(scrolledWithin, ['#box']),
  ),
  builtCase(
    'restless-after',
    'focus',
    'a page of its own: a link scrolled clear of a stuck panel, on a page that never rests once put back',
    RESTLESS_AFTER,
    /^focus visible: unresolved: the page still scrolls/,
    onePerStop(focus, ['#under']),
  ),
  // A link that comes into place with the scroll that brings it into view (1.0.2-rc.4 shard 511)
  // is measured where the page paints it: its box is read once the page has painted, and one read
  // before that is shot again. A faint ring still fails there, and one that never holds still is
  // unresolved, as a page that never rests is.
  goodFile('arrival', 'focus-arrival.html', 'focus', paintedFirst),
  {
    ...goodFile('read-mid-arrival', 'focus-arrival.html', 'focus', readMidArrival),
    input:
      "tests/quality/fixtures/a11y/focus-arrival.html, whose first link's box is read before the frame that brings it into place",
  },
  builtCase(
    'arrival-faint',
    'focus',
    'tests/quality/fixtures/a11y/focus-arrival.html, whose last link has a 1px ring, #ccc on white',
    ARRIVAL_FAINT,
    /^focus contrast: 0 of \d+ changed pixels/,
    onePerStop(focus, ['#last']),
  ),
  builtCase(
    'never-still',
    'focus',
    'a page of its own: a link with a 2px ring that sways from its focus on, on a page at rest',
    NEVER_STILL,
    /^focus visible: unresolved: it still moves/,
    onePerStop(focus, ['#swaying']),
  ),
  // A card that its focus lifts, turns or grows, and the blur puts back, is measured where focus
  // has it: the blurred clip is shot with what moved it held at its focused place, so the move
  // itself is no ring. A whole ring passes so held; none, or a faint one, fails, as it would on a
  // card that stays put. So do a link's focused margins. One the check can't hold where focus had
  // it is unresolved.
  ...(
    [
      ['lift', 'transform: translateY(-2px)', 'none'],
      ['turn', 'rotate: none', '-4deg'],
      ['grow', 'transform: scale(1.03)', 'none'],
    ] as const
  ).flatMap(([id, move, rest]): MetaCase[] => [
    {
      ...goodFile(`${id}-whole`, 'focus-snap.html', 'focus', focus),
      input: `a page of its own: a card link with a 2px ring, its card ${move.replace(':', ' to')} while focus is within it`,
      run: () => onPage(MOVED_CARD('2px solid #222', move, rest), focus),
    },
    builtCase(
      `${id}-no-ring`,
      'focus',
      `a page of its own: a card link with outline: none, its card ${move.replace(':', ' to')} while focus is within it`,
      MOVED_CARD('none', move, rest),
      /^focus visible: no pixel changes/,
      onePerStop(focus, ['#card']),
    ),
  ]),
  builtCase(
    'lift-faint',
    'focus',
    'a page of its own: a card link with a faint 1px ring, #ccc on white, its card lifted 2px while focus is within it',
    MOVED_CARD('1px solid #ccc', 'transform: translateY(-2px)'),
    /^focus contrast: 0 of \d+ changed pixels/,
    onePerStop(focus, ['#card']),
  ),
  {
    ...goodFile('margins-whole', 'focus-snap.html', 'focus', focus),
    input:
      'a page of its own: an inline link with a 2px ring that takes 8px margins while it has focus',
    run: () => onPage(MARGINED('2px solid #222'), focus),
  },
  builtCase(
    'margins-no-ring',
    'focus',
    'a page of its own: an inline link with outline: none that takes 8px margins while it has focus',
    MARGINED('none'),
    /^focus visible: no pixel changes/,
    onePerStop(focus, ['#margined']),
  ),
  // One moved by what the check can't hold, a line above it its list shows only while focus is in
  // it, is shot where it went: its ring is judged, never the move. One the move would carry out of
  // the viewport is unresolved.
  {
    ...goodFile('pushed-whole', 'focus-snap.html', 'focus', focus),
    input:
      'a page of its own: a link with a 2px ring that a line above it pushes 40px down while focus is in their list',
    run: () => onPage(PUSHED('2px solid #222'), focus),
  },
  builtCase(
    'pushed-no-ring',
    'focus',
    'a page of its own: a link with outline: none that a line above it pushes 40px down while focus is in their list',
    PUSHED('none'),
    /^focus visible: no pixel changes/,
    onePerStop(focus, ['#pushed']),
  ),
  // One the fold clips away where it went, as a row of shell's index, isn't anywhere to shoot
  // unfocused: it's judged on its clips as before, never unresolved for the move, and never
  // against what covers where it went, which would pass it with no ring.
  {
    ...goodFile('folded-whole', 'focus-snap.html', 'focus', focus),
    input:
      'a page of its own: a link with a 2px ring in the second of two lists that fold, clipped, once focus leaves them, a fixed dark band where it folds to',
    run: () => onPage(FOLDED('2px solid #222'), focus),
  },
  builtCase(
    'folded-no-ring',
    'focus',
    'a page of its own: a link with outline: none in the second of two lists that fold, clipped, once focus leaves them, a fixed dark band where it folds to',
    FOLDED('none'),
    /^focus perimeter: /,
    onePerStop(focus, ['#folded']),
  ),
  builtCase(
    'pushed-off',
    'focus',
    'a page of its own: a link with a 2px ring, at the top of the page, that a line above it pushes 40px down while focus is in their list',
    PUSHED('2px solid #222', '0'),
    /^focus visible: unresolved: the blur moves it/,
    onePerStop(focus, ['#pushed']),
  ),
  // A full-height rail beside a link leaves no room to scroll it clear: its faint ring is
  // measured where it is, and fails, never passing out of the shot.
  bad('beside-rail', 'focus-rail.html', 'focus', 'contrast', focus),
  // A wrapped link's ring is held to the outline round its line boxes, not its bounding box: a
  // 2px ring passes, and a faint one still fails.
  goodFile('wrapped', 'focus-wrapped.html', 'focus', focus),
  builtCase(
    'wrapped-faint',
    'focus',
    'tests/quality/fixtures/a11y/focus-wrapped.html, with a second wrapped link whose 1px ring is #ccc on white',
    WRAPPED_FAINT,
    /^focus contrast: /,
    focus,
  ),
  // A two-line link is measured round each line: a ring lost on its first line fails, whole
  // as it is on the second.
  builtCase(
    'wrapped-half',
    'focus',
    "tests/quality/fixtures/a11y/focus-wrapped.html, with a two-line link whose first line sits on a band the ring's #222",
    WRAPPED_HALF,
    /^focus (?:perimeter|contrast): /,
    focus,
  ),
  // A straight 2px ring at a sub-pixel place, whole at its colour, its horizontal sides
  // antialiased across three rows, passes along its centre line, as a rounded ring does. One a
  // box clips on a side, one 1px (held to its pixels), one under 3:1, and one a neighbour covers
  // still fail, one finding each on its own stop.
  goodFile('straight-sub-pixel', 'focus-straight.html', 'focus', focus),
  builtCase(
    'straight-clipped',
    'focus',
    'tests/quality/fixtures/a11y/focus-straight.html, with a square plate a box clips along its right side',
    STRAIGHT_CLIPPED,
    /^focus perimeter: \d+ of \d+ points/,
    onePerStop(focus, ['#clipped']),
  ),
  builtCase(
    'straight-thin',
    'focus',
    'tests/quality/fixtures/a11y/focus-straight.html, with a second plate whose straight ring is 1px',
    STRAIGHT_THIN,
    /^focus (?:perimeter|contrast): /,
    onePerStop(focus, ['#thin']),
  ),
  builtCase(
    'straight-faint',
    'focus',
    'tests/quality/fixtures/a11y/focus-straight.html, with a second plate whose straight ring is 2.4:1 on the stage',
    STRAIGHT_FAINT,
    /^focus (?:perimeter|contrast): /,
    onePerStop(focus, ['#faint']),
  ),
  builtCase(
    'straight-covered',
    'focus',
    'tests/quality/fixtures/a11y/focus-straight.html, with a square plate an opaque neighbour covers along its top',
    STRAIGHT_COVERED,
    /^focus perimeter: \d+ of \d+ points/,
    onePerStop(focus, ['#covered']),
  ),
  // A straight ring the centre line reads across its whole width: one whose inner row lies on its
  // link's underline, and one whose outer row the next line's box covers, fail, whichever row
  // the line or its one-px credit reads (the lead's ruling, 3 Nov 2026). The sub-pixel case above
  // still passes: its partial rows are the ring blended over one ground.
  builtCase(
    'straight-underlined',
    'focus',
    "a page of its own: an underlined link at a 1px offset, its ring's inner bottom row on the underline",
    STRAIGHT_UNDERLINED,
    /^focus perimeter: \d+ of \d+ points/,
    onePerStop(focus, ['#underlined']),
  ),
  builtCase(
    'straight-lidded',
    'focus',
    "a page of its own: a ring whose outer bottom row the next line's box covers three quarters of",
    STRAIGHT_LIDDED,
    /^focus perimeter: \d+ of \d+ points/,
    onePerStop(focus, ['#lidded']),
  ),
  // A skip link shown only while it has focus isn't focused again after the blur, and the walk
  // goes on from it: no trap, every stop reached, every ring whole.
  goodFile('shown-on-focus', 'focus-only-shown.html', 'focus', (page) =>
    keyboardFindings(page, { focus: true }),
  ),
  // A menu open only on :focus-within hides with its items on the blur, so the clips show it
  // opening, not their rings: each item with no ring is unresolved, never passed.
  builtCase(
    'within-menu',
    'focus',
    'tests/quality/fixtures/a11y/focus-only-shown.html, with a :focus-within menu whose items have outline: none',
    MENU_WITHIN,
    /^focus visible: unresolved: the blur hid it with what holds it/,
    focus,
  ),
  // So does a dropdown moved off-screen until :focus-within, and a menu whose items are
  // visibility: hidden until then: each item with no ring is unresolved.
  builtCase(
    'offscreen-menu',
    'focus',
    'tests/quality/fixtures/a11y/focus-only-shown.html, with a dropdown at left: -9999px until :focus-within, its items outline: none',
    MENU_OFFSCREEN,
    /^focus visible: unresolved: the blur hid it with what holds it/,
    focus,
  ),
  builtCase(
    'invisible-items',
    'focus',
    'tests/quality/fixtures/a11y/focus-only-shown.html, with a menu whose items are visibility: hidden until :focus-within, outline: none',
    MENU_INVISIBLE,
    /^focus visible: unresolved: the blur hid it by its own visibility/,
    focus,
  ),
  // So do items opacity: 0 until :focus-within, and a link a padded panel's content-visibility
  // skips once focus leaves it.
  builtCase(
    'transparent-items',
    'focus',
    'tests/quality/fixtures/a11y/focus-only-shown.html, with a menu whose items are opacity: 0 until :focus-within, outline: none',
    MENU_TRANSPARENT,
    /^focus visible: unresolved: the blur hid it by its own visibility, opacity/,
    focus,
  ),
  builtCase(
    'skipped-content',
    'focus',
    'tests/quality/fixtures/a11y/focus-only-shown.html, with a padded panel content-visibility: hidden until :focus-within, its link outline: none',
    PANEL_SKIPPED,
    /^focus visible: unresolved: the blur hid it by its own visibility, opacity, or a skipped content-visibility/,
    focus,
  ),
  // A skip link with no ring in an off-screen sr-only wrapper it grows into view on :focus-within
  // is its own indicator; the same wrapper left off-screen on focus is a stop focused out of view.
  {
    ...goodFile('skip-sr-only', 'focus-only-shown.html', 'focus', (page) =>
      keyboardFindings(page, { focus: true }),
    ),
    input:
      'tests/quality/fixtures/a11y/focus-only-shown.html, with a ringless skip link in an off-screen sr-only wrapper it grows into view on :focus-within',
    run: () => onPage(skipSrOnly(false), (page) => keyboardFindings(page, { focus: true })),
  },
  builtCase(
    'skip-sr-only-stays',
    'focus',
    'tests/quality/fixtures/a11y/focus-only-shown.html, with a ringless skip link in an off-screen sr-only wrapper that stays off-screen on focus',
    skipSrOnly(true),
    /^keyboard hidden-focusable: it has focus outside the viewport/,
    (page) => keyboardFindings(page, { focus: true }),
  ),
  // A link that refocusing doesn't give focus back to is unresolved: the walk lost its place.
  builtCase(
    'gone-on-blur',
    'focus',
    "tests/quality/fixtures/a11y/focus-only-shown.html, with a link that loses its href when it's blurred",
    GONE_ON_BLUR,
    /^focus visible: unresolved: focus didn't come back/,
    focus,
  ),
  // A link the clearing scroll takes out of view is unresolved, never passed out of the shot.
  {
    ...bad('scrolled-away', 'focus-scrolled-away.html', 'focus', 'visible', focus),
    reason: /^focus visible: unresolved: scrolling it clear of .*took it out of the viewport/,
  },
  // Rounded rings read in the browser: a 50% circle, a 999px one CSS scales to 60px, and a 50%
  // ellipse pass, held to their rounded paths, and the probe reads each corner as computed.
  goodFile('rounded', 'focus-rounded.html', 'focus', focus),
  goodFile('rounded-read', 'focus-rounded.html', 'focus', roundedReads),
  {
    ...good('focus', focus),
    id: 'focus/ring-set-out',
    input: 'tests/quality/fixtures/a11y/focus-offset.html',
    run: () => onPage('focus-offset.html', focus),
  },
  good('focus', focus),
  bad('fixed-footer', 'occlusion.html', 'occlusion', 'obscured', occlusion),
  // The landscape pass reads the page once its enhancements have mounted or failed (push 3): a
  // fixed footer a lazy enhancement mounts 750 ms after load covers the focus stop at the phone's
  // viewport turned, 844x390. Read at the load event, as it was, the footer isn't there yet.
  builtCase(
    'late-occluder',
    'occlusion',
    `A fixed footer a lazy chunk mounts ${LAZY_DELAY_MS} ms after load, over a focus stop, in the landscape pass at 844x390`,
    LATE_OCCLUDER,
    /^occlusion obscured: /,
    (page) => landscapeOcclusionFindings(page, '/', { width: 390, height: 844 }, false),
    {
      chunk: LATE_OCCLUDER_CHUNK,
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  ),
  bad('pointer-events-footer', 'occlusion-pointer.html', 'occlusion', 'obscured', occlusion),
  bad('scroll-shown-footer', 'occlusion-scroll.html', 'occlusion', 'obscured', occlusion),
  {
    ...good('occlusion', occlusion),
    id: 'occlusion/grain-overlay',
    input: 'tests/quality/fixtures/a11y/occlusion-grain.html',
    run: () => onPage('occlusion-grain.html', occlusion),
  },
  // A stop that reads covered is judged again once the page holds still: one the page brings out
  // from under its header after focus passes, and so does one under a grain whose own stripes ran
  // between the two shots that tell whether the grain hides it. One that comes to rest under the
  // header still fails.
  {
    id: 'occlusion/glides-clear',
    gate: 'occlusion',
    input:
      'a link under a fixed header as it takes focus, which the page then brings down clear of it',
    expect: 'pass',
    browser: true,
    run: () => onPage(glidesClear(200), occlusion),
  },
  builtCase(
    'glides-short',
    'occlusion',
    'the same link, which comes to rest still under the header',
    glidesClear(60),
    /^occlusion obscured: /,
    onePerStop(occlusion, ['#under']),
  ),
  // The second read clears a stop only when the page held still and focus is still on it. One whose
  // page moves focus on, and the band off its place, keeps its first read, as does one whose page
  // never holds still once the band has gone: each fails, never passing on a read of another box.
  builtCase(
    'focus-moves-on',
    'occlusion',
    'a page of its own: a link an 85% band covers as it takes focus, after which the page moves focus on and scrolls the band 80px off its place',
    LEFT_UNDER('moves'),
    /^occlusion obscured: .* focus left it before it could be read again$/,
    onePerStop(occlusion, ['#under']),
  ),
  builtCase(
    'never-rests-under',
    'occlusion',
    'a page of its own: a link an 85% band covers as it takes focus, after which the band goes and the link sways for good',
    LEFT_UNDER('sways'),
    /^occlusion obscured: .* the page didn't hold still within \d+ ms for it to be read again$/,
    onePerStop(occlusion, ['#under']),
  ),
  {
    id: 'occlusion/grain-over-motion',
    gate: 'occlusion',
    input:
      'a link under a grain at 3%, its own stripes running for half a second from its focus on',
    expect: 'pass',
    browser: true,
    run: () => onPage(GRAIN_OVER_MOTION, occlusion),
  },
  good('occlusion', occlusion),
  {
    ...bad('no-escape', 'dialog-escape.html', 'keyboard', 'escape', overlays),
    id: 'keyboard/dialog-no-escape',
  },
  {
    ...bad('focus-lost', 'dialog-return.html', 'keyboard', 'focus-return', overlays),
    id: 'keyboard/dialog-focus-lost',
  },
  {
    ...bad('leak', 'dialog-leak.html', 'keyboard', 'containment', overlays),
    id: 'keyboard/dialog-leak',
  },
  {
    ...bad('slow', 'dialog-slow.html', 'keyboard', 'escape', overlays),
    id: 'keyboard/dialog-slow',
  },
  // What a control opens is read two frames after it first shows, or its control says so: focus that
  // goes in a frame later is in it, and a dialog that shows a frame after its control says it's open
  // is checked as a dialog, not taken for a disclosure and shut.
  {
    id: 'keyboard/dialog-late-focus',
    gate: 'keyboard',
    input: 'a dialog that shows as the check looks for it, focus going in two frames later',
    expect: 'pass',
    browser: true,
    run: () => onPage(LATE_FOCUS, overlaysAsTheyCome),
  },
  builtCase(
    'dialog-late',
    'keyboard',
    "a control that says it's open as the check looks, its dialog, which Escape doesn't close, two frames later",
    LATE_DIALOG,
    /^keyboard escape: /,
    overlaysAsTheyCome,
  ),
  builtCase(
    'too-many-triggers',
    'runner',
    'a page with 21 controls that toggle something, past the 20 the check takes',
    MANY_TRIGGERS,
    /^runner coverage: 21 on the page, so 1 went unchecked$/,
    overlays,
  ),
  { ...good('keyboard', overlays), id: 'keyboard/dialog-good' },
  bad('hover-only', 'hover-only.html', 'hover', 'parity', hoverFindings),
  bad('title-only', 'title-only.html', 'hover', 'title-only', hoverFindings),
  builtCase(
    'too-many-hovers',
    'hover',
    'a page with 46 :hover subjects, past the 40 the check takes, the one that reveals content last',
    MANY_HOVERS,
    /^(?:runner coverage: 46 on the page, so 6 went unchecked|hover parity: .*)$/,
    hoverFindings,
  ),
  {
    id: 'hover/many-links-one-rule',
    gate: 'hover',
    input:
      'sixty links under one :hover rule that styles only the link, past the 40 the check takes',
    expect: 'pass',
    browser: true,
    run: () => onPage(MANY_LINKS, hoverFindings),
  },
  {
    id: 'hover/nav-of-reveals',
    gate: 'hover',
    input:
      'a nav of three links that each name what they hold on hover or focus, the nav quieting the others on hover',
    expect: 'pass',
    browser: true,
    run: () => onPage(NAV_REVEALS, hoverFindings),
  },
  builtCase(
    'nav-hover-only',
    'hover',
    'a nav of three links that each name what they hold on hover alone, the nav quieting the others on hover',
    NAV_HOVER_ONLY,
    /^hover parity: .*$/,
    hoverFindings,
  ),
  good('hover', hoverFindings),
  bad('fixed-width', 'reflow-wide.html', 'reflow', 'reflow|zoom', (page) =>
    reflowFindings(page, '/'),
  ),
  bad('clipped', 'reflow-clipped.html', 'reflow', 'reflow|zoom|root-text', (page) =>
    reflowFindings(page, '/'),
  ),
  bad('wider-than-320', 'reflow-narrow.html', 'reflow', 'reflow', (page) =>
    reflowFindings(page, '/'),
  ),
  bad('undeclared-scroller', 'reflow-scroller.html', 'reflow', 'reflow|zoom|root-text', (page) =>
    reflowFindings(page, '/'),
  ),
  // A visually hidden heading's words, a span inside a 1px clipped box, are no clip finding
  // (by clip-path and by clip); a visible heading its own box cuts is, and so is a box only one
  // way small, which shows a sliver of what it holds.
  goodFile('sr-only', 'reflow-sr-only.html', 'reflow', (page) => reflowFindings(page, '/')),
  bad('clipped-heading', 'reflow-clipped-heading.html', 'reflow', 'reflow|zoom|root-text', (page) =>
    reflowFindings(page, '/'),
  ),
  bad('sliver', 'reflow-sliver.html', 'reflow', 'reflow|zoom|root-text', (page) =>
    reflowFindings(page, '/'),
  ),
  // #301: a label its entrance holds transparent for 1.5 s after load, which then runs out past
  // the window's start. Each condition reads once the page's finite animations have ended, so
  // when a cell reads never decides whether late-entering text is judged.
  bad('late-entrance', 'reflow-late-entrance.html', 'reflow', 'reflow|zoom|root-text', (page) =>
    reflowFindings(page, '/'),
  ),
  // And that wait has an end on a cell's page, whose Date is pinned: a page that starts a finite
  // animation each time one ends is read as it stands once the limit is up.
  {
    id: 'reflow/entrance-without-end',
    gate: 'reflow',
    input: 'a finite animation started again each time it ends, on a page whose Date is pinned',
    expect: 'pass',
    browser: true,
    run: () =>
      onPage(RESTARTED_ENTRANCE, async (page) => {
        await pinPageClock(page);
        const ended = await Promise.race([
          animationsEnded(page, 500),
          new Promise<'waiting'>((done) => setTimeout(() => done('waiting'), 5_000)),
        ]);
        return ended === false
          ? []
          : [
              {
                gate: 'meta',
                rule: 'unbounded',
                actual:
                  ended === true
                    ? 'the wait says the animations ended'
                    : 'the wait was still running 5 s after a 500 ms limit',
              },
            ];
      }),
  },
  // Nor does it wait out the limit on an animation that has ended with its finished promise
  // unsettled, as Chromium leaves some of Schematic's: it goes by the playState.
  {
    id: 'reflow/entrance-unsettled',
    gate: 'reflow',
    input: 'a 200 ms animation whose finished promise never settles',
    expect: 'pass',
    browser: true,
    run: () =>
      onPage(UNSETTLED_ENTRANCE, async (page) => {
        const start = performance.now();
        const ended = await animationsEnded(page, 5_000);
        const took = performance.now() - start;
        return ended && took < 4_000
          ? []
          : [
              {
                gate: 'meta',
                rule: 'unsettled',
                actual: `the wait answered ${ended} after ${Math.round(took)} ms of a 5 s limit`,
              },
            ];
      }),
  },
  good('reflow', (page) => reflowFindings(page, '/')),
  // Each reflow condition's reload reads the page once its enhancements have mounted or failed,
  // and only then switches the root text (the coordinator, 7 Nov 2026, push 3, for row 50's
  // race): a lazy enhancement that lands 750 ms after load and puts an 1100 px block on the page
  // (sized from the root font as it mounts) scrolls it sideways at 320, at 200% zoom and at 200%
  // root text, and a record names the block under each. Read at the load event, as it was, the
  // block isn't there yet; mounted after the root-text switch, it's 550 px, which 1024 holds.
  builtCase(
    'late-overflow',
    'reflow',
    `${LATE_WIDE_WHAT}, which a lazy chunk mounts ${LAZY_DELAY_MS} ms after load, under each reflow condition`,
    LATE_WIDE,
    /^reflow (?:reflow|zoom|root-text): /,
    // And the root-text switch itself happens (push 3 r3, 3a): #root-wide, 40rem, fits 1024 only
    // at 100% root text, so a root-text record must name it.
    namingUnder(
      '#root-wide',
      ['root-text'],
      namingUnder('#late-wide', ['reflow', 'zoom', 'root-text'], (page) =>
        reflowFindings(page, '/'),
      ),
    ),
    { chunk: LATE_WIDE_CHUNK },
  ),
  // A page whose enhancements never settle is no skip (push 3 r2, F2 and F4): each reflow
  // condition records STILL_ENHANCING, one each by its rule and at its own viewport, and so does
  // the landscape pass, at the phone's viewport turned. Each waits out BUSY_LIMIT_MS.
  builtCase(
    'never-enhanced',
    'reflow',
    'A lazy enhancement whose chunk never comes, under each reflow condition',
    NEVER_ENHANCED,
    /^runner enhanced: /,
    exactlyRunner(
      reflowConditions().map((condition) => ({
        rule: 'enhanced',
        expected: `the page's enhancements mount or fail under ${condition.rule}`,
        viewport: condition.id,
      })),
      (page) => reflowFindings(page, '/'),
    ),
    { chunk: 'never' },
  ),
  builtCase(
    'landscape-never-enhanced',
    'occlusion',
    'A lazy enhancement whose chunk never comes, in the landscape pass at 844x390',
    NEVER_ENHANCED,
    /^runner enhanced: /,
    exactlyRunner(
      [
        {
          rule: 'enhanced',
          expected: "the page's enhancements mount or fail under landscape occlusion",
          viewport: '844x390',
        },
      ],
      (page) => landscapeOcclusionFindings(page, '/', { width: 390, height: 844 }, false),
    ),
    { chunk: 'never', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  ),
  // And a page that never settles is STILL_BUSY there (push 3 r2, F3), at 844x390.
  builtCase(
    'landscape-still-busy',
    'occlusion',
    'A page busy for good, in the landscape pass at 844x390',
    ALWAYS_BUSY,
    /^runner settled: /,
    exactlyRunner(
      [
        {
          rule: 'settled',
          expected: 'the page settles under landscape occlusion',
          viewport: '844x390',
        },
      ],
      (page) => landscapeOcclusionFindings(page, '/', { width: 390, height: 844 }, false),
    ),
    { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  ),
  // Each reflow reload waits out React's Suspense retry when the page changed during the wait
  // (the coordinator, 7 Nov 2026, push 3 r2 F1): a chunk that lands and then commits its content
  // 300 ms later, as React.lazy does with no hold, still scrolls the page sideways under each
  // reflow condition, and a record names the block under each.
  builtCase(
    'suspense-retry',
    'reflow',
    `A 1400 px wide block a lazy chunk commits 300 ms after it lands (FALLBACK_THROTTLE_MS in next@16.4.1's vendored React 19.3 canary); this case takes the worst case, a reveal 300 ms after the land, under each reflow condition`,
    LATE_WIDE,
    /^reflow (?:reflow|zoom|root-text): /,
    namingUnder('#late-retry', ['reflow', 'zoom', 'root-text'], (page) =>
      reflowFindings(page, '/'),
    ),
    { chunk: RETRY_WIDE_CHUNK },
  ),
  // And when the chunk landed before the wait began (push 3 r3, item 1): asked for as the page
  // parses and served at once, it's in before the load event, and the floor starts from when it
  // finished, so its block, 300 ms later, is read under each reflow condition.
  builtCase(
    'suspense-retry-early',
    'reflow',
    'A 1400 px block a lazy chunk that landed before the wait commits 300 ms after it runs, under each reflow condition',
    EARLY_RETRY,
    /^reflow (?:reflow|zoom|root-text): /,
    namingUnder('#early-retry', ['reflow', 'zoom', 'root-text'], (page) =>
      reflowFindings(page, '/'),
    ),
    { chunk: EARLY_RETRY_CHUNK },
  ),
  // Its twin, whose chunk's element goes once it has run (push 3 r4, item 1): the same block, read
  // under each reflow condition, whichever way the runtime leaves the element.
  builtCase(
    'suspense-retry-early-removed-tag',
    'reflow',
    "suspense-retry-early's page, its chunk's element removed once it has run, under each reflow condition",
    EARLY_RETRY_REMOVED,
    /^reflow (?:reflow|zoom|root-text): /,
    namingUnder('#early-retry', ['reflow', 'zoom', 'root-text'], (page) =>
      reflowFindings(page, '/'),
    ),
    { chunk: EARLY_RETRY_CHUNK },
  ),
  // And a chunk that failed before the wait (push 3 r5, item 4): Turbopack's runtime asks for it
  // again 200 to 600 ms later, so a failed chunk's floor holds past the runtime's longest retry and
  // the commit margin, and the block the retried chunk commits 300 ms after it runs is read under
  // each reflow condition: asked again at +250, and at +590, near the runtime's longest.
  ...([250, 590] as const).map((retryMs) =>
    builtCase(
      `suspense-retry-failed-${retryMs}`,
      'reflow',
      `A 1400 px block a lazy chunk commits 300 ms after it runs, the chunk having failed before the wait and been asked for again ${retryMs} ms later, under each reflow condition`,
      failedRetry(retryMs),
      /^reflow (?:reflow|zoom|root-text): /,
      namingUnder('#failed-retry', ['reflow', 'zoom', 'root-text'], (page) =>
        reflowFindings(page, '/'),
      ),
      { chunk: FAILED_RETRY_CHUNK },
    ),
  ),
  // And the network-level twin (push 3 r5c, item 2): the chunk's first ask is aborted, so
  // Playwright reports requestfailed, not a response, and the retry at +590 is read the same way.
  builtCase(
    'suspense-retry-aborted-590',
    'reflow',
    'A 1400 px block a lazy chunk commits 300 ms after it runs, the chunk having failed at the network before the wait and been asked for again 590 ms later, under each reflow condition',
    failedRetry(590, 'abort'),
    /^reflow (?:reflow|zoom|root-text): /,
    namingUnder('#failed-retry', ['reflow', 'zoom', 'root-text'], (page) =>
      reflowFindings(page, '/'),
    ),
    { chunk: FAILED_RETRY_CHUNK, abortFirst: true },
  ),
  // And two chunks in before the wait (push 3 r4, item 1): the floor starts from the later, so
  // the block it commits 300 ms after it runs is read under each reflow condition.
  builtCase(
    'suspense-retry-two-early',
    'reflow',
    'A 1400 px block the later of two chunks that landed before the wait commits 300 ms after it runs, the first 400 ms before it, under each reflow condition',
    TWO_EARLY,
    /^reflow (?:reflow|zoom|root-text): /,
    namingUnder('#early-second', ['reflow', 'zoom', 'root-text'], (page) =>
      reflowFindings(page, '/'),
    ),
    { chunk: TWO_EARLY_CHUNK },
  ),
  // And a page held, then flipped, with a second change inside the floor (push 3 r3, item 2): the
  // floor starts at the flip's change, not only at a request in flight, and starts again at a
  // change seen once it has run, so both islands' blocks are read under each reflow condition.
  // And a third change, a chunk alone inside the second floor (push 3 r4, item 1): a script
  // request started and finished between two polls, no island changing, starts the floor again.
  builtCase(
    'held-flip',
    'reflow',
    'A page held to +200 ms, its first island live at +100 and its second at +500, each committing a 1400 px block 300 ms after, and a chunk alone asked for at +900 and served 100 ms later, committing a third 300 ms after it runs, under each reflow condition',
    HELD_FLIP,
    /^reflow (?:reflow|zoom|root-text): /,
    namingUnder(
      '#held-a',
      ['reflow', 'zoom', 'root-text'],
      namingUnder(
        '#held-b',
        ['reflow', 'zoom', 'root-text'],
        namingUnder('#held-c', ['reflow', 'zoom', 'root-text'], (page) =>
          reflowFindings(page, '/'),
        ),
      ),
    ),
    { chunk: HELD_FLIP_CHUNK },
  ),
  bad('needs-hover', 'inventory.html', 'inventory', 'content', inventory),
  good('inventory', inventory),
  // Print reads the page from the top, where the baseline was read: a running head a script
  // keeps in step with the scroll says what it said then.
  {
    id: 'inventory/running-head',
    gate: 'inventory',
    input:
      'tests/quality/fixtures/a11y/inventory-running-head.html, its print read after the page was left scrolled to its end',
    expect: 'pass',
    browser: true,
    run: () => onPage('inventory-running-head.html', printAfterScroll),
  },
  // The cell's baseline is read before the contrast sampler moves the page, not after: a live
  // status that names the panel a strip rests on, which the sampler scrolls to its far end, says
  // there what each condition's reload says.
  {
    id: 'inventory/scroll-status',
    gate: 'inventory',
    input:
      "tests/quality/fixtures/a11y/inventory-scroll-status.html, through runPass()'s default row at 1440x900",
    expect: 'pass',
    browser: true,
    run: () => onPage('inventory-scroll-status.html', defaultPassContent),
  },
  // A reload reads the page once its enhancements have mounted or failed: a button a lazy
  // chunk reveals after load is there under each condition, as it was for the baseline.
  {
    id: 'inventory/lazy-reveal',
    gate: 'inventory',
    input:
      'a type=button hidden in the server markup, which a lazy chunk served 750 ms late reveals 400 ms after it lands, the page idle between',
    expect: 'pass',
    browser: true,
    run: () =>
      onPage(
        lazyReveal('A lazy button', '<button type="button" hidden data-lazy>jump</button>'),
        revealed(inventory),
        { chunk: REVEAL },
      ),
  },
  // And one whose chunk never comes is no read: past BUSY_LIMIT_MS the cell fails, saying so,
  // and naming what held it (row 109's ruling): that one chunk in flight in the main frame; the
  // island live already as the wait began, or going live after (its timer after load may fire
  // either side of the wait's first read); nothing pending; and the floor past the end.
  builtCase(
    'lazy-never',
    'runner',
    'a lazy chunk the stand-in never serves, under the touch condition',
    lazyReveal('A chunk that never comes', '<button type="button" hidden data-lazy>jump</button>'),
    new RegExp(
      `^runner enhanced: ${STILL_ENHANCING.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}; held by ` +
        '1 script in flight \\(/[^ ,()]+, main frame\\), ' +
        'the last started \\d+ ms before the end \\(/[^ ,()]+\\), ' +
        'islands (unchanged|changed \\(reveal markup to live\\)), 0 marked pending, ' +
        'the floor \\d+ ms past the end$',
    ),
    touchInventory,
    { chunk: 'never' },
  ),
  bad('needs-canvas', 'enhancement.html', 'enhancement', 'semantics|navigation', enhancement),
  good('enhancement', enhancement),
  // Failed enhancement lets the page's own chunks through (push 3 r5, item 4): its HTML names
  // OWN_CHUNK, which renders a link, and a lazy chunk reveals a button after load. Only the lazy
  // chunk is blocked, the own chunk's link is there, and the button may wait for its script.
  {
    id: 'enhancement/own-chunk',
    gate: 'enhancement',
    input:
      'a page whose HTML names its own chunk (a link it renders) and loads a lazy one (a button it reveals), under failed enhancement',
    expect: 'pass',
    browser: true,
    run: () => onPage(OWN_AND_LAZY, ownChunkThrough, { own: OWN_MAIN, chunk: OWN_LAZY_CHUNK }),
  },
  // Under failed enhancement a button that submits nothing may wait for its script, as
  // without JavaScript: Shell's jump buttons, hidden until the palette mounts.
  {
    id: 'enhancement/lazy-button',
    gate: 'enhancement',
    input:
      'a type=button hidden in the server markup, which a lazy chunk reveals, under failed enhancement',
    expect: 'pass',
    browser: true,
    run: () =>
      onPage(
        lazyReveal('A lazy button', '<button type="button" hidden data-lazy>jump</button>'),
        revealedEnhancement,
        { chunk: REVEAL },
      ),
  },
  // Nothing broader: a link, a text field, or a submit button it hides is still missing.
  ...(
    [
      ['lazy-link', '<a href="/elsewhere" hidden data-lazy>Elsewhere</a>'],
      ['lazy-input', '<label>Search <input type="text" hidden data-lazy></label>'],
      [
        'lazy-submit',
        '<form action="/"><button type="submit" hidden data-lazy>Send</button></form>',
      ],
    ] as const
  ).map(([id, control]) =>
    builtCase(
      id,
      'enhancement',
      `${control}, hidden in the server markup, which a lazy chunk reveals, under failed enhancement`,
      lazyReveal(`A lazy ${id.slice(5)}`, control),
      /^enhancement semantics: 1 field\(s\) missing, here (?:link|control): /,
      revealedEnhancement,
      { chunk: REVEAL },
    ),
  ),
  // And a reveal past the floor (push 3 r5): the helper waits for it on its own load, so the
  // baseline holds the link and failed enhancement still finds it missing. Without that wait, the
  // case gives "baseline missed the revealed control", never a silent pass.
  builtCase(
    'lazy-link-late-reveal',
    'enhancement',
    '<a href="/elsewhere" hidden data-lazy>Elsewhere</a>, hidden in the server markup, which a lazy chunk reveals 900 ms after it lands, past the floor, under failed enhancement',
    lazyReveal('A late lazy link', '<a href="/elsewhere" hidden data-lazy>Elsewhere</a>'),
    /^enhancement semantics: 1 field\(s\) missing, here link: /,
    revealedEnhancement,
    { chunk: REVEAL_LATE },
  ),
  // A button that submits nothing goes with its own label: a block that holds nothing else, as
  // Flux's Copy email holds its <p>, isn't missing without JavaScript, under failed enhancement,
  // or in print (lead, 1 Nov 2026).
  {
    id: 'inventory/button-label',
    gate: 'inventory',
    input: `${BUTTON_LABEL}, which a lazy chunk reveals and print hides, without JavaScript and in print`,
    expect: 'pass',
    browser: true,
    run: () =>
      onPage(
        lazyReveal('A button label', BUTTON_LABEL, PRINT_HIDES),
        revealed(scriptlessInventory),
        {
          chunk: REVEAL,
        },
      ),
  },
  {
    id: 'enhancement/button-label',
    gate: 'enhancement',
    input: `${BUTTON_LABEL}, which a lazy chunk reveals, under failed enhancement`,
    expect: 'pass',
    browser: true,
    run: () =>
      onPage(lazyReveal('A button label', BUTTON_LABEL, PRINT_HIDES), revealedEnhancement, {
        chunk: REVEAL,
      }),
  },
  // A same-document skip link is a control, and a block of such controls and a short label of its
  // own goes with them: Swiss's Back to the top, alone and in its colophon cell, isn't missing
  // without JavaScript, under failed enhancement, or in print (lead, 1 Nov 2026).
  ...(
    [
      ['skip-link', 'A skip link', SKIP_LINK],
      ['control-label', 'A control label', CONTROL_LABEL],
      // Words only live script sets, on a live status marked data-script-only, go the same way
      // (lead, 3 Nov 2026, for HC's position status; only on a live status, 6 Nov 2026).
      ['script-only', 'A script-only status', SCRIPT_ONLY],
      ['script-only-live', 'A script-only live region', SCRIPT_ONLY_LIVE],
      // Live as ARIA reads it (the coordinator, 7 Nov 2026, F2): an empty aria-live is the
      // role's default, so a status stays live; and aria-live is read trimmed, in lower case.
      [
        'script-only-status-empty-live',
        'A script-only status with an empty aria-live',
        '<p role="status" aria-live="" data-script-only hidden data-lazy data-words="Opening, 1 of 21"></p>',
      ],
      [
        'script-only-live-cased',
        'A script-only live region whose aria-live is " Polite "',
        '<p aria-live=" Polite " data-script-only hidden data-lazy data-words="Opening, 1 of 21"></p>',
      ],
    ] as const
  ).flatMap(([id, what, html]): MetaCase[] => [
    {
      id: `inventory/${id}`,
      gate: 'inventory',
      input: `${what}, ${html}, which a lazy chunk reveals and print hides, without JavaScript and in print`,
      expect: 'pass',
      browser: true,
      run: () =>
        onPage(lazyReveal(what, html, PRINT_HIDES), revealed(scriptlessInventory), {
          chunk: REVEAL,
        }),
    },
    {
      id: `enhancement/${id}`,
      gate: 'enhancement',
      input: `${what}, ${html}, which a lazy chunk reveals, under failed enhancement`,
      expect: 'pass',
      browser: true,
      run: () =>
        onPage(lazyReveal(what, html, PRINT_HIDES), revealedEnhancement, { chunk: REVEAL }),
    },
  ]),
  // Nothing broader: a paragraph, a link's text, a submit button's label, or a link styled as a
  // button, hidden the same way, is still missing, each field of it, under each condition; and so
  // are a link to a section, a paragraph of its own words beside a button, a short label beside
  // a real link, the status unmarked, the mark on an ordinary element or an aria-live="off" one,
  // and a link, a heading or a control inside a script-only status.
  ...[...LABEL_GUARDS, ...SKIP_GUARDS, ...SCRIPT_GUARDS].flatMap(
    ({ id, what, html, scriptless, print }) => [
      builtCase(
        id,
        'inventory',
        `${what}, ${html}, which a lazy chunk reveals and print hides, without JavaScript and in print`,
        lazyReveal(what, html, PRINT_HIDES),
        missingFields('inventory content', { 'no-javascript': scriptless, print }),
        missingUnder(['no-javascript', 'print'], revealed(scriptlessInventory)),
        { chunk: REVEAL },
      ),
      builtCase(
        id,
        'enhancement',
        `${what}, ${html}, which a lazy chunk reveals, under failed enhancement`,
        lazyReveal(what, html, PRINT_HIDES),
        missingFields('enhancement semantics', { 'failed enhancement': scriptless }),
        missingUnder(['failed enhancement'], revealedEnhancement),
        { chunk: REVEAL },
      ),
    ],
  ),
  // The mark can't excuse the server's own words (the coordinator, 6 Nov 2026): a live status
  // marked data-script-only that holds words without JavaScript is a finding of its own, by name,
  // though nothing is missing under any condition. One record, though the words are also a
  // script-only field the page shows (below): one per element.
  builtCase(
    'script-only-server-words',
    'inventory',
    'A status marked data-script-only whose words the server renders, without JavaScript and in print',
    lazyReveal(
      'A script-only status',
      '<p role="status" data-script-only data-lazy>Opening, 1 of 21</p>',
      PRINT_HIDES,
    ),
    scriptOnlyText('Opening, 1 of 21'),
    revealed(scriptlessInventory),
    { chunk: REVEAL },
  ),
  // And when the server hides the status it fills (the coordinator, 7 Nov 2026): the words are
  // the server's, shown or not.
  builtCase(
    'script-only-hidden-server-words',
    'inventory',
    'A hidden status marked data-script-only whose words the server renders, without JavaScript and in print',
    lazyReveal(
      'A hidden script-only status',
      '<p role="status" data-script-only hidden data-lazy>Opening, 1 of 21</p>',
      PRINT_HIDES,
    ),
    scriptOnlyText('Opening, 1 of 21'),
    revealed(scriptlessInventory),
    { chunk: REVEAL },
  ),
  // The same on a marked aria-live region (the coordinator, 7 Nov 2026, F3).
  builtCase(
    'script-only-live-server-words',
    'inventory',
    'A live region marked data-script-only whose words the server renders, without JavaScript and in print',
    lazyReveal(
      'A script-only live region',
      '<p aria-live="polite" data-script-only data-lazy hidden>Opening, 1 of 21</p>',
      PRINT_HIDES,
    ),
    scriptOnlyText('Opening, 1 of 21'),
    revealed(scriptlessInventory),
    { chunk: REVEAL },
  ),
  // On a surface that needs its script, too, whose notice stands in for its content without
  // JavaScript (the coordinator, 7 Nov 2026, F6): a marked status with the server's words is a
  // finding there as well.
  builtCase(
    'script-only-requires-script',
    'inventory',
    'A page that needs JavaScript, and says so, with a status marked data-script-only whose words the server renders, without JavaScript',
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>A page that needs JavaScript</title></head><body><a href="#content">Skip to the task</a><h1>Portfolio Studio</h1><main><div id="content" tabindex="-1"><noscript><p>Studio needs JavaScript. Turn it on, then reload.</p></noscript></div><p role="status" data-script-only>Saved 2 minutes ago</p></main></body></html>`,
    scriptOnlyText('Saved 2 minutes ago'),
    async (page) => inventoryFindings(page, '/', await baseline(page), ['no-javascript'], true),
  ),
  // Judged against the page with its script (the coordinator, 7 Nov 2026, F1): a `script-only:`
  // field of the baseline that the page without JavaScript still shows, as any kind, is the
  // server's words, whatever the server's markup marks. So it holds words a script makes a live
  // status, marks, or moves into a marked status, each one record.
  ...(
    [
      [
        'script-only-role-by-script',
        'Server words, marked, that the script makes a status (role added after mount)',
        '<p data-script-only data-later data-role="status">Scenes run left to right.</p>',
        'Scenes run left to right.',
      ],
      [
        'script-only-mark-by-script',
        'A server status whose words the script marks data-script-only',
        '<p role="status" data-later data-mark>Opening, 1 of 21</p>',
        'Opening, 1 of 21',
      ],
      [
        'script-only-moved',
        'Server words the script moves into an empty marked status',
        '<div role="status" data-script-only id="position"></div><p data-later data-move-into="#position">Opening, 1 of 21</p>',
        'Opening, 1 of 21',
      ],
    ] as const
  ).map(([id, what, html, words]) =>
    builtCase(
      id,
      'inventory',
      `${what}, ${html}, without JavaScript and in print`,
      lazyReveal(what, `${html}${LATER_ANCHOR}`, PRINT_HIDES),
      scriptOnlyText(words),
      revealed(scriptlessInventory),
      { chunk: REVEAL },
    ),
  ),
  // A page that declares nothing is read after its skip link is followed, as a visitor has it.
  bad('skip-changes', 'enhancement-skip-changes.html', 'enhancement', 'semantics', enhancement),
  // A Studio surface that declares requiresScript: with JavaScript off it says so in #content.
  bad(
    'no-javascript-silent',
    'no-javascript-silent.html',
    'enhancement',
    'notice',
    scriptRequired,
    {
      noScript: true,
    },
  ),
  // Its notice is shown, says it needs JavaScript, and axe reads it as a reader without it has it.
  bad(
    'no-javascript-hidden',
    'no-javascript-hidden.html',
    'enhancement',
    'notice',
    scriptRequired,
    {
      noScript: true,
    },
  ),
  bad(
    'no-javascript-unrelated',
    'no-javascript-unrelated.html',
    'enhancement',
    'notice',
    scriptRequired,
    { noScript: true },
  ),
  // And when the script it needs doesn't arrive, it says it couldn't load, and stops loading.
  bad(
    'failure-state-silent',
    'failure-state-silent.html',
    'enhancement',
    'failure-state',
    failureState,
  ),
  bad(
    'failure-state-busy',
    'failure-state-busy.html',
    'enhancement',
    'failure-state',
    failureState,
  ),
  // Its alert holds a control to try again, which takes focus.
  bad(
    'failure-state-no-control',
    'failure-state-no-control.html',
    'enhancement',
    'failure-state',
    failureState,
  ),
  bad(
    'failure-state-disabled',
    'failure-state-disabled.html',
    'enhancement',
    'failure-state',
    failureState,
  ),
  bad(
    'failure-state-unnamed',
    'failure-state-unnamed.html',
    'enhancement',
    'failure-state',
    failureState,
  ),
  // A Reload a script can focus but the keyboard never reaches.
  {
    ...bad(
      'failure-state-unreachable',
      'failure-state-unreachable.html',
      'enhancement',
      'failure-state',
      failureState,
    ),
    reason: /^enhancement failure-state: its control is out of the tab order$/,
  },
  {
    id: 'enhancement/failure-state',
    gate: 'enhancement',
    input: 'tests/quality/fixtures/a11y/failure-state.html',
    expect: 'pass',
    browser: true,
    run: () => onPage('failure-state.html', failureState),
  },
  {
    id: 'enhancement/no-javascript-notice',
    gate: 'enhancement',
    input: 'tests/quality/fixtures/a11y/no-javascript-notice.html',
    expect: 'pass',
    browser: true,
    run: () =>
      onPage(
        'no-javascript-notice.html',
        async (page) => [
          // With axe, as the no-JavaScript and print conditions run it.
          ...(await scriptRequiredAxe(page)),
          // Its waiting line is hidden without script, so the page has settled.
          ...((await notBusy(page))
            ? []
            : [{ gate: 'runner', rule: 'settled', actual: STILL_BUSY } as Finding]),
        ],
        { noScript: true },
      ),
  },
  bad('spinner', 'motion-spin.html', 'motion', 'animation', motionFindings, {
    ...REDUCED,
    init: MOTION_SAMPLER,
  }),
  bad('frame-loop', 'motion-loop.html', 'motion', 'frame-loop', motionFindings, {
    ...REDUCED,
    init: MOTION_SAMPLER,
  }),
  // Row 65: a frame loop is callbacks sustained over many frames, not one late frame. A one-shot
  // repaint that a loaded shard delays into the window passes, as a single rAF and as the common
  // double rAF; the loop above stays red.
  {
    id: 'motion/one-late-frame',
    gate: 'motion',
    input: 'one requestAnimationFrame, 1.5 s after load, under reduced motion',
    expect: 'pass',
    browser: true,
    run: () => onPage(lateFrames(1), motionFindings, { ...REDUCED, init: MOTION_SAMPLER }),
  },
  {
    id: 'motion/double-raf-once',
    gate: 'motion',
    input:
      'a double requestAnimationFrame (rAF inside rAF), once, 1.5 s after load, under reduced motion',
    expect: 'pass',
    browser: true,
    run: () => onPage(lateFrames(2), motionFindings, { ...REDUCED, init: MOTION_SAMPLER }),
  },
  good('motion', motionFindings, { ...REDUCED, init: MOTION_SAMPLER }),
  // Each OS-wins signal alone: the tokens, and the hover transform.
  bad('tokens-over-os', 'os-wins-tokens.html', 'motion', 'os-wins', osWinsFindings, {
    ...REDUCED,
    init: MOTION_SAMPLER,
  }),
  bad('hover-over-os', 'os-wins-hover.html', 'motion', 'os-wins', osWinsFindings, {
    ...REDUCED,
    init: MOTION_SAMPLER,
  }),
  {
    id: 'motion/os-wins-good',
    gate: 'motion',
    input: 'tests/quality/fixtures/a11y/os-wins-good.html',
    expect: 'pass',
    browser: true,
    run: () => onPage('os-wins-good.html', osWinsFindings, { ...REDUCED, init: MOTION_SAMPLER }),
  },
  {
    id: 'motion/kill-switch',
    gate: 'motion',
    input: 'a universal !important animation and transition kill switch',
    expect: 'fail',
    reason: /^motion kill-switch: /,
    run: () => auditOutcome(KILL_SWITCH),
  },
  {
    id: 'motion/tokens',
    gate: 'motion',
    input: 'motion through the boundary tokens, and a universal rule that sets no motion',
    expect: 'pass',
    run: () => auditOutcome(TOKENS),
  },
  bad(
    'frosted',
    'transparency.html',
    'transparency',
    'backdrop-filter|opaque',
    transparencyFindings,
    { features: TRANSPARENCY },
  ),
  bad(
    'see-through-gradient',
    'transparency-gradient.html',
    'transparency',
    'opaque',
    transparencyFindings,
    { features: TRANSPARENCY },
  ),
  bad(
    'nav-over-image',
    'transparency-nav-over-image.html',
    'transparency',
    'opaque',
    transparencyFindings,
    { features: TRANSPARENCY },
  ),
  good('transparency', transparencyFindings, { features: TRANSPARENCY }),
  // An opaque surface whose focused control's ring is still moving, by script, which a
  // screenshot can't fast-forward: both fills must be read off one settled frame, or the ring's
  // antialiased corner passes for the fill showing through (KC's offer dialog under reduced
  // transparency, lead, 3 Nov 2026).
  goodFile(
    'ring-settling',
    'transparency-ring-settling.html',
    'transparency',
    transparencyFindings,
    { features: TRANSPARENCY },
  ),
  // The same surface, its ring answering the fill by script for three seconds while its pixels
  // hold still frame to frame: two equal shots aren't a settled surface while its DOM is still
  // moving (a change that repeats matched itself under load, 3 Nov 2026).
  goodFile(
    'ring-script-settling',
    'transparency-ring-script-settling.html',
    'transparency',
    transparencyFindings,
    { features: TRANSPARENCY },
  ),
  // An opaque surface whose ring's edge reads a few levels apart under the two fills, every
  // channel down, against the fills' own direction: an antialiased pixel rastered apart, as KC's
  // offer card and index dialog do now and then, isn't the fill showing through (round 3).
  goodFile('edge-jitter', 'transparency-edge-jitter.html', 'transparency', transparencyFindings, {
    features: TRANSPARENCY,
  }),
  // A surface the scroll to it sets gliding is read where it comes to rest: its box, read straight
  // after the scroll, is 60px from there, and the fills show beside it. A see-through one that
  // arrives the same way still fails.
  {
    id: 'transparency/arrival',
    gate: 'transparency',
    input:
      'an opaque surface below the fold, which glides 60px into place once the page scrolls to it',
    expect: 'pass',
    browser: true,
    run: () => onPage(arrivingSurface('#fff'), transparencyFindings, { features: TRANSPARENCY }),
  },
  builtCase(
    'arrival-see-through',
    'transparency',
    'the same surface, filled at 60%',
    arrivingSurface('rgb(255 255 255 / 0.6)'),
    /^transparency opaque: /,
    transparencyFindings,
    { features: TRANSPARENCY },
  ),
  // The same ring beside a text field in the surface, as the primitives page's decision dialog
  // and Kinetic Cosmos's index have them: a screenshot that hides the caret by writing a style on
  // every input mustn't pass for the surface moving, so it settles, inside one fill's settle time
  // (5 s; never settling waits out two), and the sign rule, not the fail-closed any-pixel one,
  // reads the ring's edge (see-through round 3b).
  {
    id: 'transparency/input-settles',
    gate: 'transparency',
    input: 'tests/quality/fixtures/a11y/transparency-input-jitter.html',
    expect: 'pass',
    browser: true,
    run: () =>
      onPage(
        'transparency-input-jitter.html',
        async (page) => {
          const started = Date.now();
          const findings = await transparencyFindings(page);
          const ms = Date.now() - started;
          return ms < 5_000
            ? findings
            : [
                ...findings,
                {
                  gate: 'transparency',
                  rule: 'settle-time',
                  expected: "the check inside one fill's settle time (5 s)",
                  actual: `${ms} ms`,
                },
              ];
        },
        { features: TRANSPARENCY },
      ),
  },
  // And a surface at 99.8% opacity, the most opaque that lets anything through, still fails:
  // its pixels move a level or two the fills' way, every channel (round 3's no-loosening guard).
  bad(
    'near-opaque',
    'transparency-near-opaque.html',
    'transparency',
    'opaque',
    transparencyFindings,
    { features: TRANSPARENCY },
  ),
  // A ring that never holds still: the finding says so, so a flaky verdict is traceable.
  {
    id: 'transparency/ring-restless',
    gate: 'transparency',
    input: 'tests/quality/fixtures/a11y/transparency-ring-restless.html',
    expect: 'fail',
    reason:
      /^transparency opaque: what is under it shows through \(the surface never held still in 5 s\)$/,
    browser: true,
    run: () =>
      onPage('transparency-ring-restless.html', transparencyFindings, { features: TRANSPARENCY }),
  },
  bad('gradient', 'contrast-gradient.html', 'contrast', 'text|large-text', contrast),
  builtCase(
    'past-forty',
    'contrast',
    'forty-five bands axe reports incomplete, and a low-contrast one after them',
    MANY_BANDS,
    /^contrast text: \d\.\d+:1 against its worst background pixel$/,
    contrast,
  ),
  good('contrast', contrast),
  // A sticky header over text isn't its background: scrolled clear, the text passes.
  goodFile('stuck', 'contrast-stuck.html', 'contrast', contrast),
  // And text at 1.00:1 that nothing covers still fails as a measure.
  builtCase(
    'faint-uncovered',
    'contrast',
    'tests/quality/fixtures/a11y/contrast-stuck.html, with text at 1.00:1 that nothing covers',
    STUCK_FAINT,
    /^contrast text: 1\.0\d:1 against its worst background pixel$/,
    contrast,
  ),
  // Text a fixed header covers wherever the page scrolls is unresolved, never a ratio.
  builtCase(
    'stuck-unresolved',
    'contrast',
    'text a fixed header covers on a page too short to scroll it clear',
    STUCK_FOR_GOOD,
    /^contrast text: unresolved: /,
    contrast,
  ),
  // A fixed panel that comes or goes with the scroll is read as it stands once the page has painted
  // where the sampler scrolled it: one that went covers nothing, and one that came is scrolled clear
  // of, as a header is. Both elements go their own path, not the batch's, which waits already.
  {
    id: 'contrast/panel-goes',
    gate: 'contrast',
    input:
      'text below the fold, on a page whose fixed panel, over all but 48px of it, goes with the scroll',
    expect: 'pass',
    browser: true,
    run: () => onPage(PANEL_GOES, contrastAlone),
  },
  {
    id: 'contrast/panel-comes',
    gate: 'contrast',
    input:
      'text below the fold, on a page whose fixed panel comes with the scroll, over where the text lands',
    expect: 'pass',
    browser: true,
    run: () => onPage(PANEL_COMES, contrastAlone),
  },
  // Once it's done, the sampler puts the page back where it was, and waits for that to paint: what
  // follows the scroll, such as Flux's bar, is then as the next check finds it.
  {
    id: 'contrast/put-back-painted',
    gate: 'contrast',
    input:
      'a page that notes where it painted, back at its top after its text below the fold is read by the batch',
    expect: 'pass',
    browser: true,
    run: () => onPage(NOTES_SCROLL, handedBackPainted(contrast)),
  },
  {
    id: 'contrast/put-back-painted-alone',
    gate: 'contrast',
    input: 'the same page, its text read on its own path',
    expect: 'pass',
    browser: true,
    run: () => onPage(NOTES_SCROLL, handedBackPainted(contrastAlone)),
  },
  // The hand-back cases above pass only a sampler that read the paragraph where it scrolled it: one
  // that never scrolls, its page at the top where it painted, fails them.
  {
    id: 'contrast/put-back-unscrolled',
    gate: 'contrast',
    input: 'the same page, under a sampler that reads nothing and never scrolls',
    expect: 'fail',
    reason: /^meta unscrolled: /,
    browser: true,
    run: () =>
      onPage(
        NOTES_SCROLL,
        handedBackPainted(async () => []),
      ),
  },
  // What a cover hides is a text's glyphs, not its element's box (row 152): a fixed bar over a paragraph's first
  // line leaves its text unresolved; so does one over its later lines where its box, a pixel tall, is clear of it;
  // a block whose short line is clear of a bar over its box's empty corner is read, and passes.
  builtCase(
    'stuck-first-line',
    'contrast',
    'text whose first line a fixed bar covers, on a page too short to scroll it clear (row 152)',
    COVER_FIRST_LINE,
    /^contrast text: unresolved: /,
    contrast,
  ),
  builtCase(
    'stuck-glyphs-not-box',
    'contrast',
    'text whose later lines a fixed bar covers while its box, a pixel tall, is clear of it (row 152)',
    COVER_GLYPHS_NOT_BOX,
    /^contrast text: unresolved: /,
    contrast,
  ),
  {
    id: 'contrast/stuck-empty-corner',
    gate: 'contrast',
    input:
      "a block whose short line is clear of a fixed bar over its box's empty top-right corner (row 152)",
    expect: 'pass',
    browser: true,
    run: () => onPage(COVER_EMPTY_CORNER, contrast),
  },
  {
    id: 'contrast/stuck-clipped-skip',
    gate: 'contrast',
    input:
      "a skip link out of sight until focused, its line past its pixel box but clipped, under a fixed bar (row 152's reach)",
    expect: 'pass',
    browser: true,
    run: () => onPage(COVER_CLIPPED_SKIP, contrast),
  },
  {
    id: 'contrast/underline-from-link',
    gate: 'contrast',
    input:
      "an underlined link's words in an inline span on a gradient, the underline the link's, not the span's (row 157)",
    expect: 'pass',
    browser: true,
    run: () => onPage(UNDERLINE_FROM_LINK, contrast),
  },
  // Text an on-scroll entrance slides into place is read once the slide has ended, where its
  // glyphs paint, and passes.
  goodFile('arrival', 'contrast-arrival.html', 'contrast', contrast),
  // So is a word whose tab's color, which it inherits, a state change moves over 600 ms as it comes
  // into view: read once the tab's transition has ended, not part-way at its ground's color
  // (INHERITED_PAINTS; Flux's .fx-tab__word read at 1.00:1).
  goodFile('inherited-paint', 'contrast-inherited-paint.html', 'contrast', contrast),
  // And a word whose ink a script turns, with no transition, as the shots end a fade beside it,
  // landing a drop under it at once: its color is read again once its shots are taken, and read
  // once more where it turned, so its color and its background come from one state of the page,
  // never dark ink read before over the dark drop shot after (row 25; Flux's .fx-tab__word).
  goodFile('script-turn', 'contrast-script-turn.html', 'contrast', contrast),
  // So is one a timeout turns at 60 % of a drop's 1.2 s transition under it, as Flux's tabs do:
  // the shots end the transition, and the timeout, on the transition's own clock, comes after
  // them, so its color is read again only once the time the transition had left has passed.
  goodFile('timed-turn', 'contrast-timed-turn.html', 'contrast', contrast),
  // And links at rest that transition their own color, as Kinetic Cosmos's arc stops do: the
  // sampler's own mark and its removal set the transition off, so a link read again part-way back
  // to its ink is read at the transition's end, never called turned (row 25).
  goodFile('own-transition', 'contrast-own-transition.html', 'contrast', contrast),
  // And one a chain of timeouts turns well after its drop's short transition has ended, as Flux's
  // tabs at their snap do (#211's 1.00:1): an ancestor's attribute changed since the sampler moved
  // to it, so its color is read again only once its ancestors' attributes have held still
  // (QUIET_MS), never dark ink read before and after over the dark drop shot (row 25).
  goodFile('late-turn', 'contrast-late-turn.html', 'contrast', contrast),
  // A word whose color a script changes every frame never shows one state twice: unresolved,
  // a record that fails the gate, never a pass (row 25).
  {
    id: 'contrast/restless-ink',
    gate: 'contrast',
    input: 'tests/quality/fixtures/a11y/contrast-restless-ink.html',
    expect: 'fail',
    reason:
      /^contrast text: unresolved: its color turned while its background was shot, .+, and again once it held still, .+, so its color and its background never came from one state of the page$/,
    browser: true,
    run: () => onPage('contrast-restless-ink.html', contrast),
  },
  // And a word whose ancestor's attribute a script flips for good, the ground under it with it:
  // its ancestors never hold still for QUIET_MS within the cap, so it's never read from one state
  // of the page: unresolved, a record that fails the gate, never a pass (row 25's quiet wait,
  // failing closed), though its ink is the same before and after its shots.
  {
    id: 'contrast/restless-ancestor',
    gate: 'contrast',
    input: 'tests/quality/fixtures/a11y/contrast-restless-ancestor.html',
    expect: 'fail',
    reason:
      /^contrast text: unresolved: its ancestors' attributes were still changing \d+(?:\.\d+)? s after its shots, so its color can't be read from one state of the page$/,
    browser: true,
    run: () => onPage('contrast-restless-ancestor.html', contrast),
  },
  // A word the page turns and turns back after its shots, as Flux's tabs do when a stretch is cut
  // short and the drop snaps on: its color reads the same before and after its shots, but the
  // shots ended the drop's transition, so its background is the drop's, which it never held over
  // that ink at rest. An attribute of it or an ancestor changed after its color was read, so it's
  // read again at rest, where it passes, never dark ink judged over the dark drop shot.
  goodFile('double-turn', 'contrast-double-turn.html', 'contrast', contrastAlone),
  // And the read at rest masks nothing: a word turned and back the same way that is dark on the
  // dark drop at rest fails there.
  {
    id: 'contrast/double-turn-at-rest',
    gate: 'contrast',
    input: 'tests/quality/fixtures/a11y/contrast-double-turn-at-rest.html',
    expect: 'fail',
    reason: /^contrast text: 1\.\d\d:1 against its worst background pixel$/,
    browser: true,
    run: () => onPage('contrast-double-turn-at-rest.html', contrastAlone),
  },
  // The sampler's own pins never count as the page's changes, and a page change pending at its own
  // write is still kept (row25-quiet-rc2-hardening, part 2a).
  {
    id: 'contrast/own-pin-still',
    gate: 'contrast',
    input:
      "contrast-animated.html with a figure a scroll-driven animation slides in, which the sampler pins: its watch never holds the figure, and a page change pending at the pin's write is kept",
    expect: 'pass',
    browser: true,
    run: () => onPage(ARRIVAL_SCROLL_DRIVEN, ownPinStill),
  },
  // The sampler's watch of the page's changes stays bounded beside a page that churns attributes
  // every frame (row25-quiet-rc2-hardening, part 3): by node, never by change.
  {
    id: 'contrast/turns-bounded',
    gate: 'contrast',
    input: `tests/quality/fixtures/a11y/contrast-churn.html: a word on a gradient beside 300 spans that flip an attribute every frame, the watch at most ${TURNS_BOUND} at once`,
    expect: 'pass',
    browser: true,
    run: () => onPage('contrast-churn.html', contrastTurnsBounded),
  },
  // So is text whose ancestor a scroll-driven animation slides in, once its progress holds.
  {
    id: 'contrast/arrival-scroll-driven',
    gate: 'contrast',
    input:
      'tests/quality/fixtures/a11y/contrast-animated.html, with a figure a scroll-driven animation slides in as it comes into view',
    expect: 'pass',
    browser: true,
    run: () => onPage(ARRIVAL_SCROLL_DRIVEN, contrast),
  },
  // Faint text whose figure rests part-way through a scroll-driven slide, which the shots would
  // cancel, is pinned where it rests for them, then let go: its ratio is its static twin's.
  builtCase(
    'resting-scroll-driven',
    'contrast',
    'tests/quality/fixtures/a11y/contrast-animated.html, with faint text whose figure rests part-way through a scroll-driven slide',
    ARRIVAL_RESTING,
    /^contrast text: \d\.\d\d:1 against its worst background pixel$/,
    restingContrast,
  ),
  // An ancestor's animation that moves nothing, an outline's color and --x, for good, and a
  // sibling's spin don't hold the text up: it's sampled, and passes.
  {
    id: 'contrast/animated-unrelated',
    gate: 'contrast',
    input:
      'tests/quality/fixtures/a11y/contrast-animated.html, with a block whose outline and --x pulse for good beside a spinning sibling',
    expect: 'pass',
    browser: true,
    run: () => onPage(ARRIVAL_UNRELATED, contrast),
  },
  // And text that animates for good never holds still: it's unresolved, saying so.
  builtCase(
    'animated-for-good',
    'contrast',
    'tests/quality/fixtures/a11y/contrast-animated.html, with text over a gradient that pulses for good',
    ARRIVAL_PULSING,
    /^contrast text: unresolved: an infinite animation, pulse, moves or repaints it, /,
    contrast,
  ),
  // A marquee's edge item, straddling the end of the track that clips the belt, is read at one held
  // frame of the belt, inside the track, never over the toggle beyond it: it passes, and the belt
  // runs again once the sampler is done.
  {
    id: 'contrast/marquee-edge',
    gate: 'contrast',
    input:
      'tests/quality/fixtures/a11y/contrast-marquee.html, with a readable item straddling the end of the track that clips the running belt',
    expect: 'pass',
    browser: true,
    run: () => onPage(MARQUEE_EDGE, marqueeContrast),
  },
  // And a faint edge item still fails, as a measure.
  builtCase(
    'marquee-edge-faint',
    'contrast',
    'tests/quality/fixtures/a11y/contrast-marquee.html, with a faint item straddling the end of the track that clips the running belt',
    MARQUEE_EDGE_FAINT,
    /^contrast text: \d\.\d\d:1 against its worst background pixel$/,
    marqueeContrast,
  ),
  // Nor is a rotated sticker's border round its line: sampled inside its own quad, it passes.
  goodFile('rotated', 'contrast-rotated.html', 'contrast', contrast),
  // And a rotated line at 1.00:1 still fails as a measure.
  builtCase(
    'rotated-faint',
    'contrast',
    'tests/quality/fixtures/a11y/contrast-rotated.html, with a sticker whose line is its own background color',
    ROTATED_FAINT,
    /^contrast text: 1\.0\d:1 against its worst background pixel$/,
    contrast,
  ),
  // Faint text a cover hides until the sampler scrolls it clear still fails, measured clear.
  builtCase(
    'faint-under-cleared',
    'contrast',
    'tests/quality/fixtures/a11y/contrast-stuck.html, with text at 1.00:1 the sticky header covers until it is scrolled clear',
    STUCK_FAINT_UNDER,
    /^contrast text: 1\.0\d:1 against its worst background pixel$/,
    contrast,
  ),
  // The background is what lies within HALO of the glyphs: a star in the plate's box but clear
  // of its name isn't the name's background, and it passes; the whole box is 1.00:1.
  goodFile('halo-beside', 'contrast-halo.html', 'contrast', contrast),
  // A star that touches the last letter is, and the name fails against it.
  builtCase(
    'halo-crowded',
    'contrast',
    "tests/quality/fixtures/a11y/contrast-halo.html, with a plate whose star, in its name's color, touches its last letter",
    HALO_CROWDED,
    /^contrast text: 1\.\d\d:1 against its worst background pixel$/,
    contrast,
  ),
  // And a faint name with nothing else in its box fails on its glyphs' own background.
  builtCase(
    'halo-faint',
    'contrast',
    'tests/quality/fixtures/a11y/contrast-halo.html, with a plate whose name is #bbb and holds no decoration',
    HALO_FAINT,
    /^contrast text: 1\.[89]\d:1 against its worst background pixel$/,
    contrast,
  ),
  // A box turned in 3D, or an inline split across lines in a rotated block, has no one quad.
  builtCase(
    'unresolved-3d',
    'contrast',
    'text over a gradient in a box turned in 3D',
    TURNED_3D,
    /^contrast text: unresolved: it is transformed in 3D/,
    contrast,
  ),
  builtCase(
    'unresolved-split',
    'contrast',
    'an inline span over a gradient, split across two lines in a rotated block',
    TURNED_SPLIT,
    /^contrast text: unresolved: it is rotated or skewed across more than one line box/,
    contrast,
  ),
  // A fixed glow painted under raised text is its background, not a cover: white on it fails.
  builtCase(
    'glow-under',
    'contrast',
    'tests/quality/fixtures/a11y/contrast-glow.html: white text raised in a wrapping span over a fixed #eee glow',
    readFileSync(path.join(FIXTURES, 'contrast-glow.html'), 'utf8'),
    /^contrast (?:text|large-text): 1\.\d\d:1 against its worst background pixel$/,
    contrast,
  ),
  // axe keeps fixed layers, and absolute ones their scroller doesn't hold, apart from the text over
  // them (lib/a11y/grids.ts): text a light one makes readable is no violation, and text in a clear
  // fixed bar, or in a clear scroller, is measured on what's really behind it.
  goodFile('glow-readable', 'contrast-glow-readable.html', 'contrast', async (page) => [
    ...(await axeRule('color-contrast')(page)),
    ...(await contrast(page)),
  ]),
  // A sticky header's button over a text is a cover, as a fixed one is, not what the text is on.
  goodFile('sticky-cover', 'contrast-sticky-cover.html', 'contrast', contrast),
  // Nothing of a closed panel paints, wherever its boxes are.
  goodFile('closed-panel', 'contrast-closed-panel.html', 'contrast', contrast),
  ...(
    [
      [
        'fixed-text',
        'contrast-fixed-text.html',
        'white text in a clear fixed bar over a #eee banner',
      ],
      [
        'glow-scroller',
        'contrast-glow-scroller.html',
        'white text in a clear scroller over a fixed #eee glow',
      ],
      [
        'absolute-escape',
        'contrast-absolute-escape.html',
        "white text in a scroller over a #eee layer the scroller doesn't hold",
      ],
    ] as const
  ).map(([id, file, what]) =>
    builtCase(
      id,
      'contrast',
      `tests/quality/fixtures/a11y/${file}: ${what}`,
      readFileSync(path.join(FIXTURES, file), 'utf8'),
      /^contrast (?:text|large-text): 1\.\d\d:1 against its worst background pixel$/,
      contrast,
    ),
  ),
  // A color-mix() text color computes to Oklab, which the sampler reads: faint, it still fails.
  builtCase(
    'oklab-faint',
    'contrast',
    'text in oklab(0.6 0 0) over a gradient of that grey, and readable Oklab and OKLCh text beside it',
    built(
      'Oklab text',
      'body { font: 16px/1.5 Arial, sans-serif; } p { background: linear-gradient(90deg, #fff, #f6f6f6); } .faint { color: oklab(0.6 0 0); background: linear-gradient(90deg, oklab(0.6 0 0), oklab(0.6 0 0)); } .ok { color: oklab(0.25 0.01 0.02); } .lch { color: oklch(0.3 0.05 260); }',
      '<p class="faint">Faint Oklab text.</p><p class="ok">Readable Oklab text.</p><p class="lch">Readable OKLCh text.</p>',
    ),
    /^contrast text: 1\.0\d:1 against its worst background pixel$/,
    contrast,
  ),
  // #20's .pf-period in dark mode: an en dash's edge inside the date's box isn't its background.
  goodFile('neighbour-glyphs', 'contrast-neighbour.html', 'contrast', contrast, {
    colorScheme: 'dark',
  }),
  // Text behind an element is its backdrop, not a neighbour: a large aria-hidden numeral behind a
  // heading stays in the sample, and the heading fails over it.
  // The finding must be the sampler's own measure against the numeral, about 2.1:1, not a
  // case it couldn't sample.
  builtCase(
    'backdrop-numeral',
    'contrast',
    'tests/quality/fixtures/a11y/contrast-backdrop.html',
    readFileSync(path.join(FIXTURES, 'contrast-backdrop.html'), 'utf8'),
    /^contrast large-text: [12]\.\d+:1 against its worst background pixel$/,
    contrast,
    { colorScheme: 'dark' },
  ),
  // And hiding the dash doesn't hide a date that's faint itself.
  bad('neighbour-faint', 'contrast-neighbour-faint.html', 'contrast', 'text', contrast, {
    colorScheme: 'dark',
  }),
  // The batch path (row 14): two texts in one viewport whose marks reach each other's box never
  // share a batch, so the one whose neighbour's currentColor border is its background still fails
  // over it, and the batch path finds what each element on its own does, record for record.
  {
    id: 'contrast/batch-neighbours',
    gate: 'contrast',
    input: 'tests/quality/fixtures/a11y/contrast-batch-neighbours.html',
    expect: 'fail',
    reason: /^contrast text: 1\.\d\d:1 against its worst background pixel$/,
    browser: true,
    run: () => onPage('contrast-batch-neighbours.html', contrastBothWays),
  },
  // A member something starts moving after its wait, as a later member waits, is checked again
  // before it's read and shot, and takes its own path: it's measured at rest, as on its own.
  goodFile('batch-late', 'contrast-batch-late.html', 'contrast', contrastBothWays),
  // A member whose wait gets no frame of its own before the limit, though the page's own frames
  // run (1.0.2-rc.2 shard 318), never looked at what moves it: it takes its own path, whose wait
  // looks, and is measured at rest, never left unresolved by an animation no wait saw.
  goodFile('batch-unlooked', 'contrast-batch-unlooked.html', 'contrast', contrastBothWays),
  // On its own path too: a wait that never looked waits once more, and the text is measured at rest.
  goodFile('own-unlooked', 'contrast-batch-unlooked.html', 'contrast', contrastAlone),
  // And forty far-apart texts in one viewport cost a few round trips and shots, not fifteen and three each.
  {
    id: 'contrast/batch-round-trips',
    gate: 'contrast',
    input: `forty texts on a gradient in one 1440x900 viewport, within ${tripsFor(40)} round trips and as many screenshots`,
    expect: 'pass',
    browser: true,
    run: () => onPage(manyTexts(40), contrastTrips),
  },
  // A title a mandatory-snap strip leaves cut by the viewport, its visible end under the strip's
  // end fade, as Horizontal Cinema's is without script: a scroll into view that makes the smallest
  // scroll snaps back, so it's read only once its snap area is scrolled into view by that area's
  // own scroll-snap-align, wholly in view, where it passes; right to left too; and a faint one
  // fails there, so the snap into view masks nothing.
  goodFile('snap-peek', 'contrast-snap-peek.html', 'contrast', contrast),
  goodFile('snap-peek-rtl', 'contrast-snap-peek-rtl.html', 'contrast', contrast),
  // The scroll into view those fixtures' red needs: the smallest, and snapped back on a mandatory
  // strip, never centred or snapped to the words' item.
  goodFile(
    'scroll-into-view-edge',
    'contrast-scroll-into-view-edge.html',
    'contrast',
    scrollIntoViewEdge,
  ),
  {
    id: 'contrast/snap-peek-faint',
    gate: 'contrast',
    input: 'tests/quality/fixtures/a11y/contrast-snap-peek-faint.html',
    expect: 'fail',
    reason: /^contrast (?:text|large-text): 1\.\d\d:1 against its worst background pixel$/,
    browser: true,
    run: () => onPage('contrast-snap-peek-faint.html', contrast),
  },
  // A batch member whose union shots hold a pixel its own shots don't (a stale subpixel fringe
  // on CI Linux): the batch path's finding is its own path's to confirm, which reads it clean, so
  // it passes, never a record no shot of its own holds.
  {
    id: 'contrast/batch-union-stale',
    gate: 'contrast',
    input:
      'three texts on a gradient in one viewport, the last one with a column of its ink in its batch union shots alone',
    expect: 'pass',
    browser: true,
    run: () => onPage(manyTexts(3), contrastUnionStale),
  },
  // And every finding the batch path reads goes to its own path, up to CONFIRMED_AT_MOST a call:
  // twenty-five faint texts fail all twenty-five, and twenty are read on their own path.
  {
    id: 'contrast/batch-confirmed',
    gate: 'contrast',
    input: 'twenty-five faint texts on a gradient in one 1440x900 viewport',
    expect: 'fail',
    reason: /^contrast text: 1\.\d\d:1 against its worst background pixel$/,
    browser: true,
    run: () => onPage(manyFaintTexts(25), contrastConfirmed),
  },
  // High contrast holds text to thresholds.json's highContrast ratio, 7, by the element's own
  // boundary (a tuple cell's, here on the default row) or by prefers-contrast: more: axe's
  // color-contrast-enhanced on a solid surface, and the sampler over a gradient.
  builtCase(
    'high-contrast-solid-5-5',
    'axe',
    '16px text at 5.49:1 on a solid surface, in a boundary rendering high-contrast',
    modeText('High contrast, solid', '#696969', 'high-contrast', 'solid'),
    /^axe color-contrast-enhanced: /,
    rowContrast('default'),
  ),
  builtCase(
    'high-contrast-gradient-5-5',
    'contrast',
    '16px text at 5.49:1 over a gradient, in a boundary rendering high-contrast',
    modeText('High contrast, gradient', '#696969', 'high-contrast', 'gradient'),
    /^contrast high-contrast-text: 5\.\d+:1 against its worst background pixel$/,
    rowContrast('default'),
  ),
  // The main pass audits the page once its enhancements are in: the plain link an
  // enhancement hides as it goes live is no finding, however low its contrast (Aurora's
  // plain Index, whose boxes the sampler then found gone), and what shows live is the one read.
  {
    id: 'contrast/pre-live-node',
    gate: 'contrast',
    input:
      'a plain link at 1.7:1 (#c8c8c8 on white) that a lazy chunk, 750 ms late, hides as it marks the page live, its live button dark on white',
    expect: 'pass',
    browser: true,
    run: () =>
      onPage(liveSwap('A plain link gone live', '#c8c8c8', '#111'), mainPassContrast, {
        chunk: GO_LIVE,
      }),
  },
  // And a control that's low contrast once live still fails.
  builtCase(
    'low-after-live',
    'axe',
    'a live button at 1.7:1 (#c8c8c8 on white) that a lazy chunk, 750 ms late, shows as it marks the page live',
    liveSwap('A live button too pale', '#111', '#c8c8c8'),
    /^axe color-contrast: /,
    mainPassContrast,
    { chunk: GO_LIVE },
  ),
  builtCase(
    'contrast-more-5-5',
    'contrast',
    '16px text at 5.49:1, solid and over a gradient, under prefers-contrast: more',
    modeText('Contrast more', '#696969', 'light', 'both'),
    /^(?:axe color-contrast-enhanced|contrast high-contrast-text): /,
    rowContrast('contrast-more'),
    { contrast: 'more' },
  ),
  {
    id: 'contrast/normal-5-5',
    gate: 'contrast',
    input: '16px text at 5.49:1, solid and over a gradient, in a boundary rendering light',
    expect: 'pass',
    browser: true,
    run: () => onPage(modeText('Normal', '#696969', 'light', 'both'), rowContrast('default')),
  },
  {
    id: 'contrast/high-contrast-7-5',
    gate: 'contrast',
    input: '16px text at 7.57:1, solid and over a gradient, in a boundary rendering high-contrast',
    expect: 'pass',
    browser: true,
    run: () =>
      onPage(
        modeText('High contrast, 7.5', '#545454', 'high-contrast', 'both'),
        rowContrast('high-contrast'),
      ),
  },
  bad('button-name', 'axe-semantics.html', 'axe', 'button-name', axeRule('button-name')),
  bad('target-size', 'axe-semantics.html', 'axe', 'target-size', axeRule('target-size')),
  bad('color-contrast', 'axe-semantics.html', 'axe', 'color-contrast', axeRule('color-contrast')),
  // A page that requires script: axe reads its <noscript> notice as a reader without it has it.
  bad(
    'no-javascript-faint',
    'no-javascript-faint.html',
    'axe',
    'color-contrast',
    scriptRequiredAxe,
    {
      noScript: true,
    },
  ),
  // And so does the no-JavaScript row's own axe pass, through run-cell's audit().
  bad('no-javascript-row-faint', 'no-javascript-faint.html', 'axe', 'color-contrast', rowAudit),
  {
    id: 'axe/no-javascript-row-notice',
    gate: 'axe',
    input: 'tests/quality/fixtures/a11y/no-javascript-notice.html',
    expect: 'pass',
    browser: true,
    run: () => onPage('no-javascript-notice.html', rowAudit),
  },
  good('axe', axeAll),
  emulationCase('high-contrast', false),
  emulationCase('high-contrast', true),
  emulationCase('reduced-transparency', false),
  emulationCase('reduced-transparency', true),
  emulationCase('print', false),
  emulationCase('print', true),
  emulationCase('no-javascript', false),
  emulationCase('no-javascript', true),
  {
    id: 'runner/no-javascript-scripting-media',
    gate: 'runner',
    input: 'tests/quality/fixtures/a11y/no-script-media.html, styled by (scripting: none)',
    expect: 'fail',
    reason: /^runner media-emulation: a stylesheet styles by @media \(scripting: none\)/,
    browser: true,
    run: () => onPage('no-script-media.html', scriptingMediaFindings, { noScript: true }),
  },
  {
    id: 'runner/no-javascript-no-scripting-media',
    gate: 'runner',
    input: 'tests/quality/fixtures/a11y/good.html, styled by no scripting query',
    expect: 'pass',
    browser: true,
    run: () => onPage('good.html', scriptingMediaFindings, { noScript: true }),
  },
  // A page settles once nothing on it says it's at work but a fixture's marked specimens:
  // a loading Action inside data-quality-specimen="busy" is at work for good by design; the
  // same button unmarked, or a region or status line, is the page still loading.
  bad('busy-region', 'busy-region.html', 'runner', 'settled', settled),
  bad('busy-unmarked', 'busy-unmarked.html', 'runner', 'settled', settled),
  {
    id: 'runner/busy-specimen',
    gate: 'runner',
    input: 'tests/quality/fixtures/a11y/busy-specimen.html',
    expect: 'pass',
    browser: true,
    run: () => onPage('busy-specimen.html', settled),
  },
  // Harness push 2's follow-up, in a block of its own (push 3 edits this table too).
  // Row 65 (item 9): a loop re-armed every 250 ms fails as a frame loop, at rafFrames 2.
  {
    id: 'motion/loop-every-250ms',
    gate: 'motion',
    input: 'a requestAnimationFrame loop re-armed every 250 ms, under reduced motion',
    expect: 'fail',
    reason: /^motion (?:frame-loop): /,
    browser: true,
    run: () => onPage(loopEvery250, motionFindings, { ...REDUCED, init: MOTION_SAMPLER }),
  },
  // INV-N1: a script-only field's words that the page without JavaScript shows as another field,
  // matched by that field's own words: a link's and a control's name, not its target or its kind.
  ...(
    [
      ['script-only-as-link', 'a bare link', '<div><a href="/scenes/1">Opening, 1 of 21</a></div>'],
      [
        'script-only-as-submit',
        'a bare submit button',
        '<form action="/scenes"><button>Opening, 1 of 21</button></form>',
      ],
      ['script-only-as-heading', 'a heading', '<h2>Opening, 1 of 21</h2>'],
      [
        'script-only-as-image-alt',
        "an image's alt",
        '<img alt="Opening, 1 of 21" width="40" height="40" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2240%22 height=%2240%22/%3E">',
      ],
    ] as const
  ).map(([id, what, html]) =>
    builtCase(
      id,
      'inventory',
      `A status marked data-script-only that only the script fills, its words also ${what} the server renders, without JavaScript and in print`,
      lazyReveal(
        `Script-only words as ${what}`,
        `${filledStatus}${html}${LATER_ANCHOR}`,
        PRINT_HIDES,
      ),
      scriptOnlyText('Opening, 1 of 21'),
      revealed(scriptlessInventory),
      { chunk: REVEAL },
    ),
  ),
  // Row 92 (the coordinator, 7 Nov 2026), in a block of its own (push 3 and row 91 edit this table
  // too). Print reads the live page: after no JavaScript's reload, words only the script shows are
  // missing without JavaScript alone, never in print.
  builtCase(
    'print-reads-live',
    'inventory',
    'Words the chunk shows, no JavaScript then print, in one read',
    lazyReveal('Words the script shows', LIVE_WORDS),
    /^inventory content: present under no-javascript: 1 field\(s\) missing, here text: Scenes run left to right\.$/,
    revealed(
      missingUnder(['no-javascript'], async (page) =>
        inventoryFindings(page, '/', await baseline(page), ['no-javascript', 'print']),
      ),
    ),
    { chunk: REVEAL },
  ),
  // The key hint, let go beside its control: under touch, without JavaScript, and in print.
  ...(['touch', 'no-javascript', 'print'] as const).map((condition): MetaCase => ({
    id: `inventory/key-hint-${condition}`,
    gate: 'inventory',
    input: `Spatial Bento's Esc hint, client-rendered for a fine pointer, beside Back to the field, under ${condition}`,
    expect: 'pass',
    browser: true,
    run: () =>
      onPage(keyHintPage('A key hint', `${BACK}${clientHint()}`), keyHintUnder([condition]), {
        chunk: REVEAL,
      }),
  })),
  // And not otherwise: each guard a known-bad page, failing for the reason it names.
  ...(
    [
      [
        'key-hint-no-id',
        'a hint that names no control',
        'touch',
        `${BACK}${clientHint(keyHintHtml('data-script-only'))}`,
        `^inventory content: ${hintMissing()}$`,
      ],
      [
        'key-hint-dangling',
        'a hint naming an id no element has',
        'touch',
        `${BACK}${clientHint(keyHintHtml('data-script-only data-key-hint-for="nowhere"'))}`,
        `^inventory content: ${keyHintGone('not in the page', 'touch', 'nowhere')}$`,
      ],
      [
        'key-hint-dangling-print',
        'a hint naming an id no element has, in print',
        'print',
        `${BACK}${clientHint(keyHintHtml('data-script-only data-key-hint-for="nowhere"'))}`,
        `^inventory content: ${keyHintGone('not in the page', 'print', 'nowhere')}$`,
      ],
      [
        'key-hint-control-touch-hidden',
        'a hint whose control touch hides',
        'touch',
        `<div><a id="back" class="touch-hidden" href="/field">Back to the field</a></div>${clientHint()}`,
        `^inventory content: (?:${keyHintGone('hidden', 'touch')}|${hintMissing('link', '/field Back to the field')})$`,
      ],
      [
        'key-hint-control-scriptless-hidden',
        'a hint whose control is hidden without JavaScript',
        'no-javascript',
        `<div><button type="button" id="back" class="needs-script">Back to the field</button></div>${clientHint()}`,
        `^inventory content: ${keyHintGone('hidden', 'no-javascript')}$`,
      ],
      [
        'key-hint-not-a-control',
        'a hint naming a paragraph, not a control',
        'touch',
        `<p id="back">Back to the field</p>${clientHint()}`,
        `^inventory content: ${keyHintGone('no control', 'touch')}$`,
      ],
      [
        'key-hint-unmarked',
        'an unmarked hint',
        'touch',
        `${BACK}${clientHint(keyHintHtml('data-key-hint-for="back"'))}`,
        `^inventory content: ${hintMissing()}$`,
      ],
      [
        'key-hint-no-kbd',
        'a hint with no <kbd>',
        'touch',
        `${BACK}${clientHint(keyHintHtml(undefined, 'Press Esc to close. The field keeps your place.'))}`,
        `^inventory content: ${hintMissing()}$`,
      ],
      [
        'key-hint-link-inside',
        'a hint holding a link',
        'touch',
        `${BACK}${clientHint(keyHintHtml(undefined, 'Press <kbd>Esc</kbd> to close, or <a href="/field">go back</a>.'))}`,
        `^inventory content: (?:${hintMissing('text', 'Press Esc to close, or go back.')}|${hintMissing('link', '/field go back')})$`,
      ],
      [
        'key-hint-mark-on-text',
        'the mark on ordinary text, no hint',
        'touch',
        `${BACK}${clientHint(keyHintHtml('data-script-only', 'The field keeps your place.'))}`,
        `^inventory content: ${hintMissing('text', 'The field keeps your place.')}$`,
      ],
      [
        'key-hint-mark-on-wrapper',
        "the mark on the hint's wrapper, not on the hint",
        'touch',
        `${BACK}${clientHint(`<div data-script-only>${keyHintHtml('data-key-hint-for="back"')}</div>`)}`,
        `^inventory content: ${hintMissing()}$`,
      ],
    ] as const
  ).map(([id, what, condition, body, reason]) =>
    builtCase(
      id,
      'inventory',
      `${what}, beside Back to the field, under ${condition}`,
      keyHintPage('A key hint', body),
      new RegExp(reason),
      keyHintUnder([condition]),
      { chunk: REVEAL },
    ),
  ),
  // A page that needs its script (Studio, Demo Studio: #11's registration contract) is read in
  // print over its no-JavaScript page, where its notice stands in for its content, as before row
  // 92. Its live page isn't loaded again for print: that load would read nothing print judges
  // there and only count the live page's own load twice. Here the live page's enhancement never
  // mounts, which the cell's main pass reports; print, after no JavaScript, still passes.
  {
    id: 'inventory/requires-script-print-reads-notice',
    gate: 'inventory',
    input:
      'A page that needs JavaScript, and says so, whose live enhancement never mounts, without JavaScript then in print',
    expect: 'pass',
    browser: true,
    run: () =>
      onPage(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>A page that needs JavaScript</title></head><body><a href="#content">Skip to the task</a><h1>Portfolio Studio</h1><main><div id="content" tabindex="-1"><noscript><p>Studio needs JavaScript. Turn it on, then reload.</p></noscript><div data-enhancement-island="workspace" data-island="markup"></div></div></main><script>
addEventListener('load', () => setTimeout(() => {
  const island = document.querySelector('[data-enhancement-island]');
  island.setAttribute('data-island', 'live');
  const chunk = document.createElement('script');
  chunk.src = '${LAZY_CHUNK}';
  document.head.append(chunk);
}));
</script></body></html>`,
        async (page) =>
          inventoryFindings(page, '/', await baseline(page), ['no-javascript', 'print'], true),
        { chunk: 'never' },
      ),
  },
  // Item 2: a key hint's words the server sent are refused without JavaScript, whatever control
  // it names, since the mark lets go only words live script sets.
  builtCase(
    'key-hint-server-words',
    'inventory',
    'A key hint the server sends with its words, beside Back to the field, without JavaScript',
    keyHintPage('A key hint', `${BACK}${keyHintHtml()}${LATER_ANCHOR}`),
    scriptOnlyText(KEY_HINT_WORDS),
    keyHintUnder(['no-javascript']),
    { chunk: REVEAL },
  ),
];
