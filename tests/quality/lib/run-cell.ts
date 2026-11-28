// One quality cell in one viewport, preference row, and engine (#11, Slices
// 1 and 2). It applies the row, loads the cell's path from the quality
// build, and checks, in order: the status its state answers, that the
// row's emulation took, that the page's clock reads FIXED_TIME, axe with
// the WCAG 2.2 AA tags, and axe's incomplete contrast resolved against the
// worst background. Then the suites the row and viewport owe
// (checks.ts's requiredChecks): keyboard, focus, occlusion, overlays,
// hover, reflow, the content inventory, failed enhancement, motion, and
// transparency (lib/a11y/). An appearance cell, the complete fixture at
// the first route, also runs them on #19's shared primitives at
// /_fixtures/appearance under the cell's tuple, which renders every slot,
// so every pack the plan reaches is checked there.
//
// Everything it saw is attached first (axe's JSON, the vitals, the
// boundary's resolved tokens, and one failure record per failing rule and
// element), so a failure keeps its evidence. Egress is the fixtures': any
// request outside the app fails the test, from the browser or the server.

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AxeBuilder } from '@axe-core/playwright';
import type { CDPSession, Page, Response, TestInfo } from '@playwright/test';
import { reportsDir } from '../../../ci/lib/reports.mjs';
import { QUERY_KEYS } from '../../../packages/appearance/src/axes';
import { COLOR_ROLES, TOKEN_PROPERTIES } from '../../../packages/appearance/src/roles';
import { cellAnnotations, framedNote, type Cell } from '../cells';
import { AXE_TAGS, axeFor } from './axe';
import {
  CHECKS_ANNOTATION,
  NOTICE_CHECK,
  OWED_ANNOTATION,
  requiredChecks,
  SOFT_FAILURES_ANNOTATION,
  SWEEP_ISOLATION_CHECK,
  sweepCheck,
  SWEEP_PACK_CHECK,
  sweepRowChecks,
} from './checks';
import { FIXED_TIME } from './clock';
import { checkDisplayMode, checkEmulation } from './emulation';
import type { PreferenceRow, Viewport } from './matrix';
import {
  closeNameSession,
  elementDetails,
  resolvedTokensScript,
  type ElementDetails,
} from './probes';
import {
  exceptionFor,
  failureTarget,
  repositoryContext,
  repositoryInputs,
  validateExceptions,
  type QualityException,
} from './exceptions';
import type { CellFailure } from './failure-records';
import {
  axeFailures,
  changeDiagnostic,
  colorPropertyFor,
  nodeSelector,
  RECORDS_ATTACHMENT,
  runnerFailure,
  type AxeResults,
  type CellContext,
  type ResolvedTokens,
} from './records';
import { interactionsOn, loadRegistrations, type Interaction } from './registration';
import { APPEARANCE_STATE } from './state-fixtures';
import { CANARY_COOKIE } from './env';
import { packCookie, packFindings, SWEEP_ROWS } from './sweep';
import { readVitals } from './vitals';
import {
  enhancementFindings,
  notBusy,
  PRINT_IGNORE,
  revealNoscript,
  scriptRequiredFindings,
  STILL_BUSY,
  stillEnhancingText,
  scriptingMediaFindings,
  inventoryFindings,
  conditionsBeforeTouch,
  TOUCH_CONDITION,
  reflowFindings,
  transparencyFindings,
  watchEnhancements,
  type OwnScripts,
} from './a11y/conditions';
import {
  CONTRAST_RULE,
  ENHANCED_CONTRAST_RULE,
  framedItems,
  HIGH_CONTRAST_BOUNDARY,
  highContrastViolations,
  incompleteContrastFindings,
  MORE_CONTRAST,
  rendersHighContrastScript,
} from './a11y/contrast';
import {
  frames,
  hoverFindings,
  keyboardFindings,
  overlayFindings,
  type Finding,
  type SettleRecord,
} from './a11y/interaction';
import { MOTION_SAMPLER, motionFindings } from './a11y/motion';
import { inPage } from './a11y/probe';
import { setOwnTimeout } from './perf/isolation';
import { optionalFaces, pinFaces } from '../../harness/optional-faces';

/**
 * The pages whose optional faces (a typography pack's font-display: optional) are pinned to their
 * designed state: every cell's context routes its requests, which turns the HTTP cache off, so each
 * load is a first visit, and whether an optional face made the browser's block window would depend
 * on the runner's load, the same cell judging its fallback one run and its face the next. Pinned
 * once a page, before its first load, it holds for every load after, the conditions' reloads and
 * script off included (tests/harness/optional-faces.ts). Perf's load-shift reads load their own
 * pages (lib/perf/measure.ts) and are never pinned.
 */
const pinned = new WeakSet<Page>();
async function pinOptionalFaces(page: Page, at: string): Promise<void> {
  if (pinned.has(page)) return;
  pinned.add(page);
  await pinFaces(page, await optionalFaces(page, at), 'designed');
}

/** Waits for the page to settle: loaded, its fonts in, and two frames drawn (or their time, without JavaScript). */
/** Waits for the page to load and settle, and answers whether it settled (notBusy()). */
async function settle(page: Page): Promise<boolean> {
  await page.waitForLoadState('load');
  const settled = await notBusy(page);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await frames(page);
  return settled;
}

