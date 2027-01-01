import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from 'yaml';
import { createAppearanceRegistry } from '../../packages/appearance/src/index';
import { contractFixture } from '../../packages/variant-contract/src/node/fixtures';
import {
  accepts,
  cellAnnotations,
  defaultTuple,
  FRAMED_ANNOTATION,
  framedNote,
  planCells,
  siteTextFor,
  workRoutes,
  type BuildMeta,
} from './cells';
import { tupleKey } from './coverage';
import { isReason } from './lib/checks';
import { requiredChecks } from './lib/checks';
import { PREFERENCE_ROWS, VIEWPORTS } from './lib/matrix';
import { REFERENCE_ID } from '../external-variant/id';
import { loadRegistrations, type Registrations } from './lib/registration';
import { checkoutMeta, clone, fallbackPacks, TIERS, withTierPacks } from './plan-fixtures';

let registrations: Registrations;
test.before(async () => {
  registrations = await loadRegistrations();
});

test('the PR plan: each sentinel at every viewport in the default row, and every row once on the first composition', () => {
  const plan = planCells({ meta: checkoutMeta(), registrations, mode: 'pr' });
  const ids = plan.cells.map(
    (cell) => `${cell.target} ${cell.state} ${cell.path} ${cell.tuple.displayMode}`,
  );
  // The first composition, Editorial Evidence, the platform default (#13),
  // carries each state's sentinel; the fallback composition and Kinetic
  // Cosmos run complete.
  assert.deepEqual(ids.sort(), [
    'aurora-glass complete / system',
    'chapters complete / system',
    'demo-studio content /studio?task=content system',
    'editorial-evidence complete / system',
    'editorial-evidence last-known-good / system',
    'editorial-evidence missing-media / system',
    'editorial-evidence not-found /quality-no-such-page system',
    'editorial-evidence sparse / system',
    'editorial-evidence unavailable / system',
    'fallback complete / system',
    'flux complete / system',
    'horizontal-cinema complete / system',
    'kinetic-cosmos complete / system',
    'lens complete / system',
    'login signed-out /studio/sign-in system',
    'mission-control complete / system',
    'obsidian-atelier complete / system',
    'pull-request complete / system',
    'raw-grid complete / system',
    'schematic complete / system',
    'shell complete / system',
    'singular complete / system',
    'spatial-bento complete / system',
    'studio look /studio system',
    'swiss-signal complete / system',
    'terra-field complete / system',
  ]);
  const extraRows = PREFERENCE_ROWS.length - 1;
  assert.equal(plan.tests.length, plan.cells.length * VIEWPORTS.length + extraRows);
  const rows = plan.tests.filter((each) => each.row.id !== 'default');
  assert.deepEqual(
    rows.map((each) => `${each.cell.state} ${each.cell.path} ${each.viewport.id}`),
    Array(extraRows).fill('complete / 1440x900'),
  );
  // The stand-in states are planned, and skip with their declared reason,
  // as does the high-contrast row, which quality/units/fallback.ts excludes
  // until the site pages render a presentation boundary.
  const skipped = plan.tests.filter((each) => each.skip);
  assert.deepEqual(
    [
      ...new Set(
        skipped.map((each) => (each.row.id === 'high-contrast' ? each.row.id : each.cell.state)),
      ),
    ].sort(),
    ['high-contrast', 'last-known-good', 'unavailable'],
  );
  for (const each of skipped) assert.ok(plan.reasons.includes(each.skip!), each.skip);
  for (const reason of plan.reasons) assert.ok(isReason(reason), reason);
  assert.deepEqual(plan.targets, [
    { kind: 'composition', id: 'aurora-glass' },
    { kind: 'composition', id: 'chapters' },
    { kind: 'composition', id: 'editorial-evidence' },
    { kind: 'composition', id: 'fallback' },
    { kind: 'composition', id: 'flux' },
    { kind: 'composition', id: 'horizontal-cinema' },
    { kind: 'composition', id: 'kinetic-cosmos' },
    { kind: 'composition', id: 'lens' },
    { kind: 'composition', id: 'mission-control' },
    { kind: 'composition', id: 'obsidian-atelier' },
    { kind: 'composition', id: 'pull-request' },
    { kind: 'composition', id: 'raw-grid' },
    { kind: 'composition', id: 'schematic' },
    { kind: 'composition', id: 'shell' },
    { kind: 'composition', id: 'singular' },
    { kind: 'composition', id: 'spatial-bento' },
    { kind: 'composition', id: 'swiss-signal' },
    { kind: 'composition', id: 'terra-field' },
    { kind: 'surface', id: 'demo-studio' },
    { kind: 'surface', id: 'login' },
    { kind: 'surface', id: 'studio' },
  ]);
});

