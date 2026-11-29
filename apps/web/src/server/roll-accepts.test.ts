import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAppearance } from '@portfolio/appearance';
import { APPEARANCE_REGISTRY } from '~/lib/appearance-registry';
import { AXES } from '~/lib/studio/appearance';
import type { Selection } from '~/lib/studio/recipes';
import { rollableOptions, rollLook } from '~/lib/studio/roll';
import { appearanceCatalog } from './studio-appearance';

// Roll draws in the browser, which has no registry, so it can't call the quality planner's
// accepts() (tests/quality/cells.ts). This proves the two agree over this build's catalog: every
// look Roll makes is one the resolver renders exactly as asked (spec §5.3.3, CONSTRAINTS §5).

const ALL_LOCKED = Object.fromEntries(AXES.map((axis) => [axis, 'locked'])) as Record<
  (typeof AXES)[number],
  'locked'
>;

function seeded(seed: number): () => number {
  let state = (seed * 2654435761 + 1) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

test("every Roll over this build's catalog is a tuple the resolver renders as asked (spec §5.3.3, CONSTRAINTS §5)", () => {
  const catalog = appearanceCatalog(APPEARANCE_REGISTRY);
  let current = Object.fromEntries(
    AXES.map((axis) => [
      axis,
      axis === 'displayMode' ? 'system' : rollableOptions(catalog, axis)[0]!,
    ]),
  ) as Selection;
  for (let i = 0; i < 300; i++) {
    const next = rollLook(catalog, current, new Set(), seeded(i))!;
    assert.ok(next, `roll ${i}`);
    const resolved = resolveAppearance({
      published: next as never,
      visitorControls: ALL_LOCKED,
      motionPolicy: 'respect-os',
      profile: 'owner',
      registry: APPEARANCE_REGISTRY,
    });
    for (const axis of AXES)
      assert.equal(
        resolved.selection[axis],
        next[axis],
        `roll ${i}, ${axis}: ${JSON.stringify(next)}`,
      );
    assert.equal(resolved.modeLocked, false, `roll ${i}: ${JSON.stringify(next)}`);
    assert.deepEqual(resolved.diagnostics, [], `roll ${i}: ${JSON.stringify(next)}`);
    current = next;
  }
});
