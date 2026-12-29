import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';
import { PLATFORM_DEFAULTS } from '../../packages/appearance/src/index';
import { planCells, type Plan } from './cells';
import { readChanges } from './lib/changes';
import { runShard } from './lib/env';
import { RUN_ENGINES } from './lib/matrix';
import { perfCells } from './lib/perf/plan';
import {
  assignShards,
  CATALOG_MAX_SHARDS,
  CATALOG_SCALE_SHARDS,
  CELL_SPEC,
  directedLoad,
  GROUP_BUDGET,
  groupKey,
  HARNESS_SPECS,
  harnessProject,
  isDirected,
  loadDurations,
  onPack,
  PERF_SPEC,
  PERF_TAG,
  pickShardCount,
  PR_QUALITY_PARALLEL,
  planGroups,
  projectGrep,
  prShard,
  serverProject,
  shardTests,
  shardEstimate,
  shardFiles,
  shardWall,
  SHARD_CEILING,
  SHARD_FIXED,
  SHARD_WORKERS,
  splitGroups,
  testKey,
  testTag,
  testWeight,
  type ShardDurations,
  type ShardGroup,
} from './lib/pr-shards';
import { QUALITY_BUILD_ENV } from './lib/build.mjs';
import { releaseDurations } from './lib/full-shards';
import { shardOutputs } from './pr-count';
import { loadRegistrations, type Registrations } from './lib/registration';
import { cellServer, planServers, serverId } from './lib/server';
import { parseRunArgs } from './run';
import { SWEEP_VIEWPORT } from './lib/sweep';
import { checkoutMeta, clone, withTierPacks } from './plan-fixtures';

/** The viewport a swept test runs at (lib/sweep.ts). */
const SWEEP_VIEWPORT_ID = SWEEP_VIEWPORT.id;

// quality:pr's shards (lib/pr-shards.ts): every shard plans the whole PR set
// and runs only its own test groups, so the shards' tests are the unsharded
// run's tests, each exactly once.

const ENGINES = RUN_ENGINES.pr;
const RAW_CI = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
interface Job {
  readonly name?: string;
  readonly if?: string;
  readonly needs?: readonly string[];
  readonly outputs?: Readonly<Record<string, string>>;
  readonly env?: Readonly<Record<string, string>>;
  readonly strategy?: {
    readonly 'max-parallel'?: number | string;
    readonly matrix?: { readonly shard?: unknown };
  };
  readonly steps?: readonly {
    readonly id?: string;
    readonly name?: string;
    readonly run?: string;
    readonly env?: Readonly<Record<string, string>>;
  }[];
}
const CI = parse(RAW_CI) as { jobs: Record<string, Job> };

let registrations: Registrations;
const plans: { name: string; plan: Plan }[] = [];
test.before(async () => {
  registrations = await loadRegistrations();
  const meta = withTierPacks(checkoutMeta());
  const changed = readChanges(meta, {
    QUALITY_CHANGED_FILES: JSON.stringify(['packages/fallback-composition/src/index.tsx']),
  }).changes;
  plans.push(
    { name: 'the PR set', plan: planCells({ meta, registrations, mode: 'pr' }) },
    {
      name: 'the PR set with a changed variant',
      plan: planCells({ meta, registrations, mode: 'pr', changes: changed }),
    },
    {
      name: "the checkout's PR set, no tier packs",
      plan: planCells({ meta: checkoutMeta(), registrations, mode: 'pr' }),
    },
  );
  // A PR that changes one non-default stable pack: the [37] rule runs every
  // variant on it, each cell a pack cell at the measured pack weights.
  const language = meta.PACKS!.find((pack) => pack.kind === 'design-language' && !pack.fixture)!;
  const onePack = {
    ...meta,
    PACKS: [...meta.PACKS!, clone(language, 'second-language', 'stable', false)],
  };
  const packPlan = planCells({
    meta: onePack,
    registrations,
    mode: 'pr',
    changes: [{ axis: 'designLanguage', id: 'second-language', paths: [] }],
  });
  assert.ok(
    packPlan.cells.some((cell) => cell.changed && onPack(cell.tuple)),
    'the changed pack directs pack cells',
  );
  plans.push({ name: 'the PR set with one changed non-default pack', plan: packPlan });
  // And the same after a fifth composition registers (#17): every variant runs on the changed pack.
  const base = onePack.VARIANTS.find(({ manifest }) => manifest.id === 'obsidian-atelier')!;
  const fifth = {
    ...onePack,
    VARIANTS: [
      ...onePack.VARIANTS,
      { ...base, manifest: { ...base.manifest, id: 'fifth-composition', name: 'Fifth' } },
    ],
  };
  // Its quality unit, as every composition's: the same as Obsidian Atelier's.
  const unit = registrations.units.find(({ id }) => id === 'obsidian-atelier')!;
  const fifthPlan = planCells({
    meta: fifth,
    registrations: {
      ...registrations,
      units: [...registrations.units, { ...unit, id: 'fifth-composition' }],
    },
    mode: 'pr',
    changes: [{ axis: 'designLanguage', id: 'second-language', paths: [] }],
  });
  assert.ok(
    fifthPlan.targets.some((target) => target.id === 'fifth-composition'),
    'the fifth composition is planned',
  );
  plans.push({
    name: 'a fifth composition, and one changed non-default pack',
    plan: fifthPlan,
  });
});

/** The count the planner picks for the PR set, as quality-pr-plan emits it. */
const picked = () => pickShardCount(planGroups(plans[0]!.plan, ENGINES)).count;

/** Every planned cell test once per engine, as the unsharded run's verdict holds it to them. */
const unsharded = (plan: Plan) =>
  plan.tests.flatMap((each) =>
    ENGINES.map((engine) => testKey(each.cell.id, each.viewport.id, each.row.id, engine)),
  );

/** `count` synthetic cell groups of `weight` seconds each, none of them split. */
const synthetic = (count: number, weight: number): ShardGroup[] =>
  Array.from({ length: count }, (_, at) => ({
    project: `chromium s${at}`,
    file: CELL_SPEC,
    tests: [],
    costs: [],
    weight,
  }));

/**
 * The count's formula: `picked`'s shards of `groups`, split, all hold the
 * ceiling, and one fewer puts a shard over, so the count is the fewest
 * whose estimates are all within SHARD_CEILING.
 */
function assertFewest(
  groups: readonly ShardGroup[],
  picked: {
    readonly count: number;
    readonly shards: readonly { readonly groups: readonly ShardGroup[] }[];
  },
  durations: Pick<ShardDurations, 'group'> = loadDurations(),
  name = '',
) {
  assert.ok(picked.count >= 1 && picked.count <= CATALOG_MAX_SHARDS, `${name}: ${picked.count}`);
  assert.equal(picked.shards.length, picked.count, name);
  for (const shard of picked.shards) {
    assert.ok(
      shardEstimate(shard) <= SHARD_CEILING,
      `${name}: a shard at ${shardEstimate(shard)}s`,
    );
  }
  if (picked.count > 1) {
    const fewer = Math.max(
      ...assignShards(splitGroups(groups, GROUP_BUDGET, durations), picked.count - 1).map(
        shardEstimate,
      ),
    );
    assert.ok(fewer > SHARD_CEILING, `${name}: ${picked.count - 1} shards would do, at ${fewer}s`);
  }
}