/**
 * Loads `at` for a row's main pass and waits until it's read as a visitor
 * has it: loaded and settled (settle()), then its enhancements mounted or
 * failed, as a condition's reload waits for them (watchEnhancements(), its
 * first phase; the main pass is the baseline, so there's no second). So
 * axe audits the live page, not server markup an enhancement hides or
 * replaces once it mounts, such as a plain link the live control stands
 * in for, whose box would be gone by the time the sampler looked for it.
 * `served` are the paths of the scripts its HTML names, as served, which
 * failed enhancement lets through (watchEnhancements()'s own(), OwnScripts:
 * closed when they couldn't be told).
 */
export async function loadForPass(
  page: Page,
  at: string,
): Promise<{
  response: Response | null;
  settled: boolean;
  enhanced: boolean;
  /** What held the enhancements' wait when they hadn't settled (heldAt()), else null. */
  held: string | null;
  served: OwnScripts;
}> {
  const enhancements = watchEnhancements(page);
  try {
    const response = await page.goto(at, { waitUntil: 'load' });
    const settled = await settle(page);
    const enhanced = await enhancements.settled();
    if (enhanced) await frames(page);
    const held = enhancements.held();
    return { response, settled, enhanced, held, served: await enhancements.own() };
  } finally {
    enhancements.stop();
  }
}

export interface CellRun {
  readonly page: Page;
  readonly cell: Cell;
  readonly viewport: Viewport;
  readonly row: PreferenceRow;
  /** The default row's reload conditions run here (PlannedTest.conditions). */
  readonly conditions: boolean;
  readonly testInfo: TestInfo;
  readonly expect: typeof import('@playwright/test').expect;
  /** The app's origin, which a swept cell's pack cookie is set on. */
  readonly origin?: string;
  /** The exceptions that waive its findings: quality/exceptions.yml's valid ones unless given. */
  readonly exceptions?: readonly QualityException[];
}

/** #19's shared primitives, in every state, which render the packs a tuple names. */
export const PRIMITIVES_ROUTE = '/_fixtures/appearance';
export const PRIMITIVES_SURFACE = 'primitives';

/** The primitives page under `cell`'s tuple, by #19's demo keys. */
export function primitivesPath(cell: Cell, row: PreferenceRow): string {
  const query = new URLSearchParams({
    [QUERY_KEYS.designLanguage]: cell.tuple.designLanguage,
    [QUERY_KEYS.colorScheme]: cell.tuple.colorScheme,
    [QUERY_KEYS.typography]: cell.tuple.typography,
    [QUERY_KEYS.displayMode]: row.context.displayMode ?? cell.tuple.displayMode,
  });
  return `${PRIMITIVES_ROUTE}?${query}`;
}

/** An appearance cell: a composition's covering-array or display-mode row on the complete fixture at its first route. */
export const isAppearanceCell = (cell: Cell) =>
  cell.kind === 'composition' && cell.state === APPEARANCE_STATE.id && cell.path === '/';

/** The cell's path under a row that sets a display mode, for a page that reads the query. */
function rowPath(cell: Cell, row: PreferenceRow): string {
  if (!row.context.displayMode) return cell.path;
  const url = new URL(cell.path, 'http://cell.test');
  url.searchParams.set(QUERY_KEYS.displayMode, row.context.displayMode);
  return `${url.pathname}${url.search}`;
}

/** The session that turned JavaScript off on a page, which audit() turns it back on through. */
const scriptless = new WeakMap<Page, CDPSession>();

/** The session a row's CDP media features went through, which emulateRow() clears them on. */
const featureSessions = new WeakMap<Page, CDPSession>();

/**
 * Puts `page` under `row` alone, for a swept test's row after its first
 * (lib/sweep.ts): whatever the row before set is reset first, the CDP
 * media features and the media type, then the row's reduced motion,
 * forced colors, and contrast are emulated on the page, as a context would
 * for its first, and applyRow() sets the rest. The page then loads again.
 * Without `reset`, as a mutant, the row before's CDP features stay.
 */
export async function emulateRow(
  page: Page,
  row: PreferenceRow,
  { reset = true }: { readonly reset?: boolean } = {},
): Promise<void> {
  const features = featureSessions.get(page);
  if (reset && features) {
    await features.send('Emulation.setEmulatedMedia', { media: '', features: [] });
  }
  await page.emulateMedia({
    media: null,
    reducedMotion: row.context.reducedMotion ?? 'no-preference',
    forcedColors: row.context.forcedColors ?? 'none',
    contrast: row.context.contrast ?? 'no-preference',
  });
  await applyRow(page, row);
}

/** Applies what a row sets on the page rather than the context: the media type, CDP features, JavaScript off, and the motion sampler. */
export async function applyRow(page: Page, row: PreferenceRow): Promise<void> {
  if (row.context.javaScriptEnabled === false) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setScriptExecutionDisabled', { value: true });
    scriptless.set(page, cdp);
  }
  if (row.context.media) await page.emulateMedia({ media: row.context.media });
  if (row.context.features) {
    const cdp = featureSessions.get(page) ?? (await page.context().newCDPSession(page));
    featureSessions.set(page, cdp);
    await cdp.send('Emulation.setEmulatedMedia', {
      media: row.context.media ?? '',
      features: [{ name: 'prefers-color-scheme', value: 'light' }, ...row.context.features],
    });
  }
  if (row.id === 'reduced-motion') await page.addInitScript(MOTION_SAMPLER);
}

let interactionsByTarget: Promise<Map<string, readonly Interaction[]>> | undefined;

