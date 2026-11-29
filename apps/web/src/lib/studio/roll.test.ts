import test from 'node:test';
import assert from 'node:assert/strict';
import { modeFits } from '~/lib/demo/url-state';
import { AXES, type AppearanceCatalog, type CatalogAxis } from './appearance';
import { rollable, rollableOptions, rollLook, rolledLine, schemeModesOf, ROLL_TRIES } from './roll';
import type { Selection } from './recipes';

// Roll (Studio v1.1, §5.3.3): a new whole look in one press, drawn from what this build can show,
// keeping every locked setting, never the current look, and never a mode its scheme lacks.

const option = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  description: `About ${name}.`,
  tier: 'stable',
  provenance: ['First party'],
  performance: '2 KB of CSS',
  access: null,
  status: 'ready' as const,
  statusLabel: null,
  ...extra,
});

const scheme = (id: string, name: string, modes: readonly string[], family = 'earthy') =>
  option(id, name, {
    family,
    specimen: {
      kind: 'scheme',
      light: { canvas: '#fff', text: '#000', accent: '#00f', secondary: '#0f0' },
      dark: { canvas: '#000', text: '#fff', accent: '#0ff', secondary: '#f0f' },
      swatches: [],
      modes,
    },
  });

const catalogWith = (schemes: ReturnType<typeof scheme>[]): AppearanceCatalog => ({
  axes: [
    {
      axis: 'variant',
      label: 'Composition',
      fallback: 'fallback',
      options: [
        option('x', 'Ex Layout'),
        option('y', 'Why Layout'),
        option('p', 'Pending Layout', { status: 'pending', statusLabel: 'In progress' }),
      ],
    },
    { axis: 'colorScheme', label: 'Color scheme', fallback: 'a', options: schemes },
    {
      axis: 'typography',
      label: 'Typography',
      fallback: 't1',
      options: [option('t1', 'Tee One'), option('t2', 'Tee Two')],
    },
    {
      axis: 'designLanguage',
      label: 'Design language',
      fallback: 'd1',
      options: [option('d1', 'Dee One'), option('d2', 'Dee Two')],
    },
    {
      axis: 'displayMode',
      label: 'Display mode',
      fallback: 'system',
      options: [
        option('system', 'System'),
        option('light', 'Light'),
        option('dark', 'Dark'),
        option('high-contrast', 'Contrast'),
      ],
    },
  ],
});

const catalog = catalogWith([
  scheme('a', 'Ay Scheme', ['light', 'dark']),
  scheme('b', 'Bee Scheme', ['dark'], 'vivid'),
  scheme('gen', 'Generated Scheme', ['light', 'dark'], 'generated'),
]);
const onlyDarkSchemes = catalogWith([
  scheme('b', 'Bee Scheme', ['dark'], 'vivid'),
  scheme('c', 'Sea Scheme', ['dark'], 'neutral'),
]);

const current: Selection = {
  variant: 'x',
  colorScheme: 'a',
  typography: 't1',
  designLanguage: 'd1',
  displayMode: 'system',
};

/** A seeded random source, so every draw is the same on every run. */
function seeded(seed: number): () => number {
  let state = (seed * 2654435761 + 1) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

test('the rollable options are the ready ones, and a colour scheme that a generator makes is never one', () => {
  assert.deepEqual(rollableOptions(catalog, 'variant'), ['x', 'y']);
  assert.deepEqual(rollableOptions(catalog, 'colorScheme'), ['a', 'b']);
  assert.deepEqual(schemeModesOf(catalog), {
    a: ['light', 'dark'],
    b: ['dark'],
    gen: ['light', 'dark'],
  });
  assert.equal(ROLL_TRIES, 64);
});

test('rollLook draws only ready, non-generated options, never the current look, and keeps locks', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const next = rollLook(catalog, current, new Set<CatalogAxis>(['typography']), seeded(i))!;
    assert.ok(next, `roll ${i}`);
    assert.notDeepEqual(next, current);
    assert.equal(next.typography, current.typography);
    assert.notEqual(next.variant, 'p');
    assert.notEqual(next.colorScheme, 'gen');
    assert.ok(modeFits(schemeModesOf(catalog), next.colorScheme, next.displayMode));
    assert.ok(rollable(catalog, next));
    seen.add(next.colorScheme);
  }
  assert.deepEqual([...seen].sort(), ['a', 'b']);
});