test('the full plan: the covering array on complete, and every other route and state in each display mode', () => {
  const plan = planCells({ meta: checkoutMeta(), registrations, mode: 'full' });
  const composition = plan.cells.filter((cell) => cell.kind === 'composition');
  const route = workRoutes(contractFixture('complete'))[0]!;
  assert.equal(route, '/work/project-name');
  for (const mode of ['system', 'light', 'dark', 'high-contrast']) {
    for (const [state, at] of [
      ['complete', '/'],
      ['complete', route],
      ['sparse', '/'],
      ['missing-media', '/'],
      ['not-found', '/quality-no-such-page'],
    ]) {
      assert.ok(
        composition.some(
          (cell) => cell.state === state && cell.path === at && cell.tuple.displayMode === mode,
        ),
        `${state} ${at} ${mode}`,
      );
    }
  }
  for (const row of plan.coverage.rows) {
    assert.ok(
      composition.some(
        (cell) =>
          cell.state === 'complete' && cell.path === '/' && tupleKey(cell.tuple) === tupleKey(row),
      ),
      tupleKey(row),
    );
  }
  const login = plan.cells.filter((cell) => cell.target === 'login');
  assert.deepEqual(login.map((cell) => cell.path).sort(), [
    '/studio/sign-in',
    '/studio/sign-in?state=error',
    '/studio/sign-in?state=failed',
    '/studio/sign-in?state=rate_limited&retryAfter=30',
    '/studio/sign-in?state=session_ended',
  ]);
  assert.equal(plan.tests.length, plan.cells.length * VIEWPORTS.length * PREFERENCE_ROWS.length);
  assert.equal(new Set(plan.cells.map((cell) => cell.id)).size, plan.cells.length);
  // Every cell takes the default row's reload conditions in a full run.
  assert.ok(plan.tests.every((each) => each.conditions));
  const firstViewport = plan.tests.filter(
    (each) => each.row.id === 'default' && each.viewport === VIEWPORTS[0],
  );
  assert.equal(firstViewport.length, plan.cells.length);
  for (const each of firstViewport) {
    const owed = requiredChecks(each.row.id, each.viewport.id, each.conditions);
    for (const check of ['inventory', 'reflow', 'enhancement']) assert.ok(owed.includes(check));
  }
});

test('a PR run takes the reload conditions on the first default and the tier sentinels alone', () => {
  const plan = planCells({ meta: withTierPacks(checkoutMeta()), registrations, mode: 'pr' });
  const taking = new Set(plan.tests.filter((each) => each.conditions).map((each) => each.cell));
  // The first default is the platform default's (#13), whichever composition sorts first.
  const first = plan.cells.find(
    (cell) =>
      cell.kind === 'composition' &&
      cell.target === 'editorial-evidence' &&
      cell.state === 'complete' &&
      cell.path === '/' &&
      cell.tuple.displayMode === 'system' &&
      !cell.pack,
  );
  assert.deepEqual(
    [...taking].map((cell) => cell.id).sort(),
    [first!, ...plan.cells.filter((cell) => cell.pack)].map((cell) => cell.id).sort(),
  );
  // The rest, such as sparse and the 404 page, owe none of them.
  const sparse = plan.tests.find(
    (each) => each.cell.state === 'sparse' && each.viewport === VIEWPORTS[0],
  )!;
  assert.ok(
    !requiredChecks('default', sparse.viewport.id, sparse.conditions).includes('inventory'),
  );
});