/** The interactions a surface or unit registers for `target`, on `route` in `state`. */
async function interactionsFor(
  target: string,
  route: string,
  state: string,
): Promise<readonly Interaction[]> {
  interactionsByTarget ??= loadRegistrations().then(
    ({ surfaces, units }) =>
      new Map([...surfaces, ...units].map((each) => [each.id, each.interactions])),
  );
  return interactionsOn((await interactionsByTarget).get(target) ?? [], route, state);
}

interface SuiteRun {
  readonly page: Page;
  /** The path the page is on, which a condition reloads. */
  readonly at: string;
  readonly owed: ReadonlySet<string>;
  readonly interactions: readonly Interaction[];
  readonly viewport: Viewport;
  readonly ran: Set<string>;
  /** Run the default row's content conditions: the inventory and failed enhancement. */
  readonly conditions: boolean;
  /** What those conditions compare with: the page's inventory, as audit() read it before its sampler. */
  readonly baseline: readonly string[];
  /** The scripts the page's HTML names, as served, as loadForPass() read them (OwnScripts). */
  readonly served: OwnScripts;
  /** A Studio surface that needs JavaScript: without it, its notice stands in for its content. */
  readonly scriptRequired: boolean;
  /** A surface whose frame's document its composition cells cover: the walk takes the frame as one stop. */
  readonly framed?: boolean;
  /** Where the keyboard walk logs each Tab's settle on a page without script (walk-settle.json). */
  readonly settleLog?: SettleRecord[];
}

/**
 * The landscape occlusion pass at the phone's viewport turned: `at` loaded there, read once its
 * enhancements have mounted or failed, as each reflow condition reads (push 3): an occluder a lazy
 * enhancement mounts late, a fixed bar over a focus stop, would otherwise mount after the read. One
 * that never settles is STILL_BUSY, one whose enhancements never do is STILL_ENHANCING, each at the
 * turned viewport, and it's read as it stands. Then the viewport goes back and `at`
 * loads again, a restore only: no check reads that page, and the next read loads its own. Each
 * resize, the turn and the restore, happens on about:blank, so no document reflows into a load
 * the next goto would tear down.
 */
export async function landscapeOcclusionFindings(
  page: Page,
  at: string,
  viewport: { readonly width: number; readonly height: number },
  framed: boolean,
): Promise<Finding[]> {
  const findings: Finding[] = [];
  const [width, height] = [viewport.height, viewport.width];
  const original = page.viewportSize()!;
  // Off the page before each resize (studio-runner-still-enhancing-gate): a resize on the page it
  // holds reflows that document first, and Demo Studio's, crossing NARROW_STUDIO, opens its preview
  // gate and starts a whole /sample load, which the goto then tears down mid-flight.
  await page.goto('about:blank');
  await page.setViewportSize({ width, height });
  const { settled, enhanced, held } = await loadForPass(page, at);
  // Each at the turned viewport, so it's its own record and says where (F4).
  if (!settled) {
    findings.push({
      gate: 'runner',
      rule: 'settled',
      expected: 'the page settles under landscape occlusion',
      actual: STILL_BUSY,
      viewport: `${width}x${height}`,
    });
  }
  if (!enhanced) {
    findings.push({
      gate: 'runner',
      rule: 'enhanced',
      expected: "the page's enhancements mount or fail under landscape occlusion",
      actual: stillEnhancingText(held),
      viewport: `${width}x${height}`,
    });
  }
  for (const finding of await keyboardFindings(page, { occlusion: true, framed })) {
    if (finding.gate === 'occlusion') findings.push({ ...finding, viewport: `${width}x${height}` });
  }
  await page.goto('about:blank');
  await page.setViewportSize(original);
  await page.goto(at, { waitUntil: 'load' });
  await frames(page);
  return findings;
}

/** Slice 2's suites on the page `run.at` names, as `run.owed` says. Motion runs before axe, in runCell. */
async function suites(run: SuiteRun): Promise<Finding[]> {
  const { page, at, owed, ran } = run;
  const findings: Finding[] = [];
  const does = (check: string) => {
    if (!owed.has(check)) return false;
    ran.add(check);
    return true;
  };
  const { baseline } = run;
  if (owed.has('keyboard')) {
    findings.push(
      ...(await keyboardFindings(page, {
        focus: does('focus'),
        occlusion: does('occlusion'),
        framed: run.framed ?? false,
        ...(run.settleLog ? { settleLog: run.settleLog } : {}),
      })),
    );
    ran.add('keyboard');
  }
  if (does('overlays')) findings.push(...(await overlayFindings(page, run.interactions)));
  if (does('hover')) findings.push(...(await hoverFindings(page)));
  if (does('transparency')) findings.push(...(await transparencyFindings(page)));
  if (does('landscape-occlusion')) {
    findings.push(
      ...(await landscapeOcclusionFindings(page, at, run.viewport, run.framed ?? false)),
    );
  }
  if (does('reflow')) {
    const disclosures = run.interactions.filter((each) => each.kind === 'disclosure');
    findings.push(
      ...(await reflowFindings(
        page,
        at,
        disclosures.map((each) => each.name),
      )),
    );
  }
  if (run.conditions && does('inventory')) {
    // Every condition but touch: touch runs alone at the cell's end, after the primitives, since
    // nothing may read the page after it.
    findings.push(
      ...(await inventoryFindings(page, at, baseline, conditionsBeforeTouch(), run.scriptRequired)),
    );
    // Its no-JavaScript and print conditions read the notice in place of the content.
    if (run.scriptRequired) ran.add(NOTICE_CHECK);
  }
  if (run.conditions && does('enhancement')) {
    findings.push(
      ...(await enhancementFindings(page, at, baseline, run.served, run.scriptRequired)),
    );
  }
  return findings;
}