test('the count is the fewest shards whose estimates all hold the ceiling, whatever the plan, and more than 160 fails, naming the group', () => {
  const durations = { group: 5 };
  // 125 s fixed and two workers a shard: two 385 s groups fit one shard, and two 770 s groups a shard.
  assert.equal(pickShardCount(synthetic(2, 385), durations).count, 1);
  assert.equal(pickShardCount(synthetic(8, 770), durations).count, 4);
  // No base cap: a plan that needs 12, 14, or 160 gets them.
  assert.equal(pickShardCount(synthetic(24, 770), durations).count, 12);
  assert.equal(pickShardCount(synthetic(28, 770), durations).count, 14);
  assert.equal(CATALOG_MAX_SHARDS, 160);
  assert.equal(pickShardCount(synthetic(320, 770), durations).count, CATALOG_MAX_SHARDS);
  assert.throws(
    () => pickShardCount(synthetic(321, 770), durations),
    new RegExp(
      `^Error: Even ${CATALOG_MAX_SHARDS} shards leave one at about 1665s, over the ${SHARD_CEILING}s ceiling\\. Its heaviest group is chromium s\\d+ ${CELL_SPEC}, at about 770s\\.$`,
    ),
  );
  // One fewer always breaks the ceiling: the count is the least that holds.
  for (const groups of [
    synthetic(2, 385),
    synthetic(8, 770),
    synthetic(24, 770),
    synthetic(28, 770),
    synthetic(320, 770),
  ]) {
    assertFewest(groups, pickShardCount(groups, durations), durations, `${groups.length} groups`);
  }
});

test('a push that changes every first-party variant at once, 126 shards here, takes the fewest that fit, and changed variants that alone need more than 160 fail, naming the group', () => {
  const durations = { group: 5 };
  // Two 770 s groups a shard, one a worker.
  const varied = (count: number): ShardGroup[] =>
    synthetic(count, 770).map((group, at) => ({
      ...group,
      project: `chromium variant${at}`,
      variant: true as const,
    }));
  // A base of 10 shards beside the changed variants' 116: 126 in all.
  const landing = [...synthetic(20, 770), ...varied(232)];
  const picked = pickShardCount(landing, durations);
  assert.deepEqual([picked.variantShards, picked.count], [116, 126]);
  assertFewest(landing, picked, durations, 'every variant changed at once');
  assert.throws(
    () => pickShardCount(varied(330), durations),
    /^Error: Even 160 shards leave one at about \d+s, over the 900s ceiling \(the directed groups alone need more than 160 shard\(s\), the pack sweep's 0 and the changed variants' more than 160\)\. Its heaviest group is chromium variant\d+ cells\.spec\.ts, at about 770s\.$/,
  );
});

test("a PR's directed load, its pack sweep and its changed variants, counts as any other load does, and the log says what it alone needs", () => {
  const durations = { group: 5 };
  // A shard holds two 770 s groups, one a worker.
  const directed = (count: number, weight: number, kind: 'sweep' | 'variant'): ShardGroup[] =>
    synthetic(count, weight).map((group, at) => ({
      ...group,
      project: `chromium ${kind}${at}`,
      [kind]: true,
    }));
  const swept = (count: number, weight: number) => directed(count, weight, 'sweep');
  const varied = (count: number, weight: number) => directed(count, weight, 'variant');
  // No directed load: nothing for the log.
  assert.deepEqual(directedLoad(synthetic(28, 770), durations), {
    directedShards: 0,
    sweepShards: 0,
    variantShards: 0,
    catalogScale: false,
    reason: null,
  });
  // 2a's shape: a sweep that alone needs 8 beside the base's 6, so 14.
  const catalog = pickShardCount([...synthetic(12, 770), ...swept(16, 770)], durations);
  assert.deepEqual(
    [catalog.directedShards, catalog.sweepShards, catalog.variantShards, catalog.count],
    [8, 8, 0, 14],
  );
  assert.equal(
    catalog.reason,
    "the directed groups alone need 8 shard(s), the pack sweep's 8 and the changed variants' 0",
  );
  // A changed variant's cells count the same way: 2c's shape, which needs 13.
  const variant = pickShardCount([...synthetic(13, 770), ...varied(12, 770)], durations);
  assert.deepEqual(
    [variant.directedShards, variant.sweepShards, variant.variantShards, variant.count],
    [6, 0, 6, 13],
  );
  // Both kinds count together, once.
  assert.equal(directedLoad([...swept(4, 770), ...varied(4, 770)], durations).directedShards, 4);
  // One small pack: the count is still the fewest that fit.
  const small = [...synthetic(8, 770), ...swept(1, 50)];
  assert.deepEqual(directedLoad(small, durations), {
    directedShards: 1,
    sweepShards: 1,
    variantShards: 0,
    catalogScale: false,
    reason:
      "the directed groups alone need 1 shard(s), the pack sweep's 1 and the changed variants' 0",
  });
  const fewest = pickShardCount(small, durations);
  assert.equal(fewest.count, 5);
  assertFewest(small, fewest, durations, 'one small pack');
  // The base needs no room of its own any more: a base of 13 beside a small directed load or a
  // large one takes the fewest the whole plan fits.
  for (const load of [swept(1, 50), varied(1, 50), [...swept(8, 770), ...varied(8, 770)]]) {
    const groups = [...synthetic(26, 770), ...load];
    assertFewest(groups, pickShardCount(groups, durations), durations, `${load.length} directed`);
  }
  // A changed variant's load takes what it needs, past the old 16, and fails only past 160.
  const many = pickShardCount(varied(40, 770), durations);
  assert.deepEqual([many.variantShards, many.count], [20, 20]);
  assert.throws(
    () => pickShardCount(varied(330, 770), durations),
    /^Error: Even 160 shards leave one at about \d+s, over the 900s ceiling \(the directed groups alone need more than 160 shard\(s\), the pack sweep's 0 and the changed variants' more than 160\)\. Its heaviest group is chromium variant\d+ cells\.spec\.ts, at about 770s\.$/,
  );
});