test("a PR run takes the reload conditions on every change-directed cell, where a changed variant's content and enhancement regressions show", () => {
  const meta = withTierPacks(fallbackPacks(checkoutMeta()));
  const language = meta.PACKS!.find((pack) => pack.kind === 'design-language' && !pack.fixture)!;
  // A second shipping stable language, so the changed variant meets one that isn't the first default's.
  const wider: BuildMeta = {
    ...meta,
    PACKS: [...meta.PACKS!, clone(language, 'second-language', 'stable', false)],
  };
  const plan = planCells({
    meta: wider,
    registrations,
    mode: 'pr',
    changes: [{ axis: 'variant', id: 'fallback', paths: ['packages/fallback-composition/x.ts'] }],
  });
  const directed = plan.cells.filter((cell) => cell.changed);
  // One cell per stable shipping language, on the default scheme and
  // typography: no pair with the night-only scheme or any profile.
  assert.deepEqual(directed.map((cell) => cell.tuple.designLanguage).sort(), [
    'platform-neutral',
    'second-language',
  ]);
  assert.ok(!directed.some((cell) => cell.tuple.colorScheme === 'night-only'));
  for (const cell of directed) {
    const tests = plan.tests.filter((each) => each.cell === cell);
    assert.ok(tests.length > 0, cell.id);
    assert.ok(
      tests.every((each) => each.conditions),
      `${cell.id} runs the reload conditions`,
    );
    const first = tests.find(
      (each) => each.row.id === 'default' && each.viewport === VIEWPORTS[0],
    )!;
    for (const check of ['inventory', 'enhancement']) {
      assert.ok(
        requiredChecks('default', first.viewport.id, first.conditions).includes(check),
        check,
      );
    }
  }
});

test('a changed generator scheme directs no cell, and plans without throwing in a PR or full run (#20)', () => {
  const meta = withTierPacks(checkoutMeta());
  const scheme = meta.PACKS!.find((pack) => pack.kind === 'color-scheme' && !pack.fixture)!;
  const generator = (id: string, fixture: boolean) => {
    const pack = clone(scheme, id, 'experimental', fixture);
    return {
      ...pack,
      manifest: {
        ...pack.manifest,
        generator: { id: 'fixture-seed', version: 1, input: 'seed-color' },
      },
    } as typeof pack;
  };
  const wider: BuildMeta = {
    ...meta,
    PACKS: [...meta.PACKS!, generator('fixture-seed', true), generator('shipping-seed', false)],
  };
  const sentinels = planCells({ meta: wider, registrations, mode: 'pr' }).cells.length;
  for (const id of ['fixture-seed', 'shipping-seed']) {
    const plan = planCells({
      meta: wider,
      registrations,
      mode: 'pr',
      changes: [{ axis: 'colorScheme', id, paths: [`packages/x/packs/${id}/manifest.json`] }],
    });
    assert.equal(plan.cells.filter((cell) => cell.changed).length, 0, id);
    assert.equal(plan.cells.length, sentinels, id);
  }
  // Beside a changed plain scheme, the plain scheme still meets every variant.
  const both = planCells({
    meta: wider,
    registrations,
    mode: 'pr',
    changes: [
      { axis: 'colorScheme', id: 'shipping-seed', paths: [] },
      { axis: 'colorScheme', id: scheme.manifest.id, paths: [] },
    ],
  });
  const directed = both.cells.filter((cell) => cell.changed);
  assert.ok(directed.length > 0);
  assert.ok(directed.every((cell) => cell.tuple.colorScheme === scheme.manifest.id));
  // The full run directs every shipping pack but the generator one.
  const full = planCells({ meta: wider, registrations, mode: 'full' });
  assert.ok(!full.cells.some((cell) => cell.tuple.colorScheme === 'shipping-seed'));
  assert.ok(!full.changes.some((change) => change.id === 'shipping-seed'));
});