/**
 * axe, and its incomplete contrast resampled. Under forced colors the OS
 * palette replaces the page's colors, so neither contrast rule applies
 * there. Without JavaScript axe needs timers, so script runs for axe alone
 * (the page's own never ran) and stops again.
 */
/** The longest axe waits for the page's finite animations to end. */
const ANIMATION_WAIT_MS = 2_000;

/**
 * The axe rules a swept cell's audit runs alone (lib/sweep.ts): the rules
 * about color, and target size, since a design language sets how big its
 * controls are, and the [37] rule keeps touch targets under every one.
 */
export const SWEEP_AXE_RULES = ['color-contrast', 'link-in-text-block', 'target-size'] as const;

/** axe's run options, which audit() hands the cells' builder in place of its tags. */
export type AxeRunOptions = Parameters<AxeBuilder['options']>[0];

/** Whether `row` itself puts the page in high contrast: prefers-contrast: more, or the display mode. */
export const rowIsHighContrast = (row: PreferenceRow): boolean =>
  row.context.contrast === 'more' || row.displayMode === 'high-contrast';

/**
 * The axe options audit() runs: the cells' tags, or a swept cell's rules
 * alone. Under forced colors neither contrast rule runs. Where the page
 * renders high contrast, color-contrast-enhanced, WCAG's AAA rule at 7 and
 * 4.5, runs beside color-contrast, to quality/thresholds.json's
 * highContrast ratios; nowhere else does it run.
 */
export function axeRunOptions({
  swept,
  forced,
  highContrast,
}: {
  readonly swept: boolean;
  readonly forced: boolean;
  readonly highContrast: boolean;
}): AxeRunOptions {
  const enhanced = highContrast && !forced;
  if (swept) {
    const rules = SWEEP_AXE_RULES.filter((rule) => !forced || rule !== CONTRAST_RULE);
    return {
      runOnly: { type: 'rule', values: [...rules, ...(enhanced ? [ENHANCED_CONTRAST_RULE] : [])] },
    };
  }
  const runOnly = { type: 'tag' as const, values: [...AXE_TAGS] };
  if (forced) return { runOnly, rules: { [CONTRAST_RULE]: { enabled: false } } };
  if (enhanced) return { runOnly, rules: { [ENHANCED_CONTRAST_RULE]: { enabled: true } } };
  return { runOnly };
}

/**
 * With `baseline`, it also reads the page's inventory, the default row's
 * content conditions' baseline, once axe has run and before the sampler
 * moves anything: the sampler scrolls each element it samples into view,
 * a strip's own scroller included, and text a script keeps in step with
 * the scroll, such as a live status naming the scene in view, would say
 * there what no condition's reload, read as the page loads, says.
 */
export async function audit(
  page: Page,
  row: PreferenceRow,
  sweptRules = false,
  framed = false,
  baseline = false,
) {
  const forced = row.context.forcedColors === 'active';
  const cdp = scriptless.get(page);
  // Read before script turns on: a query axe's pass would flip fails the row.
  const scripting = cdp ? await scriptingMediaFindings(page) : [];
  // What a <noscript> holds stays in view for axe once script is on.
  if (cdp) await revealNoscript(page);
  await cdp?.send('Emulation.setScriptExecutionDisabled', { value: false });
  try {
    // A finite animation, such as a toast's entrance fade, ends before axe
    // reads colors: without JavaScript, settle() can't wait out frames.
    await page.evaluate(
      (wait) =>
        Promise.race([
          Promise.all(
            document
              .getAnimations()
              .filter((each) => each.effect?.getComputedTiming().iterations !== Infinity)
              .map((each) => each.finished.catch(() => undefined)),
          ),
          new Promise((done) => setTimeout(done, wait)),
        ]),
      ANIMATION_WAIT_MS,
    );
    // The row's mode, or a boundary's, such as a tuple cell's in high contrast.
    const highContrast =
      !forced &&
      (rowIsHighContrast(row) ||
        (await page.evaluate(rendersHighContrastScript, {
          query: MORE_CONTRAST,
          boundary: HIGH_CONTRAST_BOUNDARY,
        })));
    const builder = axeFor(page).options(
      axeRunOptions({ swept: sweptRules, forced, highContrast }),
    );
    const results: AxeResults = await highContrastViolations(page, await builder.analyze());
    const inventory = baseline ? await inPage<string[]>(page, { kind: 'inventory' }) : [];
    const contrast = forced ? [] : await incompleteContrastFindings(page, results, framed);
    // What the sampler left out, which the cell's report says.
    const framedLeftOut = framed && !forced ? framedItems(results) : 0;
    return { results, contrast: [...scripting, ...contrast], framedLeftOut, inventory };
  } finally {
    await cdp?.send('Emulation.setScriptExecutionDisabled', { value: true });
  }
}

/** A cell test does a lot: its row's pass, or a swept cell's four. */
const CELL_TIMEOUT_MS = 240_000;

/**
 * The default row does the most: it reloads under every condition, the keyboard walk's included.
 * CI Linux ran its slowest cells to 252 s (inventory sample run 43621049594, at the release's two
 * workers), so it has 360 s, 1.25 times that with room. A row that walks the page by keyboard,
 * ringing each stop as the focus check reads it, does nearly as much: v1.0.1-rc.2's shard 547 ran
 * Editorial Evidence's 390x844 contrast-more cell 246 s (its default row 264 s) and timed it out
 * at 240 s, so every walking row has this budget.
 */
const DEFAULT_ROW_TIMEOUT_MS = 360_000;