test('a catalog-scale sweep, one that alone needs more than 16, takes the fewest that fit up to 160 as any plan does, and the log names it', () => {
  const durations = { group: 5 };
  assert.equal(CATALOG_MAX_SHARDS, 160);
  assert.equal(CATALOG_SCALE_SHARDS, 16);
  // Each pack one 765 s test on a variant's sweep server: two packs a shard, one a worker.
  const packs = (count: number, from = 0): ShardGroup[] =>
    Array.from({ length: count }, (_, at) => {
      const cell = `composition:v complete / v/pack-${from + at}/s/t/system`;
      return {
        project: `chromium sweep${from + at}`,
        file: CELL_SPEC,
        tests: [testKey(cell, '1440x900', 'default', 'chromium')],
        costs: [765],
        packs: [`language: pack-${from + at}`],
        weight: 770,
        sweep: true as const,
      };
    });
  const varied = (count: number): ShardGroup[] =>
    synthetic(count, 770).map((group, at) => ({
      ...group,
      project: `chromium variant${at}`,
      variant: true as const,
    }));
  // A normal PR's sweep: the base's 6 and the sweep's 8.
  const normal = pickShardCount([...synthetic(12, 770), ...packs(16)], durations);
  assert.deepEqual([normal.catalogScale, normal.count], [false, 14]);
  // A sweep that alone needs 16 exactly isn't catalog-scale.
  const full = pickShardCount(packs(32), durations);
  assert.deepEqual([full.catalogScale, full.sweepShards, full.count], [false, 16, 16]);
  // #20's whole catalog in a PR: the sweep alone needs 33, so the count is the fewest the plan
  // fits, here 39 with the base's 6.
  const catalogGroups = [...synthetic(12, 770), ...packs(66)];
  const catalog = pickShardCount(catalogGroups, durations);
  assert.deepEqual([catalog.catalogScale, catalog.sweepShards, catalog.count], [true, 33, 39]);
  assert.equal(
    catalog.reason,
    "the directed groups alone need 33 shard(s), the pack sweep's 33 and the changed variants' 0, a catalog-scale sweep",
  );
  assertFewest(catalogGroups, catalog, durations, "#20's whole catalog");
  // Every language changed after #20: 13 shards alone and 19 with the base. Not catalog-scale,
  // and the count is the fewest that fit all the same.
  const bandGroups = [...synthetic(12, 770), ...packs(26)];
  const band = pickShardCount(bandGroups, durations);
  assert.deepEqual([band.catalogScale, band.sweepShards, band.count], [false, 13, 19]);
  assertFewest(bandGroups, band, durations, 'every language');
  // A real sweep's groups name each test's changed pack, by axis.
  const swept = planGroups(
    plans.find((each) => each.name === 'the PR set with one changed non-default pack')!.plan,
    ENGINES,
  ).filter((group) => group.sweep);
  assert.ok(swept.length > 0);
  for (const group of swept) {
    assert.equal(group.packs?.length, group.tests.length, groupKey(group));
    for (const pack of group.packs!)
      assert.match(pack, /^(language|scheme|typography): [a-z0-9-]+$/);
  }
  // Changed variants' groups beside a catalog-scale sweep add their own.
  const shared = pickShardCount([...synthetic(12, 770), ...packs(66), ...varied(4)], durations);
  assert.deepEqual(
    [shared.catalogScale, shared.variantShards, shared.directedShards, shared.count],
    [true, 2, 35, 41],
  );
  // Past 160 it fails, naming the heaviest group and its changed pack.
  assert.throws(
    () => pickShardCount(packs(321), durations),
    /^Error: Even 160 shards leave one at about \d+s, over the 900s ceiling \(the directed groups alone need more than 160 shard\(s\), the pack sweep's more than 160 and the changed variants' 0, a catalog-scale sweep\)\. Its heaviest group is chromium sweep\d+ cells\.spec\.ts, at about 770s, its heaviest changed pack language: pack-\d+\.$/,
  );
  // As the real sweep is: one group per variant, each test a changed pack, split into parts. A part
  // still names its heaviest pack.
  const perVariant = Array.from({ length: 70 }, (_, variant): ShardGroup => {
    const ids = Array.from({ length: 20 }, (_, pack) => pack);
    return {
      project: `chromium sweep-v${variant}`,
      file: CELL_SPEC,
      tests: ids.map((pack) =>
        testKey(
          `composition:v${variant} complete / v${variant}/lang-${pack}/s/t/system`,
          '1440x900',
          'default',
          'chromium',
        ),
      ),
      // Four packs a part, the second of each the heaviest.
      costs: ids.map((pack) => (pack % 4 === 1 ? 190 : 185)),
      packs: ids.map((pack) => `language: lang-${pack}`),
      weight: 5 + 15 * 185 + 5 * 190,
      sweep: true as const,
    };
  });
  const parts = splitGroups(perVariant, GROUP_BUDGET, durations);
  assert.equal(parts.length, 350);
  for (const part of parts) {
    assert.ok(part.part !== undefined && part.tests.length === 4, groupKey(part));
    assert.deepEqual(
      part.packs,
      part.tests.map((key) => `language: ${(JSON.parse(key) as string[])[0]!.split('/')[2]}`),
    );
  }
  assert.throws(
    () => pickShardCount(perVariant, durations),
    /^Error: Even 160 shards leave one at about \d+s, over the 900s ceiling \(the directed groups alone need more than 160 shard\(s\), the pack sweep's more than 160 and the changed variants' 0, a catalog-scale sweep\)\. Its heaviest group is chromium sweep-v\d+ cells\.spec\.ts #\d, at about 750s, its heaviest changed pack language: lang-(1|5|9|13|17)\.$/,
  );
  // A base of 13 beside the whole catalog takes 46, with no room of its own.
  const wideGroups = [...synthetic(26, 770), ...packs(66)];
  const wide = pickShardCount(wideGroups, durations);
  assert.deepEqual([wide.catalogScale, wide.count], [true, 46]);
  assertFewest(wideGroups, wide, durations, 'a base of 13 and the whole catalog');
  // Only the sweep's own load is catalog-scale: a changed variant's, however large, isn't, and
  // takes the fewest that fit up to 160 like any other.
  const variants = pickShardCount([...packs(8), ...varied(80)], durations);
  assert.deepEqual([variants.catalogScale, variants.count], [false, 44]);
  assert.equal(directedLoad(varied(120), durations).catalogScale, false);
  assert.throws(() => pickShardCount(varied(330), durations), /^Error: Even 160 shards leave one/);
});

test("every CI PR set's count is the fewest its shards hold the ceiling at, with or without directed cells, and its directed load is what the log says", (t) => {
  const directed = (plan: Plan) => plan.cells.some((cell) => cell.changed);
  // The count rides on the catalog: each registered composition adds its cells (Demo Studio's
  // Content task, #9, took the base PR set from 7 to 8; raw-grid, the eighth, to 9). So no band
  // is written down: each set's count is held to the formula, and printed.
  for (const { name, plan } of plans) {
    const groups = planGroups(plan, ENGINES);
    const picked = pickShardCount(groups);
    assertFewest(groups, picked, undefined, name);
    t.diagnostic(
      `${name}: ${picked.count} shard(s), ${shardOutputs(picked.count).parallel} at a time`,
    );
    if (!directed(plan)) {
      assert.deepEqual(
        [picked.directedShards, picked.catalogScale, picked.reason],
        [0, false, null],
        name,
      );
    }
  }
  const pickFor = (name: string) =>
    pickShardCount(planGroups(plans.find((each) => each.name === name)!.plan, ENGINES));
  const shape = ({
    count,
    directedShards,
    sweepShards,
    variantShards,
  }: ReturnType<typeof pickShardCount>) => ({ count, directedShards, sweepShards, variantShards });
  const pick = (name: string) => shape(pickFor(name));
  // 2c's and 2d's stable languages: a changed variant's cells alone need 5 or more, and they
  // take the count past the base's own, which is printed beside it.
  const name = 'the PR set with a changed variant';
  const variant = pick(name);
  assert.ok(variant.variantShards >= 5, `${variant.variantShards}`);
  assert.deepEqual(
    { ...variant, count: undefined },
    {
      count: undefined,
      directedShards: variant.variantShards,
      sweepShards: 0,
      variantShards: variant.variantShards,
    },
  );
  const base = pickShardCount(
    planGroups(plans.find((each) => each.name === name)!.plan, ENGINES).filter(
      (group) => !isDirected(group),
    ),
  );
  assert.ok(
    base.count < variant.count,
    `the base ${base.count}, with the variant ${variant.count}`,
  );
  t.diagnostic(`${name}: ${variant.count}, the undirected base alone ${base.count}`);
  // One changed pack: the sweep is the whole directed load, and it isn't catalog-scale. Its
  // count rides on the catalog too, since the sweep runs every composition on the pack (one
  // shard to the 14th registration, two from Flux, the 15th), so it is held to the formula's
  // bounds and printed, not written down.
  const packName = 'the PR set with one changed non-default pack';
  const packPick = pickFor(packName);
  assert.equal(packPick.catalogScale, false);
  const pack = shape(packPick);
  assert.deepEqual(
    { ...pack, count: undefined },
    {
      count: undefined,
      directedShards: pack.sweepShards,
      sweepShards: pack.sweepShards,
      variantShards: 0,
    },
  );
  assert.ok(
    pack.sweepShards >= 1 && pack.sweepShards <= CATALOG_SCALE_SHARDS,
    `${pack.sweepShards}`,
  );
  t.diagnostic(`${packName}: the sweep alone ${pack.sweepShards} shard(s)`);
});