test('each tier pack has a sentinel on the fallback composition, and other fixture packs stay out', () => {
  const meta = withTierPacks(checkoutMeta());
  const plan = planCells({ meta, registrations, mode: 'pr' });
  const sentinels = plan.cells.filter((cell) => cell.pack);
  const covered = sentinels.flatMap((cell) => cell.pack!.split(' ')).sort();
  assert.deepEqual(
    covered,
    ['language', 'scheme', 'typography']
      .flatMap((axis) => TIERS.map((tier) => `fixture-${axis}-${tier}`))
      .sort(),
  );
  for (const cell of sentinels) {
    assert.equal(cell.target, 'fallback');
    assert.equal(cell.state, 'complete');
    assert.ok(cell.fixture, 'a tier pack cell is a fixture cell');
    // Every row at the first viewport, so each tier meets every row on a PR.
    const rows = plan.tests
      .filter((each) => each.cell === cell && each.viewport === VIEWPORTS[0])
      .map((each) => each.row.id);
    assert.deepEqual(
      rows,
      PREFERENCE_ROWS.map((row) => row.id),
      cell.id,
    );
  }
  const full = planCells({ meta, registrations, mode: 'full' });
  assert.ok(!full.cells.some((cell) => tupleKey(cell.tuple).includes('fixture-dark-only')));
  assert.ok(full.coverage.rows.some((row) => row.colorScheme === 'night-only'));
});

test('only tuples the #19 resolver renders as asked become cells', () => {
  const meta = withTierPacks(checkoutMeta());
  const registry = createAppearanceRegistry(meta);
  assert.ok(accepts(registry, defaultTuple('fallback', 'system'), 'read-only'));
  const night = (displayMode: string) => ({
    ...defaultTuple('fallback', displayMode),
    colorScheme: 'night-only',
  });
  assert.ok(accepts(registry, night('dark'), 'read-only'));
  // It has no light mode, and pins system to dark.
  assert.ok(!accepts(registry, night('light'), 'read-only'));
  assert.ok(!accepts(registry, night('system'), 'read-only'));
  // Nothing registers it, so the first-party scheme renders in its place.
  assert.ok(
    !accepts(registry, { ...defaultTuple('fallback', 'light'), colorScheme: 'nope' }, 'read-only'),
  );
  const plan = planCells({ meta, registrations, mode: 'full' });
  for (const cell of plan.cells.filter((each) => each.kind === 'composition')) {
    assert.ok(accepts(registry, cell.tuple, 'read-only'), tupleKey(cell.tuple));
  }
  assert.ok(plan.coverage.uncoverable.includes('colorScheme=night-only × displayMode=light'));
});

test("a cell's site document publishes its tuple, the fallback composition by a variant nothing registers", () => {
  const site = parse(
    siteTextFor(contractFixture('complete'), {
      ...defaultTuple('fallback', 'dark'),
      typography: 'fixture-typography-stable',
    }),
  ) as { appearance: Record<string, string>; visitorControls: unknown };
  assert.deepEqual(site.appearance, {
    variant: 'missing-variant',
    designLanguage: 'platform-neutral',
    colorScheme: 'warm-parchment',
    typography: 'fixture-typography-stable',
    displayMode: 'dark',
  });
  assert.ok(site.visitorControls, "the fixture's other settings stay");
  const other = parse(
    siteTextFor(contractFixture('complete'), defaultTuple('kinetic', 'light')),
  ) as {
    appearance: Record<string, string>;
  };
  assert.equal(other.appearance.variant, 'kinetic');
});