/** A cell test's own budget: the default row's for a plain cell in a row that walks by keyboard, else the cell's. */
const cellTimeoutMs = (cell: Cell, row: PreferenceRow) =>
  !cell.sweep && requiredChecks(row.id, '', false).includes('keyboard')
    ? DEFAULT_ROW_TIMEOUT_MS
    : CELL_TIMEOUT_MS;

/** Where a swept page's init script keeps what localStorage held as the document began. */
const STORAGE_AT_START = '__qualityStorageAtStart';

/**
 * A swept test's start (lib/sweep.ts): the context must hold no cookie but
 * the run's canary, or a pack before this one left its own, and then gets
 * this pack's. Every document the page loads records how many localStorage
 * entries it began with, which storageFindings() reads after the first.
 */
export async function startPack(
  page: Page,
  cell: Pick<Cell, 'tuple'>,
  origin: string,
): Promise<Finding[]> {
  const left = (await page.context().cookies()).filter((each) => each.name !== CANARY_COOKIE);
  await page.context().addCookies([packCookie(cell, origin)]);
  await page.addInitScript((key) => {
    (window as unknown as Record<string, number>)[key] = localStorage.length;
  }, STORAGE_AT_START);
  return left.map((each) => ({
    gate: 'runner',
    rule: SWEEP_ISOLATION_CHECK,
    expected: `no cookie but ${CANARY_COOKIE}`,
    actual: `the context held ${each.name}`,
  }));
}

/** Whether the page's document began with localStorage empty, as a fresh context's does. */
export async function storageFindings(page: Page): Promise<Finding[]> {
  const kept = await page.evaluate(
    (key) => (window as unknown as Record<string, number | undefined>)[key] ?? -1,
    STORAGE_AT_START,
  );
  if (kept === 0) return [];
  return [
    {
      gate: 'runner',
      rule: SWEEP_ISOLATION_CHECK,
      expected: 'localStorage empty on the first load',
      actual: kept < 0 ? 'nothing recorded it' : `${kept} entr${kept === 1 ? 'y' : 'ies'}`,
    },
  ];
}

/** What one pass of a cell test found: its row's checks on the cell's page, and on the primitives page. */
export interface Pass {
  readonly row: PreferenceRow;
  /** A swept test's first pass: whether it started clean (startPack, storageFindings). */
  readonly isolation: readonly Finding[];
  readonly status: number;
  /** Whether the page settled (notBusy()) after it loaded. */
  readonly settled: boolean;
  /** Whether its enhancements mounted or failed before the audit (loadForPass()); a stub may leave it out. */
  readonly enhanced?: boolean;
  /** What held its enhancements' wait if they hadn't settled (loadForPass()); a stub may omit it. */
  readonly held?: string | null;
  readonly emulation: readonly string[];
  readonly now: number;
  readonly results: AxeResults;
  readonly sweptPack: readonly Finding[];
  /** The suites' failures, the page's and the primitives'. */
  readonly suiteFailures: readonly CellFailure[];
  /** Every failure record of the pass. */
  readonly failures: readonly CellFailure[];
  readonly ran: ReadonlySet<string>;
  readonly tokenPages: readonly { route: string; tokens: ResolvedTokens; file: string }[];
  /** How many items inside a frame a framed cell's contrast sampler left out. */
  readonly framedLeftOut?: number;
}

/**
 * One row's pass on `page`. A swept cell's passes after its first share
 * the page: `reemulate` resets the row before's emulation and sets this
 * row's (emulateRow), its artifacts take the row's name first, and it
 * owes its row's sweep checks (checks.ts's sweepRowChecks).
 */