test('a cell group too heavy for one worker is split, by cell or by test, and its parts run each of its tests once', () => {
  const durations = { group: 5 };
  const viewports = ['1440x900', '1024x768', '390x844'];
  const cells = Array.from({ length: 6 }, (_, at) => `composition:x c${at} / tuple`);
  // Six cells of three 120 s tests, then a tier sentinel's like: nine 100 s tests, too heavy for one part.
  const sentinel = 'composition:fallback complete / fixture/dark';
  const rows = ['default', 'reduced-motion', 'forced-colors'];
  const tests = [
    ...cells.flatMap((cell) =>
      viewports.map((viewport) => testKey(cell, viewport, 'default', 'chromium')),
    ),
    ...viewports.flatMap((viewport) =>
      rows.map((row) => testKey(sentinel, viewport, row, 'chromium')),
    ),
  ];
  const costs = tests.map((key) => (key.includes(sentinel) ? 100 : 120));
  const heavy: ShardGroup = {
    project: 'chromium heavy',
    file: CELL_SPEC,
    tests,
    costs,
    weight: costs.reduce((sum, cost) => sum + cost, 5),
  };
  const light = synthetic(1, 190)[0]!;
  const split = splitGroups([heavy, light], GROUP_BUDGET, durations);
  // The light group is as it was; the heavy one is parts, each within one worker's share.
  assert.deepEqual(split.at(-1), light);
  const parts = split.slice(0, -1);
  assert.ok(parts.length > 3, `${parts.length} parts`);
  parts.forEach((part, at) => {
    assert.equal(groupKey(part), `chromium heavy ${CELL_SPEC} #${at + 1}`);
    assert.ok(part.weight <= GROUP_BUDGET, `${part.weight}s`);
  });
  assert.deepEqual(
    parts.flatMap((part) => part.tests),
    tests,
  );
  // A cell that fits stays in one part; the sentinel, which doesn't, spans parts.
  const partOf = (cell: string) =>
    new Set(parts.filter((part) => part.tests.some((key) => key.includes(cell))).map(groupKey));
  for (const cell of cells) assert.equal(partOf(cell).size, 1, cell);
  assert.ok(partOf(sentinel).size > 1);
  // Every count still partitions the tests, and each shard's grep takes its parts' tests alone.
  const { count, shards } = pickShardCount([heavy, light], durations);
  assert.ok(count > 1);
  assert.deepEqual(
    shards.flatMap((shard) => shard.groups.flatMap((group) => group.tests)).sort(),
    [...tests].sort(),
  );
  for (const shard of shards) {
    const mine = shardTests(shard).get('chromium heavy') ?? [];
    const grep = projectGrep('abc', mine);
    for (const key of tests) {
      const [cell, viewport, row] = JSON.parse(key) as string[];
      const title = `${cell} ${viewport} ${row} @server-abc ${testTag(cell!, viewport!, row!)}`;
      assert.equal(grep.test(title), mine.includes(key), `${key} on shard ${shard.index}`);
    }
    assert.equal(grep.test(`perf @server-abc ${PERF_TAG}`), true, 'its perf tests still run');
    const [cell, viewport, row] = JSON.parse(tests[0]!) as string[];
    assert.equal(
      grep.test(`x @server-abd ${testTag(cell!, viewport!, row!)}`),
      false,
      'another server',
    );
  }
  // A test that alone breaks the ceiling can't be split, and neither can a harness or perf group.
  const lone: ShardGroup = {
    ...heavy,
    tests: [testKey('composition:x huge / tuple', '1440x900', 'default', 'chromium')],
    costs: [900],
    weight: 905,
  };
  assert.throws(
    () => splitGroups([lone], GROUP_BUDGET, durations),
    /The test composition:x huge \/ tuple at 1440x900, default alone takes about 905s on chromium heavy, over the 775s/,
  );
  assert.throws(
    () => splitGroups([{ ...synthetic(1, 900)[0]!, file: PERF_SPEC }], GROUP_BUDGET, durations),
    /only a cell group splits/,
  );
});

test('a group split N ways goes on N shards, each part on its own, and the planner picks N', () => {
  const durations = { group: 5 };
  // Five one-test cells, 385, 385, 385, 385, and 110 s: three parts, 775, 775, and 115 s.
  const cells = [385, 385, 385, 385, 110].map((cost, at) => ({
    key: testKey(`composition:x c${at} / tuple`, '1440x900', 'default', 'chromium'),
    cost,
  }));
  const heavy: ShardGroup = {
    project: 'chromium heavy',
    file: CELL_SPEC,
    tests: cells.map((each) => each.key),
    costs: cells.map((each) => each.cost),
    weight: cells.reduce((sum, each) => sum + each.cost, 5),
  };
  // Two whole groups beside it. Heaviest first onto the lightest shard, the
  // 115 s part would land beside a 775 s part of its own file, and the two
  // would run one after another, past the ceiling.
  const others = [
    { ...synthetic(1, 720)[0]!, project: 'chromium a' },
    { ...synthetic(1, 570)[0]!, project: 'chromium b' },
  ];
  const parts = splitGroups([heavy], GROUP_BUDGET, durations);
  assert.deepEqual(
    parts.map((part) => part.weight),
    [775, 775, 115],
  );
  const { count, shards } = pickShardCount([heavy, ...others], durations);
  assert.equal(count, parts.length);
  for (const shard of shards) {
    const own = shard.groups.filter((group) => group.project === 'chromium heavy');
    assert.ok(own.length <= 1, `shard ${shard.index} holds ${own.length} parts of one file`);
    assert.ok(shardEstimate(shard) <= SHARD_CEILING, `shard ${shard.index}`);
  }
  // Every test still runs once.
  assert.deepEqual(
    shards.flatMap((shard) => shard.groups.flatMap((group) => group.tests)).sort(),
    [...heavy.tests].sort(),
  );
  // With more parts than shards, two share one, and they're still weighed one after another.
  const two = assignShards(parts, 2);
  const shared = two.find((shard) => shard.groups.length > 1)!;
  assert.equal(shardWall(shared.groups), shared.weight);
});