test("a unit's notApplicable skips the cells it names with its reason, and an engine's goes to that engine", () => {
  const units = [
    {
      id: 'fallback',
      interactions: [],
      primaryActions: [],
      notApplicable: [
        {
          match: { state: 'sparse', viewport: '390x844' },
          reason: 'Sparse has nothing to reflow at 390.',
        },
        {
          match: { row: 'forced-colors', engine: 'webkit' },
          reason: 'WebKit has no forced colors.',
        },
      ],
    },
  ];
  const plan = planCells({
    meta: checkoutMeta(),
    registrations: { ...registrations, units },
    mode: 'full',
  });
  // The fallback composition's cells: its unit is the one that names them.
  const fallback = plan.tests.filter((each) => each.cell.target === 'fallback');
  const sparse = fallback.filter(
    (each) => each.cell.state === 'sparse' && each.viewport.id === '390x844',
  );
  assert.ok(sparse.length > 0);
  for (const each of sparse) assert.equal(each.skip, 'Sparse has nothing to reflow at 390.');
  const forced = fallback.filter(
    (each) => each.row.id === 'forced-colors' && each.cell.kind === 'composition',
  );
  for (const each of forced)
    assert.deepEqual(each.engineSkips, { webkit: 'WebKit has no forced colors.' });
  assert.ok(plan.reasons.includes('Sparse has nothing to reflow at 390.'));
  const other = fallback.filter(
    (each) => each.cell.state === 'sparse' && each.viewport.id !== '390x844',
  );
  // Another composition's cells are its own unit's to exclude, and this one names none of them.
  assert.ok(
    plan.tests
      .filter((each) => each.cell.target === 'kinetic-cosmos' && each.cell.state === 'sparse')
      .every((each) => each.skip !== 'Sparse has nothing to reflow at 390.'),
  );
  for (const each of other) assert.equal(each.skip, undefined);
});

/**
 * `meta` with the reference variant registered, as --external-variant's
 * install registers it, standing in as Obsidian Atelier's twin.
 */
function withReference(meta: BuildMeta): BuildMeta {
  const base = meta.VARIANTS.find(({ manifest }) => manifest.id === 'obsidian-atelier')!;
  return {
    ...meta,
    VARIANTS: [
      ...meta.VARIANTS,
      { ...base, manifest: { ...base.manifest, id: REFERENCE_ID, name: REFERENCE_ID } },
    ],
  } as BuildMeta;
}

/** The checkout's registrations without the unit for `id`: the plan before it had one. */
const withoutUnit = (id: string): Registrations => ({
  ...registrations,
  units: registrations.units.filter((unit) => unit.id !== id),
});

const testKeys = (plan: ReturnType<typeof planCells>) =>
  plan.tests.map((each) => `${each.cell.id} ${each.viewport.id} ${each.row.id}`);

test("the reference variant's unit carries the in-repo units' high-contrast exclusion to its cells, and changes nothing else", () => {
  const unit = registrations.units.find(({ id }) => id === REFERENCE_ID);
  assert.ok(unit, `quality/units/${REFERENCE_ID}.ts registers`);
  // The same entry, with the same reason, as each in-repo composition's.
  const fallback = registrations.units.find(({ id }) => id === 'fallback')!;
  assert.deepEqual(unit.notApplicable, fallback.notApplicable);
  assert.deepEqual(unit.notApplicable[0]!.match, { row: 'high-contrast' });
  const reason = unit.notApplicable[0]!.reason;

  const meta = withReference(checkoutMeta());
  const plan = planCells({ meta, registrations, mode: 'full' });
  const before = planCells({ meta, registrations: withoutUnit(REFERENCE_ID), mode: 'full' });
  const row = (each: (typeof plan.tests)[number]) =>
    each.cell.target === REFERENCE_ID && each.row.id === 'high-contrast';
  const ran = before.tests.filter((each) => row(each) && each.skip === undefined);
  assert.ok(ran.length > 0, "without the unit, the row runs in the reference variant's cells");
  const skipped = plan.tests.filter(row);
  assert.ok(skipped.length > 0);
  for (const each of skipped) assert.ok(each.skip, each.cell.id);
  assert.equal(plan.tests.filter((each) => row(each) && each.skip === reason).length, ran.length);
  assert.ok(
    plan.tests.some((each) => each.cell.target === REFERENCE_ID && each.skip === undefined),
    'its other rows still run',
  );

  // The same tests, each skipped as before, but the row in the reference variant's cells.
  assert.deepEqual(testKeys(plan), testKeys(before));
  const changed = plan.tests.filter((each, at) => each.skip !== before.tests[at]!.skip);
  assert.equal(changed.length, ran.length);
  for (const each of changed) assert.ok(row(each) && each.skip === reason, each.cell.id);
  assert.deepEqual(plan.cells, before.cells);
  assert.deepEqual(plan.reasons, before.reasons);
});