export async function runPass(
  { page, cell, viewport, row, conditions, testInfo, origin }: CellRun,
  options: { readonly reemulate: boolean },
): Promise<Pass> {
  const ran = new Set<string>();
  const owed = new Set(
    cell.sweep ? sweepRowChecks(row.id) : requiredChecks(row.id, viewport.id, conditions),
  );
  // A swept test's first pass sets its pack, once it has checked the context is clean.
  const first = cell.sweep === true && !options.reemulate;
  const isolation: Finding[] = [];
  if (first) {
    if (!origin)
      throw new Error(`${cell.id} is swept, and its run names no origin to set its pack on.`);
    isolation.push(...(await startPack(page, cell, origin)));
  }
  // The print row compares the page in print with the page on screen, so it loads on screen first.
  const printRow = row.context.media === 'print';
  const onScreen = printRow ? { ...row, context: { ...row.context, media: undefined } } : row;
  if (options.reemulate) await emulateRow(page, onScreen);
  else await applyRow(page, onScreen);
  const at = rowPath(cell, row);
  await pinOptionalFaces(page, at);
  const { response, settled, enhanced, held, served } = await loadForPass(page, at);
  const status = response?.status() ?? 0;
  ran.add('status');
  if (first) {
    isolation.push(...(await storageFindings(page)));
    ran.add(SWEEP_ISOLATION_CHECK);
  }
  const screen = printRow ? await inPage<string[]>(page, { kind: 'inventory' }) : [];
  if (printRow) await page.emulateMedia({ media: 'print' });

  const emulation = await checkEmulation(page, row);
  // A composition cell's page renders its tuple's display mode, whatever the preference emulated.
  const shown = await checkDisplayMode(page, cell, row);
  ran.add('emulation');
  const now = await page.evaluate(() => Date.now());
  ran.add('clock');

  // Under reduced motion the frame window after load passes before axe, whose own frames would count.
  const motion = owed.has('motion') ? await motionFindings(page) : [];
  // The default row's content conditions compare each reload with the page as audit() read it.
  const contentRow = row.id === 'default';
  const { results, contrast, framedLeftOut, inventory } = await audit(
    page,
    row,
    cell.sweep ?? false,
    cell.framed !== undefined,
    contentRow && (owed.has('inventory') || owed.has('enhancement')),
  );
  ran.add('axe');
  const details: Record<string, ElementDetails[]> = {};
  for (const rule of results.violations) {
    details[rule.id] = await elementDetails(page, {
      selectors: rule.nodes.map((node) => nodeSelector(node) ?? ':not(*)'),
      property: colorPropertyFor(rule.id),
      roles: [...COLOR_ROLES],
    });
  }
  const vitals = await readVitals(page);
  const tokens: ResolvedTokens = await page.evaluate(resolvedTokensScript, [...TOKEN_PROPERTIES]);

  // On disk in the test's output directory, which the reports artifact
  // uploads, passed or not: axe's JSON, the vitals, and the resolved tokens.
  const written: string[] = [];
  const named = (name: string) => (cell.sweep ? `${row.id}-${name}` : name);
  const keep = async (name: string, value: unknown) => {
    const file = testInfo.outputPath(named(name));
    writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
    written.push(path.relative(reportsDir(), file));
    await testInfo.attach(named(name), { path: file, contentType: 'application/json' });
  };
  await keep('axe.json', { violations: results.violations, incomplete: results.incomplete });
  await keep('vitals.json', vitals);
  await keep('resolved-tokens.json', tokens);
  // A swept cell's tuple came by the visitor's cookie: the page must render its packs (lib/sweep.ts).
  const sweptPack = cell.sweep ? packFindings(cell, tokens) : [];
  if (cell.sweep) ran.add(SWEEP_PACK_CHECK);
  // What a change-directed cell's failures name its tokens from (the [37] rule).
  const tokenPages = [{ route: cell.route, tokens, file: written.at(-1)! }];
  // The mode each document boundary rendered, and its computed color-scheme, against the cell's.
  await keep('display-mode.json', {
    expected: row.displayMode ?? cell.tuple.displayMode,
    checked: cell.kind === 'composition' && !row.displayMode,
    boundaries: shown.looks,
  });

  const context: CellContext = { cell, viewport, row, artifacts: written };
  const found: CellFailure[] = [];
  const record = async (findings: readonly Finding[], surface?: { id: string; route: string }) => {
    const paths = [...new Set(findings.flatMap((finding) => (finding.path ? [finding.path] : [])))];
    const elements = await elementDetails(page, {
      selectors: paths,
      property: null,
      roles: [...COLOR_ROLES],
    }).catch(() => [] as ElementDetails[]);
    for (const finding of findings) {
      const element = finding.path ? elements[paths.indexOf(finding.path)] : undefined;
      found.push({
        ...runnerFailure(context, finding.rule, finding.actual ?? ''),
        check: finding.gate,
        ...(surface ? { surface: surface.id, composition: false, route: surface.route } : {}),
        ...(finding.viewport ? { viewport: finding.viewport } : {}),
        ...(finding.inputMode ? { inputMode: finding.inputMode } : {}),
        expected: finding.expected,
        element: finding.path
          ? {
              semanticRole: element?.semanticRole,
              accessibleName: element?.accessibleName,
              uiSlot: element?.uiSlot,
              selector: finding.path,
            }
          : undefined,
      });
    }
  };

  // The no-JavaScript row on a surface that needs it reads its notice too.
  const noticeRow = cell.requiresScript !== undefined && row.id === 'no-javascript';
  if (noticeRow) ran.add(NOTICE_CHECK);
  // The page's own suites, then the primitives under the cell's tuple. On a page without script,
  // the walk's settle after each Tab, every poll, is kept as walk-settle.json.
  const settleLog: SettleRecord[] = [];
  const own = [
    ...motion,
    ...contrast,
    ...(await suites({
      page,
      at,
      owed,
      interactions: await interactionsFor(cell.target, cell.route, cell.state),
      viewport,
      ran,
      conditions: contentRow,
      baseline: inventory,
      served,
      scriptRequired: cell.requiresScript !== undefined,
      framed: cell.framed !== undefined,
      settleLog,
    })),
    // The no-JavaScript row on a surface that needs it: its honest state, axe having run above.
    ...(noticeRow
      ? await scriptRequiredFindings(page, scriptless.get(page) ?? null, 'no-javascript', {
          axe: false,
        })
      : []),
  ];
  if (settleLog.length > 0) await keep('walk-settle.json', settleLog);
  ran.add('contrast');
  if (printRow) {
    // The print row's inventory: the page in print against the page on screen.
    ran.add('inventory');
    const printed = new Set(await inPage<string[]>(page, { kind: 'inventory' }));
    const gone = screen.filter((item) => !printed.has(item) && !PRINT_IGNORE.test(item));
    for (const item of gone.slice(0, 10)) {
      own.push({
        gate: 'inventory',
        rule: 'content',
        expected: 'present in print',
        actual: `${gone.length} field(s) missing, here ${item}`,
      });
    }
  }
  await record(own);
  const primitives: CellFailure[] = [];
  // A swept cell checks its variant's page alone: the full cells and quality-full keep the primitives.
  if (isAppearanceCell(cell) && row.id !== 'print' && !cell.sweep) {
    const before = found.length;
    const route = primitivesPath(cell, row);
    // Read as the main pass reads its page (push 3 r2, F6): settled, its fonts in, and its
    // enhancements mounted or failed. A primitives page that never settles, or whose
    // enhancements never do, is STILL_BUSY or STILL_ENHANCING under the primitives surface at
    // the test's viewport, as the landscape pass records them (push 3 r3, item 4).
    const {
      response: answer,
      settled: primitivesSettled,
      enhanced: primitivesEnhanced,
      held: primitivesHeld,
      served: primitivesServed,
    } = await loadForPass(page, route);
    const surface = { id: PRIMITIVES_SURFACE, route: PRIMITIVES_ROUTE };
    const findings: Finding[] = [];
    if (!primitivesSettled) {
      findings.push({
        gate: 'runner',
        rule: 'settled',
        expected: 'the primitives page settles',
        actual: STILL_BUSY,
      });
    }
    if (!primitivesEnhanced) {
      findings.push({
        gate: 'runner',
        rule: 'enhanced',
        expected: "the primitives page's enhancements mount or fail",
        actual: stillEnhancingText(primitivesHeld),
      });
    }
    if (answer?.status() !== 200) {
      findings.push({
        gate: 'runner',
        rule: 'status',
        actual: `${answer?.status() ?? 0}, not 200`,
      });
    } else {
      const problems = await checkEmulation(page, row);
      for (const problem of problems)
        findings.push({ gate: 'runner', rule: 'media-emulation', actual: problem });
      const { problems: modeProblems } = await checkDisplayMode(page, cell, row);
      for (const problem of modeProblems)
        findings.push({ gate: 'runner', rule: 'display-mode', actual: problem });
      findings.push(...(owed.has('motion') ? await motionFindings(page) : []));
      const { results: axe, contrast: resampled } = await audit(page, row);
      const primitiveTokens: ResolvedTokens = await page.evaluate(resolvedTokensScript, [
        ...TOKEN_PROPERTIES,
      ]);
      await keep('primitives-resolved-tokens.json', primitiveTokens);
      tokenPages.push({ route: PRIMITIVES_ROUTE, tokens: primitiveTokens, file: written.at(-1)! });
      const primitiveContext: CellContext = {
        ...context,
        cell: { ...cell, target: PRIMITIVES_SURFACE, kind: 'surface', route: PRIMITIVES_ROUTE },
      };
      primitives.push(...axeFailures(primitiveContext, axe, {}));
      findings.push(...resampled);
      findings.push(
        ...(await suites({
          page,
          at: route,
          owed,
          interactions: [],
          viewport,
          ran: new Set(),
          conditions: false,
          baseline: [],
          served: primitivesServed,
          scriptRequired: false,
        })),
      );
    }
    await record(findings, surface);
    primitives.push(...found.splice(before));
  }
  // The touch condition last, on its own, once everything else has read the page: on CI's Linux
  // Chromium its teardown leaves (pointer) and (hover) at none, and no CDP call gives the fine
  // pointer back, so a read after it would be of a page without a mouse. Its findings are the
  // cell's own.
  if (contentRow && owed.has('inventory')) {
    await record(
      await inventoryFindings(
        page,
        at,
        inventory,
        [TOUCH_CONDITION],
        cell.requiresScript !== undefined,
      ),
    );
  }

  const failures: CellFailure[] = [
    ...axeFailures(context, results, details),
    ...(status === cell.expectedStatus
      ? []
      : [runnerFailure(context, 'status', `${status}, not ${cell.expectedStatus}`)]),
    ...emulation.map((problem) => runnerFailure(context, 'media-emulation', problem)),
    ...shown.problems.map((problem) => runnerFailure(context, 'display-mode', problem)),
    ...(settled ? [] : [runnerFailure(context, 'settled', STILL_BUSY)]),
    ...(enhanced ? [] : [runnerFailure(context, 'enhanced', stillEnhancingText(held))]),
    ...[...isolation, ...sweptPack].map((finding) => ({
      ...runnerFailure(context, finding.rule, finding.actual ?? ''),
      expected: finding.expected,
    })),
    ...(now === Date.parse(FIXED_TIME)
      ? []
      : [
          runnerFailure(
            context,
            'fixed-clock',
            `${new Date(now).toISOString()}, not ${FIXED_TIME}`,
          ),
        ]),
    ...found,
    ...primitives,
  ];
  if (owed.has('motion')) ran.add('motion');
  return {
    row,
    isolation,
    status,
    settled,
    enhanced,
    held,
    emulation,
    now,
    results,
    sweptPack,
    suiteFailures: [...found, ...primitives],
    failures,
    ran,
    tokenPages,
    framedLeftOut,
  };
}