test("a split group's parts on one shard run on one worker, one after another, so they weigh together", () => {
  const durations = { group: 5 };
  // Two 570 s cells on one project: too heavy for a part together, so a part each.
  const tests = ['a', 'b'].map((cell) =>
    testKey(`composition:x ${cell} / tuple`, '1440x900', 'default', 'chromium'),
  );
  const twin: ShardGroup = {
    project: 'chromium twin',
    file: CELL_SPEC,
    tests,
    costs: [570, 570],
    weight: 1145,
  };
  const parts = splitGroups([twin], GROUP_BUDGET, durations);
  assert.deepEqual(
    parts.map((part) => part.weight),
    [575, 575],
  );
  // On one shard they're one file in one project, which runs on one worker: 1,150 s, not 575 s.
  assert.equal(shardWall(parts), 1150);
  assert.ok(SHARD_FIXED + shardWall(parts) > SHARD_CEILING);
  const { count, slowest } = pickShardCount([twin], durations);
  assert.equal(count, 2, `count ${count} at ${slowest}s`);
  // Different files and projects still share a shard's workers.
  assert.equal(
    shardWall([...synthetic(1, 100), { ...synthetic(1, 100)[0]!, file: PERF_SPEC }]),
    100,
  );
  // And the planner assumes as many workers as the config runs.
  assert.match(
    readFileSync(new URL('./playwright.config.ts', import.meta.url), 'utf8'),
    /\n {2}workers: SHARD_WORKERS,\n/,
  );
  assert.equal(SHARD_WORKERS, 2);
});

/**
 * quality-pr's shards in CI run 51455130454 that had ended when it was read, of the 153 its plan had:
 * each job's wall time, and its cell tests as the plan dealt them, with the seconds each took. It ran
 * every variant and every typography, so its first shards are pack sweeps. Shard 4 held eight sweep
 * tests of one variant, and the job limit cancelled it in the last, so its wall time is a lower bound.
 */
interface RecordedTest {
  readonly project: string;
  readonly target: string;
  readonly state: Plan['tests'][number]['cell']['state'];
  readonly viewport: string;
  readonly row: string;
  readonly sweep?: true;
  readonly skip?: true;
  readonly seconds?: number | null;
}
interface RecordedShard {
  readonly jobSeconds: number;
  readonly cancelled?: true;
  readonly tests: readonly RecordedTest[];
}
const RECORDED = JSON.parse(
  readFileSync(new URL('./fixtures/shard-run-51455130454.json', import.meta.url), 'utf8'),
) as { readonly run: number; readonly of: number; readonly shards: Record<string, RecordedShard> };

/** How far the planner's estimates of a recorded run's shards may be from their jobs' wall times, at the median. */
const RECORDED_MARGIN = 0.15;
/** How much slower than the median a runner may be: the slowest of the recorded run's was about 1.4 times. */
const SLOW_RUNNER = 1.5;
/** quality-pr's timeout-minutes, in seconds. */
const JOB_LIMIT = 60 * (CI.jobs['quality-pr'] as { 'timeout-minutes': number })['timeout-minutes'];

/** The planner's estimate of a recorded shard: what it ran, weighed as planGroups() weighs it, on its workers. */
function recordedEstimate(shard: RecordedShard, durations: ShardDurations): number {
  const weights = new Map<string, number>();
  for (const test of shard.tests) {
    const weight = testWeight(
      {
        ...(test.skip ? { skip: 'recorded as skipped' } : {}),
        engineSkips: {},
        conditions: !test.sweep,
        cell: {
          kind: 'composition',
          target: test.target,
          state: test.state,
          tuple: { ...PLATFORM_DEFAULTS, variant: test.target, typography: 'a-changed-pack' },
          ...(test.sweep ? { sweep: true as const } : {}),
        },
        viewport: { id: test.viewport },
        row: { id: test.row },
      },
      ENGINES[0]!,
      durations,
    );
    weights.set(test.project, (weights.get(test.project) ?? durations.group) + weight);
  }
  const groups = [...weights].map(([project, weight]) => ({
    project,
    file: CELL_SPEC,
    tests: [],
    weight,
  }));
  return shardEstimate({ groups });
}

test("the planner's estimates of a recorded CI run's shards are within 15% of how long their jobs took at the median, and none ran past its estimate on a slow runner", () => {
  const durations = loadDurations();
  const ratios = Object.entries(RECORDED.shards)
    .map(([name, shard]) => ({
      name,
      jobSeconds: shard.jobSeconds,
      estimate: recordedEstimate(shard, durations),
    }))
    .map((each) => ({ ...each, ratio: each.jobSeconds / each.estimate }))
    .sort((a, b) => a.ratio - b.ratio);
  assert.equal(ratios.length, 23);
  const middle = ratios[Math.floor(ratios.length / 2)]!;
  assert.ok(
    Math.abs(middle.ratio - 1) <= RECORDED_MARGIN,
    `the median shard, ${middle.name}: planned about ${Math.round(middle.estimate)}s, the job took ${middle.jobSeconds}s`,
  );
  for (const { name, jobSeconds, estimate, ratio } of ratios) {
    assert.ok(
      ratio <= SLOW_RUNNER,
      `shard ${name}: planned about ${Math.round(estimate)}s, the job took ${jobSeconds}s`,
    );
  }
});

test("a PR that changes every typography has every shard end within quality-pr's timeout on a slow runner, whatever a variant's sweep takes, an unmeasured variant's included", () => {
  // What each variant's sweep test took in the recorded run, on the mean.
  const seconds = new Map<string, number[]>();
  for (const shard of Object.values(RECORDED.shards)) {
    for (const test of shard.tests) {
      if (!test.sweep || typeof test.seconds !== 'number') continue;
      seconds.set(test.target, [...(seconds.get(test.target) ?? []), test.seconds]);
    }
  }
  const took = new Map(
    [...seconds].map(([id, all]) => [id, all.reduce((sum, each) => sum + each, 0) / all.length]),
  );
  const slowest = Math.max(...took.values());
  // Every variant this checkout has, and one more that nobody has timed.
  const checkout = withTierPacks(checkoutMeta());
  const known = checkout.VARIANTS.find(({ manifest }) => manifest.id === 'obsidian-atelier')!;
  const unit = registrations.units.find(({ id }) => id === 'obsidian-atelier')!;
  const id = 'an-unmeasured-composition';
  const plan = planCells({
    meta: {
      ...checkout,
      VARIANTS: [
        ...checkout.VARIANTS,
        { ...known, manifest: { ...known.manifest, id, name: 'Unmeasured' } },
      ],
    },
    registrations: { ...registrations, units: [...registrations.units, { ...unit, id }] },
    mode: 'pr',
    changes: checkout
      .PACKS!.filter((pack) => pack.kind === 'typography' && !pack.fixture)
      .map((pack) => ({ axis: 'typography' as const, id: pack.manifest.id, paths: [] })),
  });
  const durations = loadDurations();
  const swept = new Map(
    plan.tests
      .filter((each) => each.cell.sweep)
      .map((each) => [
        testKey(each.cell.id, each.viewport.id, each.row.id, ENGINES[0]!),
        each.cell.target,
      ]),
  );
  assert.ok([...swept.values()].includes(id), 'the unmeasured composition is swept');
  assert.ok(took.size >= 17, `${took.size} variants timed`);
  const { shards } = pickShardCount(planGroups(plan, ENGINES, durations), durations);
  for (const shard of shards) {
    // The shard with each sweep test at the time it takes, one nobody has timed at the slowest.
    const real = shard.groups.map((group) =>
      group.sweep
        ? {
            ...group,
            weight: group.tests.reduce(
              (sum, key) => sum + (took.get(swept.get(key)!) ?? slowest),
              durations.group,
            ),
          }
        : group,
    );
    const slow = SLOW_RUNNER * shardEstimate({ groups: real });
    assert.ok(
      slow <= JOB_LIMIT,
      `shard ${shard.index} takes about ${Math.round(slow)}s of ${JOB_LIMIT}s on a slow runner: ${shard.groups.map(groupKey).join(', ')}`,
    );
  }
});