test('without the reference variant, its unit is accepted and plans nothing', () => {
  const meta = checkoutMeta();
  assert.ok(!meta.VARIANTS.some(({ manifest }) => manifest.id === REFERENCE_ID));
  assert.ok(registrations.units.some(({ id }) => id === REFERENCE_ID));
  for (const mode of ['pr', 'full'] as const) {
    const plan = planCells({ meta, registrations, mode });
    const before = planCells({ meta, registrations: withoutUnit(REFERENCE_ID), mode });
    assert.deepEqual(
      plan.tests.map((each) => [each.cell.id, each.viewport.id, each.row.id, each.skip]),
      before.tests.map((each) => [each.cell.id, each.viewport.id, each.row.id, each.skip]),
    );
    assert.ok(plan.cells.every((cell) => cell.target !== REFERENCE_ID));
  }
});

test('a unit for any other id the build registers as no variant or pack fails the plan', () => {
  const unit = (id: string) => ({
    id,
    interactions: [],
    primaryActions: [],
    notApplicable: [
      { match: { row: 'high-contrast' }, reason: 'A stray unit names nothing here.' },
    ],
  });
  const stray = { ...registrations, units: [...registrations.units, unit('no-such-variant')] };
  const named =
    /quality\/units\/no-such-variant\.ts names no-such-variant, which this build registers as no variant or pack/;
  assert.throws(
    () => planCells({ meta: checkoutMeta(), registrations: stray, mode: 'full' }),
    named,
  );
  // Registering the reference variant excuses its unit alone.
  assert.throws(
    () => planCells({ meta: withReference(checkoutMeta()), registrations: stray, mode: 'pr' }),
    named,
  );
  // A pack's unit is a registered id's.
  const pack = (checkoutMeta().PACKS ?? []).find((each) => !each.fixture)!.manifest.id;
  planCells({
    meta: checkoutMeta(),
    registrations: { ...registrations, units: [...registrations.units, unit(pack)] },
    mode: 'pr',
  });
});

test('the plan is the same each time', () => {
  const a = planCells({ meta: checkoutMeta(), registrations, mode: 'full' });
  const b = planCells({ meta: checkoutMeta(), registrations, mode: 'full' });
  assert.deepEqual(
    a.tests.map((each) => `${each.cell.id} ${each.viewport.id} ${each.row.id}`),
    b.tests.map((each) => `${each.cell.id} ${each.viewport.id} ${each.row.id}`),
  );
});