let exceptionsLoaded: Promise<readonly QualityException[]> | undefined;

/** The repository's valid exceptions, read once a process (an invalid entry waives nothing). */
function cellExceptions(): Promise<readonly QualityException[]> {
  exceptionsLoaded ??= repositoryContext().then(
    (context) => validateExceptions(repositoryInputs(), context).exceptions,
  );
  return exceptionsLoaded;
}

/**
 * A cell test: its row's pass, or a swept cell's four (lib/sweep.ts), one
 * after another on the test's page, each checked to the end before the
 * next, and every finding recorded before the test fails.
 */
export async function runCell(run: CellRun, pass: typeof runPass = runPass) {
  const { cell, testInfo, expect } = run;
  // Its own budget, plus the time it waited for the isolation lock (lib/perf/isolation.ts).
  setOwnTimeout(testInfo, cellTimeoutMs(cell, run.row));
  // First, so a cell that throws carries them too.
  testInfo.annotations.push(...cellAnnotations(cell));
  const passes: Pass[] = [];
  // A swept row that throws is a failure of its own, and the rows after it still run.
  const broken: CellFailure[] = [];
  try {
    for (const [at, row] of (cell.sweep ? SWEEP_ROWS : [run.row]).entries()) {
      try {
        passes.push(await pass({ ...run, row }, { reemulate: at > 0 }));
      } catch (error) {
        if (!cell.sweep) throw error;
        const context: CellContext = { cell, viewport: run.viewport, row, artifacts: [] };
        broken.push(
          runnerFailure(context, 'sweep-row', (error as Error).message.split('\n')[0] ?? ''),
        );
      }
    }
  } finally {
    // The names' one CDP session on the test's page (probes.ts) ends with its passes.
    await closeNameSession(run.page);
  }
  // What quality/exceptions.yml waives (#11, Slice 1, item 12): each covered failure keeps its
  // record, with the exception's id, and leaves the cell's suites.
  const waivers = run.exceptions ?? (await cellExceptions());
  const waive = <F extends CellFailure>(failure: F): F => {
    const exception = exceptionFor(failureTarget(failure), waivers);
    return exception ? { ...failure, exceptionId: exception.id } : failure;
  };
  for (const [at, each] of passes.entries()) {
    passes[at] = {
      ...each,
      suiteFailures: each.suiteFailures.map(waive),
      failures: each.failures.map(waive),
    };
  }
  const failures = [...passes.flatMap((pass) => pass.failures), ...broken];
  const file = testInfo.outputPath(RECORDS_ATTACHMENT);
  writeFileSync(file, `${JSON.stringify(failures, null, 2)}\n`);
  await testInfo.attach(RECORDS_ATTACHMENT, { path: file, contentType: 'application/json' });
  // A swept test's checks by row (checks.ts's sweepCheck), so the verdict holds it to each row's.
  const ran = passes.flatMap((pass) =>
    [...pass.ran].map((check) => (cell.sweep ? sweepCheck(pass.row.id, check) : check)),
  );
  testInfo.annotations.push({ type: CHECKS_ANNOTATION, description: ran.join(' ') });
  testInfo.annotations.push({
    type: OWED_ANNOTATION,
    description: requiredChecks(
      run.row.id,
      run.viewport.id,
      run.conditions,
      cell.sweep === true,
    ).join(' '),
  });
  // A cell that leaves its frame out of the contrast sampler says how many items, and why.
  if (cell.framed !== undefined) {
    const leftOut = passes.reduce((sum, each) => sum + (each.framedLeftOut ?? 0), 0);
    testInfo.annotations.push(framedNote(cell, leftOut));
  }
  // A change-directed cell's failures name the changed axis, and the tokens it resolved.
  const diagnostic = changeDiagnostic(
    cell,
    passes.flatMap((pass) => pass.tokenPages),
  );
  if (diagnostic) testInfo.annotations.push({ type: 'changed', description: diagnostic });
  const about = (what: string) => (diagnostic ? `${what}. ${diagnostic}` : what);

  // From here, runCell's soft expectations, each standing on the records above: their failures
  // are counted once they're all made (SOFT_FAILURES_ANNOTATION), so the verdict can tell an error
  // beyond them, which no record names.
  // A stand-in TestInfo (the units') may have no errors list: none failed, then.
  const softBefore = (testInfo.errors ?? []).length;
  expect
    .soft(
      broken.map((failure) => `${failure.preferenceMode}: ${failure.actual}`),
      about('every row of the sweep ran to the end'),
    )
    .toEqual([]);
  for (const each of passes) {
    const { row, status, settled, emulation, now, results } = each;
    const under = cell.sweep ? `, under ${row.id}` : '';
    expect
      .soft(status, `${cell.path} answers ${cell.expectedStatus}${under}`)
      .toBe(cell.expectedStatus);
    expect.soft(settled ? null : STILL_BUSY, `${cell.path} settles${under}`).toBeNull();
    expect
      .soft(
        each.enhanced === false ? stillEnhancingText(each.held) : null,
        `${cell.path} enhances${under}`,
      )
      .toBeNull();
    expect.soft(emulation, `the ${row.id} row's media emulation`).toEqual([]);
    expect
      .soft(
        each.isolation.map((finding) => `${finding.expected}, found ${finding.actual}`),
        about(`the swept test started clean${under}`),
      )
      .toEqual([]);
    expect
      .soft(
        each.sweptPack.map((finding) => `${finding.expected}, rendered ${finding.actual}`),
        about(`the swept pack's tuple, as the page rendered it${under}`),
      )
      .toEqual([]);
    expect.soft(new Date(now).toISOString(), `the page's clock${under}`).toBe(FIXED_TIME);
    expect
      .soft(
        results.violations.map(
          (rule) => `${rule.id}: ${rule.nodes.length} element(s), ${rule.help}`,
        ),
        about(`axe, WCAG 2.2 AA${under}`),
      )
      .toEqual([]);
    expect
      .soft(
        each.suiteFailures
          .filter((failure) => failure.exceptionId === undefined)
          .map(
            (failure) =>
              `${failure.check} ${failure.rule} on ${failure.surface} at ${failure.viewport}${failure.element?.selector ? `, ${failure.element.selector}` : ''}: ${failure.actual}`,
          ),
        about(`Slice 2's suites${under}`),
      )
      .toEqual([]);
  }
  testInfo.annotations.push({
    type: SOFT_FAILURES_ANNOTATION,
    description: String((testInfo.errors ?? []).length - softBefore),
  });
}