test("CI's PR set, split and sharded at the count the planner picks, holds the ceiling, where Playwright's split doesn't", () => {
  for (const { name, plan } of plans) {
    const groups = planGroups(plan, ENGINES);
    const { count, slowest, shards } = pickShardCount(groups);
    assert.ok(count >= 1 && count <= CATALOG_MAX_SHARDS, `${name}: ${count}`);
    assert.ok(slowest <= SHARD_CEILING, `${name}: the slowest shard takes about ${slowest}s`);
    for (const shard of shards) assert.ok(shardEstimate(shard) <= SHARD_CEILING, name);
    if (count > 1) {
      const fewer = Math.max(...assignShards(splitGroups(groups), count - 1).map(shardEstimate));
      assert.ok(fewer > SHARD_CEILING, `${name}: ${count - 1} shards would do, at ${fewer}s`);
      const theirs = Math.max(...byCount(groups, count).map((part) => shardWall(part)));
      assert.ok(
        slowest - SHARD_FIXED < theirs,
        `${name}: by duration ${slowest}s, by test count ${theirs}s`,
      );
    }
  }
});

test('quality-pr-plan emits the count, and the matrix, the verdict, gate, and selected all read it', () => {
  const jobs = CI.jobs;
  const plan = jobs['quality-pr-plan'];
  assert.ok(plan, 'ci.yml has quality-pr-plan');
  // Selected by name, as every check job is; select-jobs.test.mjs holds every rule to select it with quality-pr.
  assert.equal(plan.if, "${{ contains(fromJSON(needs.changes.outputs.jobs), 'quality-pr-plan') }}");
  assert.deepEqual(plan.needs, ['changes']);
  const step = plan.steps?.find((each) => each.id === 'count');
  assert.match(step?.run ?? '', /tsx tests\/quality\/pr-count\.ts$/);
  // The base the plan diffs against is the base step's (ci/quality-base.mjs), chosen before it.
  const base = plan.steps?.find((each) => each.id === 'base');
  assert.ok(base && plan.steps!.indexOf(base) < plan.steps!.indexOf(step!), 'the base step, first');
  assert.equal(step?.env?.QUALITY_CHANGED_BASE, '${{ steps.base.outputs.base }}');
  assert.equal(step?.env?.QUALITY_CHANGED_DIFF, '${{ steps.base.outputs.diff }}');
  assert.deepEqual(plan.outputs, {
    count: '${{ steps.count.outputs.count }}',
    shards: '${{ steps.count.outputs.shards }}',
    parallel: '${{ steps.count.outputs.parallel }}',
    base: '${{ steps.base.outputs.base }}',
    diff: '${{ steps.base.outputs.diff }}',
  });
  const count = '${{ needs.quality-pr-plan.outputs.count }}';
  const pr = jobs['quality-pr']!;
  assert.deepEqual(pr.needs, ['changes', 'quality-pr-plan']);
  assert.equal(pr.strategy?.matrix?.shard, '${{ fromJSON(needs.quality-pr-plan.outputs.shards) }}');
  // How many run at once is the plan's: the count, up to 10.
  assert.equal(PR_QUALITY_PARALLEL, 10);
  assert.equal(
    pr.strategy?.['max-parallel'],
    '${{ fromJSON(needs.quality-pr-plan.outputs.parallel) }}',
  );
  assert.equal(pr.name, `quality-pr (\${{ matrix.shard }}/${count})`);
  const run = pr.steps?.find((each) => /pnpm ci:quality-pr /.test(each.run ?? ''));
  assert.equal(run?.env?.SHARD, `\${{ matrix.shard }}/${count}`);
  assert.equal(
    run?.env?.CI_REPRO_COMMAND,
    `pnpm ci:quality-pr --shard=\${{ matrix.shard }}/${count}`,
  );
  // No count is written down anywhere in the two jobs: it's the planner's alone.
  const block = RAW_CI.slice(
    RAW_CI.indexOf('\n  quality-pr-plan:\n'),
    RAW_CI.indexOf('\n  quality-meta:\n'),
  );
  assert.doesNotMatch(block, /matrix\.shard \}\}\/\d|--shards \d|shard: \[/);
  const verdict = jobs['quality-pr-verdict']!;
  assert.deepEqual(verdict.needs, ['changes', 'quality-pr-plan', 'quality-pr']);
  const merge = verdict.steps?.find((each) => /pnpm ci:quality-pr-verdict/.test(each.run ?? ''));
  assert.equal(merge?.env?.SHARD_COUNT, count);
  assert.match(merge?.run ?? '', /--shards "\$SHARD_COUNT"/);
  // gate and selected need the planner, the matrix job by its id, whose result
  // fails when any shard fails, is cancelled, or never ran, and the verdict.
  for (const name of ['gate', 'selected']) {
    for (const job of ['quality-pr-plan', 'quality-pr', 'quality-pr-verdict']) {
      assert.ok(jobs[name]?.needs?.includes(job), `${name} needs ${job}`);
    }
  }
  assert.doesNotMatch(RAW_CI, /quality-pr \(\d/);
  // The planner plans what the shards run: its registry takes exactly the
  // flags the quality host builds with, and neither quality-pr nor its run
  // step sets one of its own.
  const build = plan.steps?.find((each) => /build:registry --modules-only$/.test(each.run ?? ''));
  assert.deepEqual(build?.env, { ...QUALITY_BUILD_ENV });
  const flag = /^[A-Z_]+_FIXTURES$/;
  for (const env of [pr.env, ...(pr.steps ?? []).map((each) => each.env)]) {
    assert.deepEqual(
      Object.keys(env ?? {}).filter((key) => flag.test(key)),
      [],
    );
  }
  // What the planner writes is what the matrix and the verdict read.
  // A plan of up to 10 runs every shard at once, in one wave, and a larger one in waves of 10.
  assert.deepEqual(shardOutputs(3), { count: '3', shards: '[1,2,3]', parallel: '3' });
  assert.equal(shardOutputs(10).parallel, '10');
  assert.deepEqual(shardOutputs(14), {
    count: '14',
    shards: JSON.stringify(Array.from({ length: 14 }, (_, at) => at + 1)),
    parallel: '10',
  });
  for (let count = 1; count <= CATALOG_MAX_SHARDS; count += 1) {
    const outputs = shardOutputs(count);
    assert.deepEqual(
      JSON.parse(outputs.shards),
      Array.from({ length: count }, (_, at) => at + 1),
    );
    assert.equal(outputs.parallel, String(Math.min(count, PR_QUALITY_PARALLEL)), `${count}`);
  }
  assert.deepEqual(JSON.parse(shardOutputs(picked()).shards).length, picked());
  assert.equal(shardOutputs(picked()).parallel, String(Math.min(picked(), 10)));
});