test("a surface's requiresScript reason goes on each of its cells, and on no other", () => {
  const plan = planCells({ meta: checkoutMeta(), registrations, mode: 'full' });
  // Owner Studio (#8) and Demo Studio (#9) each say why, in their own words.
  const scripted = new Map(
    registrations.surfaces.flatMap((each) =>
      each.requiresScript ? [[each.id, each.requiresScript.reason] as const] : [],
    ),
  );
  assert.deepEqual([...scripted.keys()].sort(), ['demo-studio', 'studio']);
  for (const [id, reason] of scripted) {
    assert.ok(isReason(reason), id);
    const own = plan.cells.filter((cell) => cell.target === id);
    assert.ok(own.length > 0, id);
    for (const cell of own) {
      assert.equal(cell.requiresScript, reason, cell.id);
      // Its report says why, from the start, so a cell that throws says so too.
      assert.deepEqual(cellAnnotations(cell), [{ type: 'requires-script', description: reason }]);
    }
  }
  for (const cell of plan.cells.filter((each) => !scripted.has(each.target))) {
    assert.equal(cell.requiresScript, undefined, cell.id);
    assert.deepEqual(cellAnnotations(cell), [], cell.id);
  }
});

test("a PR's sentinel rows don't grow with the catalog: three shipping packs or seventy-four plan the same cells (#20)", () => {
  const small = withTierPacks(fallbackPacks(checkoutMeta()));
  // Enough more shipping packs for 74, spread across the axes and the tiers.
  const shipping = (meta: BuildMeta) => meta.PACKS!.filter((pack) => !pack.fixture).length;
  const base = (kind: string) => small.PACKS!.find((pack) => pack.kind === kind && !pack.fixture)!;
  const kinds = ['design-language', 'color-scheme', 'typography'] as const;
  const extra = Array.from({ length: 74 - shipping(small) }, (_, index) =>
    clone(base(kinds[index % 3]!), `catalog-pack-${index + 1}`, TIERS[index % 3]!, false),
  );
  const large: BuildMeta = { ...small, PACKS: [...small.PACKS!, ...extra] };
  assert.ok(shipping(small) <= 4);
  assert.equal(shipping(large), 74);
  const plan = (meta: BuildMeta) => planCells({ meta, registrations, mode: 'pr' });
  const ids = (meta: BuildMeta, sentinel: boolean) =>
    plan(meta)
      .cells.filter((cell) => !sentinel || cell.sentinel)
      .map((cell) => cell.id)
      .sort();
  assert.deepEqual(ids(large, true), ids(small, true));
  assert.deepEqual(ids(large, false), ids(small, false));
  assert.equal(plan(large).tests.length, plan(small).tests.length);
  // The full plan still covers every pack.
  const full = planCells({ meta: large, registrations, mode: 'full' });
  assert.ok(full.cells.some((cell) => cell.tuple.designLanguage === 'catalog-pack-1'));
});

test("a surface's framed reason goes on each of its cells, and on no other, and its report's note names both checks it left to the frame's cells", () => {
  const plan = planCells({ meta: checkoutMeta(), registrations, mode: 'full' });
  const framed = registrations.surfaces.filter((each) => each.framed);
  assert.deepEqual(
    framed.map((each) => each.id),
    ['demo-studio', 'studio'],
  );
  for (const surface of framed) {
    const reason = surface.framed!.reason;
    assert.ok(isReason(reason), surface.id);
    const own = plan.cells.filter((cell) => cell.target === surface.id);
    assert.ok(own.length > 0, surface.id);
    for (const cell of own) assert.equal(cell.framed, reason, cell.id);
  }
  const framedIds = new Set(framed.map((each) => each.id));
  for (const cell of plan.cells.filter((each) => !framedIds.has(each.target))) {
    assert.equal(cell.framed, undefined, cell.id);
  }
  const reason = framed.find((each) => each.id === 'demo-studio')!.framed!.reason;
  const demo = plan.cells.filter((cell) => cell.target === 'demo-studio');
  assert.deepEqual(framedNote(demo[0]!, 25), {
    type: FRAMED_ANNOTATION,
    description: `25 contrast items and the focus walk inside the frame left to its composition cells: ${reason}`,
  });
  assert.match(framedNote(demo[0]!, 1).description, /^1 contrast item and the focus walk inside/);
});