test('rollLook keeps a locked display mode and draws only schemes that fit it', () => {
  for (let i = 0; i < 100; i++) {
    const next = rollLook(
      catalog,
      { ...current, displayMode: 'light' },
      new Set<CatalogAxis>(['displayMode']),
      seeded(i),
    )!;
    assert.equal(next.displayMode, 'light');
    assert.equal(next.colorScheme, 'a', `roll ${i}`);
  }
});

test('rollLook returns null when every setting is locked, or when no unlocked draw can fit the locks', () => {
  assert.equal(rollLook(catalog, current, new Set(AXES)), null);
  assert.equal(
    rollLook(
      onlyDarkSchemes,
      { ...current, colorScheme: 'b', displayMode: 'light' },
      new Set<CatalogAxis>(['displayMode', 'variant', 'typography', 'designLanguage']),
      seeded(1),
    ),
    null,
  );
});

test("a locked value Roll can't draw, as a retired id, stays exactly as it is", () => {
  const held = { ...current, typography: 'retired-pack' };
  for (let i = 0; i < 20; i++) {
    const next = rollLook(catalog, held, new Set<CatalogAxis>(['typography']), seeded(i))!;
    assert.equal(next.typography, 'retired-pack');
  }
  // Unlocked, it's replaced by one Roll can draw.
  const next = rollLook(catalog, held, new Set<CatalogAxis>(), seeded(3))!;
  assert.ok(['t1', 't2'].includes(next.typography));
});

test("Roll's announcement names the new values in dock order, comma-separated", () => {
  assert.equal(
    rolledLine(catalog, { ...current, colorScheme: 'b', displayMode: 'dark' }),
    'Ex Layout, Bee Scheme, Tee One, Dee One, Dark',
  );
});

test("a one-mode scheme never rolls with System, which pins its mode, as the resolver's acceptance has it", () => {
  for (let i = 0; i < 200; i++) {
    const next = rollLook(catalog, current, new Set<CatalogAxis>(), seeded(i))!;
    if (next.colorScheme === 'b') assert.notEqual(next.displayMode, 'system', `roll ${i}`);
  }
  assert.equal(rollable(catalog, { ...current, colorScheme: 'b', displayMode: 'system' }), false);
  assert.equal(rollable(catalog, { ...current, colorScheme: 'b', displayMode: 'dark' }), true);
  assert.equal(
    rollable(catalog, { ...current, colorScheme: 'b', displayMode: 'high-contrast' }),
    true,
  );
  // Locked on System, Roll draws only the schemes System leaves free.
  for (let i = 0; i < 50; i++) {
    const next = rollLook(catalog, current, new Set<CatalogAxis>(['displayMode']), seeded(i))!;
    assert.equal(next.colorScheme, 'a', `roll ${i}`);
  }
});

test('rollLook draws only modes the given scheme modes allow', () => {
  // Demo's own modes, from its setup: Ay Scheme renders in light alone there, though its
  // specimen has dark too.
  const given = { a: ['light'], b: ['dark'] };
  const random = seeded(7);
  let ay = 0;
  for (let roll = 0; roll < 60; roll += 1) {
    const next = rollLook(catalog, current, new Set(['typography']), random, given);
    assert.ok(next);
    if (next.colorScheme === 'gen') continue;
    assert.ok(modeFits(given, next.colorScheme, next.displayMode), JSON.stringify(next));
    if (next.colorScheme === 'a') {
      ay += 1;
      assert.notEqual(next.displayMode, 'dark', 'never a mode the given modes lack');
    }
  }
  assert.ok(ay > 0, 'Ay Scheme was drawn');
});