test("the shards' groups and cell tests union exactly to the unsharded plan's, for any count", () => {
  for (const { name, plan } of plans) {
    const groups = splitGroups(planGroups(plan, ENGINES));
    const all = groups.map(groupKey).sort();
    // Past every count CI's PR sets pick.
    for (let count = 1; count <= 16; count += 1) {
      const shards = assignShards(groups, count);
      assert.equal(shards.length, count);
      const keys = shards.flatMap((shard) => shard.groups.map(groupKey));
      assert.deepEqual([...keys].sort(), all, `${name}, ${count} shards: each group once`);
      const tests = shards.flatMap((shard) => shard.groups.flatMap((group) => group.tests));
      assert.deepEqual(
        [...tests].sort(),
        unsharded(plan).sort(),
        `${name}, ${count} shards: each planned test once`,
      );
    }
  }
});

test('every project the config makes, and every spec it runs there, is one group', () => {
  for (const { name, plan } of plans) {
    const groups = planGroups(plan, ENGINES);
    const expected: string[] = [];
    for (const engine of ENGINES) {
      for (const file of HARNESS_SPECS) expected.push(`${harnessProject(engine)} ${file}`);
      const perf = new Set(perfCells(plan).map((cell) => serverId(cellServer(cell))));
      for (const { id } of planServers(plan)) {
        expected.push(`${serverProject(engine, id)} ${CELL_SPEC}`);
        if (perf.has(id)) expected.push(`${serverProject(engine, id)} ${PERF_SPEC}`);
      }
    }
    assert.deepEqual(groups.map(groupKey).sort(), expected.sort(), name);
    // Every perf cell's test is in a group, and only there: one per target on its server.
    assert.equal(
      groups.filter((group) => group.file === PERF_SPEC).length,
      new Set(perfCells(plan).map((cell) => serverId(cellServer(cell)))).size * ENGINES.length,
    );
  }
});

test('the assignment is the same on every runner, whatever order the groups come in', () => {
  const { plan } = plans[0]!;
  const count = picked();
  const groups = splitGroups(planGroups(plan, ENGINES));
  const names = (shards: ReturnType<typeof assignShards>) =>
    shards.map((shard) => shard.groups.map(groupKey));
  assert.deepEqual(
    names(assignShards([...groups].reverse(), count)),
    names(assignShards(groups, count)),
  );
  for (let index = 1; index <= count; index += 1) {
    assert.deepEqual(
      prShard(plan, ENGINES, `${index}/${count}`).groups.map(groupKey),
      names(assignShards(groups, count))[index - 1],
    );
  }
  assert.throws(() => assignShards([...groups, groups[0]!], count), /share a project and file/);
});

test("shardFiles gives each project its own spec files, and none of another shard's", () => {
  const { plan } = plans[0]!;
  const count = picked();
  const shards = Array.from({ length: count }, (_, at) =>
    prShard(plan, ENGINES, `${at + 1}/${count}`),
  );
  const owners = new Map<string, number>();
  shards.forEach((shard, at) => {
    const tests = shardTests(shard);
    for (const [project, files] of shardFiles(shard)) {
      for (const file of files) {
        // A split cell group's parts may share a file across shards, each with its own tests.
        const key = `${project} ${file}${file === CELL_SPEC && tests.has(project) ? ` ${tests.get(project)!.join(',')}` : ''}`;
        assert.equal(owners.get(key), undefined, `${key} is in two shards`);
        owners.set(key, at);
      }
    }
  });
  assert.equal(owners.size, splitGroups(planGroups(plan, ENGINES)).length);
});

/** Playwright's own --shard on the same groups: equal test counts, groups in order. */
function byCount(groups: readonly ShardGroup[], count: number): ShardGroup[][] {
  const size = (group: ShardGroup) => Math.max(1, group.tests.length);
  const total = groups.reduce((sum, group) => sum + size(group), 0);
  const sizes = Array.from(
    { length: count },
    (_, at) => Math.floor(total / count) + (at < total % count ? 1 : 0),
  );
  const out: ShardGroup[][] = sizes.map(() => []);
  let seen = 0;
  for (const group of groups) {
    let at = 0;
    for (let from = 0; at < count - 1 && seen >= from + sizes[at]!; at += 1) from += sizes[at]!;
    out[at]!.push(group);
    seen += size(group);
  }
  return out;
}

test('the weights file has every row a conditions test can plan, and a perf, harness, and group weight', () => {
  const durations = loadDurations();
  for (const spec of HARNESS_SPECS) {
    assert.ok(durations.harness[`tests/quality/${spec}`]! > 0, spec);
  }
  assert.ok(durations.perf > 0 && durations.group >= 0 && durations.plain > 0);
  for (const { plan } of plans) {
    for (const each of plan.tests) {
      if (!each.conditions || each.skip !== undefined) continue;
      if (Object.values(each.engineSkips).length > 0) continue;
      const key = `${each.viewport.id} ${each.row.id}`;
      assert.ok(durations.conditions[key]! > 0, `${key} has a measured weight`);
      if (onPack(each.cell.tuple)) {
        assert.ok(durations.pack[key]! > 0, `${key} has a measured weight on a pack cell`);
      }
    }
    for (const each of plan.tests.filter((test) => test.cell.sweep)) {
      const key = `${each.viewport.id} ${each.row.id}`;
      assert.ok(
        testWeight(each, ENGINES[0]!, durations) > 0,
        `${key} has a weight on a swept cell`,
      );
      assert.ok(durations.sweep[`fallback ${key}`]! > 0, `${key} is timed on a swept cell`);
    }
  }
});

/** The compositions that joined after CI last timed the sweep, by id: take one off once shard-durations.json has its time. */
const UNTIMED = ['lens'];

test("a changed pack's cells run in each variant's sweep group, at the sweep's row weights, so a PR that changes a pack is sized by them (#20)", () => {
  const durations = loadDurations();
  const meta = withTierPacks(checkoutMeta());
  const scheme = meta.PACKS!.find((pack) => pack.kind === 'color-scheme' && !pack.fixture)!;
  const wider = {
    ...meta,
    PACKS: [
      ...meta.PACKS!,
      clone(scheme, 'second-scheme', 'stable', false),
      clone(scheme, 'third-scheme', 'stable', false),
    ],
  };
  const plan = planCells({
    meta: wider,
    registrations,
    mode: 'pr',
    changes: [
      { axis: 'colorScheme', id: 'second-scheme', paths: [] },
      { axis: 'colorScheme', id: 'third-scheme', paths: [] },
    ],
  });
  const swept = plan.cells.filter((cell) => cell.sweep);
  const variants = plan.targets.filter((target) => target.kind === 'composition');
  // Two packs against every variant, and one sweep server a variant.
  assert.equal(swept.length, 2 * variants.length);
  const servers = new Set(swept.map((cell) => serverId(cellServer(cell))));
  assert.equal(servers.size, variants.length);
  const groups = planGroups(plan, ENGINES, durations);
  // A composition's own measured weight, or for one no CI run has timed yet the heaviest any has.
  const sweepWeight = (target: string, rest: string): number =>
    durations.sweep[`${target} ${rest}`] ??
    Math.max(
      ...Object.entries(durations.sweep)
        .filter(([key]) => key.endsWith(` ${rest}`))
        .map(([, weight]) => weight),
    );
  for (const id of servers) {
    const group = groups.find(
      (each) => each.project === serverProject(ENGINES[0]!, id) && each.file === CELL_SPEC,
    )!;
    const tests = plan.tests.filter((each) => serverId(cellServer(each.cell)) === id);
    // Both packs, one test each, at the sweep's weight.
    assert.equal(tests.length, 2);
    const expected = tests.reduce(
      (sum, each) =>
        sum +
        (each.skip !== undefined || each.engineSkips[ENGINES[0]!] !== undefined
          ? durations.skipped
          : sweepWeight(each.cell.target, `${each.viewport.id} ${each.row.id}`)),
      durations.group,
    );
    assert.ok(Math.abs(group.weight - expected) < 1e-6, `${id}: ${group.weight} vs ${expected}`);
  }
  for (const cell of swept) assert.ok(onPack(cell.tuple), cell.id);
  // A pair's one test costs under half of what its rows cost as a cell of its own, on every variant
  // but the ones no CI run has timed yet, which are exactly the ones UNTIMED names.
  const isTimed = ({ id }: { readonly id: string }) =>
    durations.sweep[`${id} ${SWEEP_VIEWPORT_ID} default`] !== undefined;
  const timed = variants.filter(isTimed);
  assert.deepEqual(
    variants.filter((variant) => !isTimed(variant)).map(({ id }) => id),
    UNTIMED,
    "a composition has no sweep time and isn't in UNTIMED, or has one and still is",
  );
  for (const { id } of timed) {
    const sweepPair = durations.sweep[`${id} ${SWEEP_VIEWPORT_ID} default`]!;
    const cellPair = Object.entries(durations.cells!)
      .filter(([key]) => key.startsWith(`${id} complete `))
      .reduce((sum, [, each]) => sum + each, 0);
    assert.ok(sweepPair < cellPair / 2, `${id}: ${sweepPair}s against ${cellPair}s`);
  }
  // The platform default's tuple is no pack cell.
  assert.ok(!onPack(plan.cells.find((cell) => !cell.pack && !cell.changed)!.tuple));
});

test("a cell test weighs what its own composition's took, one nobody has timed what the heaviest did, and the release plan reads neither", () => {
  const durations: ShardDurations = {
    ...loadDurations(),
    cells: {
      'light complete 1440x900 default': 60,
      'heavy complete 1440x900 default': 150,
      'light sparse 1440x900 default': 10,
    },
    sweep: { 'light 1440x900 default': 24, 'heavy 1440x900 default': 225 },
  };
  const weigh = (
    target: string,
    state: RecordedTest['state'],
    sweep: boolean,
    weights = durations,
  ) =>
    testWeight(
      {
        engineSkips: {},
        conditions: true,
        cell: {
          kind: 'composition',
          target,
          state,
          tuple: PLATFORM_DEFAULTS,
          ...(sweep ? { sweep: true as const } : {}),
        },
        viewport: { id: '1440x900' },
        row: { id: 'default' },
      },
      ENGINES[0]!,
      weights,
    );
  assert.deepEqual(
    ['light', 'heavy', 'untimed'].map((target) => weigh(target, 'complete', false)),
    [60, 150, 150],
  );
  assert.deepEqual(
    ['light', 'heavy', 'untimed'].map((target) => weigh(target, 'complete', true)),
    [24, 225, 225],
  );
  // A state is its own test: a sparse page takes a fraction of a complete one's time.
  assert.deepEqual([weigh('light', 'sparse', false), weigh('heavy', 'sparse', false)], [10, 10]);
  // The release plan's weights are its own, for a composition it never timed too.
  const release = releaseDurations(durations);
  assert.equal(release.cells, undefined);
  assert.equal(
    weigh('untimed', 'complete', false, release),
    durations.release!.conditions['1440x900 default'],
  );
});

test('a sweep group too heavy for one worker splits by pack, each pack whole in one part, and every pack runs once', () => {
  const meta = withTierPacks(checkoutMeta());
  const language = meta.PACKS!.find((pack) => pack.kind === 'design-language' && !pack.fixture)!;
  // Enough packs that one variant's sweep is more than a worker's share.
  const durations = loadDurations();
  const pair = Math.max(...Object.values(durations.sweep));
  const count = Math.ceil(GROUP_BUDGET / pair) + 1;
  const ids = Array.from({ length: count }, (_, at) => `swept-language-${at + 1}`);
  const plan = planCells({
    meta: {
      ...meta,
      PACKS: [...meta.PACKS!, ...ids.map((id) => clone(language, id, 'stable', false))],
    },
    registrations,
    mode: 'pr',
    changes: ids.map((id) => ({ axis: 'designLanguage' as const, id, paths: [] })),
  });
  const groups = planGroups(plan, ENGINES, durations);
  const swept = plan.cells.filter((cell) => cell.sweep);
  const sweepProjects = new Set(
    swept.map((cell) => serverProject(ENGINES[0]!, serverId(cellServer(cell)))),
  );
  const heavy = groups.filter(
    (group) => sweepProjects.has(group.project) && group.weight > GROUP_BUDGET,
  );
  assert.ok(heavy.length > 0, `${count} packs make a sweep group heavier than one worker has`);
  const split = splitGroups(groups, GROUP_BUDGET, durations);
  for (const group of heavy) {
    const parts = split.filter((part) => part.project === group.project && part.file === CELL_SPEC);
    assert.ok(parts.length > 1, group.project);
    for (const part of parts) assert.ok(part.weight <= GROUP_BUDGET, `${part.weight}s`);
    // Every test of the group in exactly one part, in order: each pack is one test, so it's whole.
    assert.deepEqual(
      parts.flatMap((part) => part.tests),
      group.tests,
    );
    const cellOf = (key: string) => (JSON.parse(key) as string[])[0]!;
    for (const cell of new Set(group.tests.map(cellOf))) {
      const holding = parts.filter((part) => part.tests.some((key) => cellOf(key) === cell));
      assert.equal(holding.length, 1, `${cell} spans ${holding.length} parts`);
    }
  }
  // The shards still run every planned test once, at the count the planner picks.
  const { shards } = pickShardCount(groups, durations);
  assert.deepEqual(
    shards.flatMap((shard) => shard.groups.flatMap((group) => group.tests)).sort(),
    unsharded(plan).sort(),
  );
});

test("quality:pr takes --shard as the runner's own, and hands it to Playwright's processes by QUALITY_SHARD", () => {
  assert.deepEqual(parseRunArgs(['pr', '--', '--shard=2/3', '--grep', 'login']), {
    mode: 'pr',
    shard: '2/3',
    night: null,
    externalVariant: false,
    playwright: ['--grep', 'login'],
  });
  assert.throws(() => parseRunArgs(['pr', '--shard=4/3']), /1 <= n <= m/);
  assert.throws(() => parseRunArgs(['pr', '--shard=1/3', '--shard=2/3']), /twice/);
  assert.equal(runShard({}), null);
  assert.equal(runShard({ QUALITY_SHARD: '' }), null);
  assert.equal(runShard({ QUALITY_SHARD: '3/3' }), '3/3');
  assert.throws(() => runShard({ QUALITY_SHARD: '0/3' }), /QUALITY_SHARD/);
});

test("a project's grep finds its tests whatever their titles hold, a newline included", () => {
  const key = testKey('composition:x a / tuple', '1440x900', 'default', 'chromium');
  const grep = projectGrep('abc', [key]);
  const tag = testTag('composition:x a / tuple', '1440x900', 'default');
  assert.equal(grep.test(`a title\nover two lines @server-abc ${tag}`), true);
  assert.equal(grep.test(`a title\nover two lines @server-abc ${PERF_TAG}`), true);
  assert.equal(grep.test(`a title\nover two lines @server-abd ${tag}`), false);
});
