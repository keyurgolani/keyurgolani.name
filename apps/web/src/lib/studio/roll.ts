// Roll (Studio v1.1, §5.3.3): a new whole look in one press. Each unlocked setting is drawn
// uniformly from what this build can show (ready, never a composition in progress, A2, and
// never a colour scheme a generator makes), the display mode from the modes the drawn scheme
// fits, and the result is redrawn until it fits and differs from the current look. Every look
// it makes is one the resolver renders as asked: server/roll-accepts.test.ts proves that over
// this build's catalog, since the browser has no registry to ask.
import { modeFits, type SchemeModes } from './scheme-modes';
import { AXES, canonicalSelection, type AppearanceCatalog, type CatalogAxis } from './appearance';
import { SETTING_LABEL, DOCK_ORDER } from './labels';
import { schemePlacement } from './picker-catalog';
import type { Selection } from './recipes';

/** How many draws Roll tries before it says no other look fits the locks. */
export const ROLL_TRIES = 64;

/** Each colour scheme's own modes, from its specimen, as modeFits() reads them. */
export function schemeModesOf(catalog: AppearanceCatalog): SchemeModes {
  const schemes = catalog.axes.find((entry) => entry.axis === 'colorScheme')?.options ?? [];
  return Object.fromEntries(
    schemes.flatMap((option) =>
      option.specimen?.kind === 'scheme' ? [[option.id, [...option.specimen.modes]]] : [],
    ),
  );
}

/**
 * Whether Roll may pair `mode` with `scheme`: the scheme has it (modeFits), and it isn't System
 * on a one-mode scheme, which pins the mode to the scheme's own (the resolver's `modeLocked`),
 * so the look wouldn't render as asked.
 */
export function rollModeFits(modes: SchemeModes, scheme: string, mode: string): boolean {
  return modeFits(modes, scheme, mode) && !(mode === 'system' && modes[scheme]?.length === 1);
}

/** The options Roll may draw on `axis`: ready ones, and no generated colour scheme. */
export function rollableOptions(catalog: AppearanceCatalog, axis: CatalogAxis): readonly string[] {
  const options = catalog.axes.find((entry) => entry.axis === axis)?.options ?? [];
  return options
    .filter((option) => option.status !== 'pending')
    .filter((option) => axis !== 'colorScheme' || !schemePlacement(option).generated)
    .map((option) => option.id);
}

/**
 * Whether `selection` is a look Roll could hand back: each value one Roll may draw on its axis,
 * or held by a lock (`locks`), and the display mode one Roll may pair with its scheme.
 */
export function rollable(
  catalog: AppearanceCatalog,
  selection: Selection,
  locks: ReadonlySet<CatalogAxis> = new Set(),
  modes: SchemeModes = schemeModesOf(catalog),
): boolean {
  return (
    AXES.every(
      (axis) => locks.has(axis) || rollableOptions(catalog, axis).includes(selection[axis]),
    ) &&
    rollModeFits(modes, canonicalSelection(catalog, selection).colorScheme, selection.displayMode)
  );
}

const pickFrom = (values: readonly string[], random: () => number): string | undefined =>
  values[Math.min(values.length - 1, Math.floor(random() * values.length))];

/**
 * A new whole look: every setting in `locks` kept exactly as it is, the rest drawn. Null when
 * every setting is locked, or when no draw in ROLL_TRIES fits the locks and differs from
 * `current`. `modes` is each scheme's modes, its specimens' unless given (Demo's own, §5.7).
 */
export function rollLook(
  catalog: AppearanceCatalog,
  current: Selection,
  locks: ReadonlySet<CatalogAxis>,
  random: () => number = Math.random,
  modes: SchemeModes = schemeModesOf(catalog),
): Selection | null {
  if (AXES.every((axis) => locks.has(axis))) return null;
  const now = canonicalSelection(catalog, current);
  for (let attempt = 0; attempt < ROLL_TRIES; attempt += 1) {
    const next: Record<CatalogAxis, string> = { ...current };
    for (const axis of AXES) {
      if (axis === 'displayMode' || locks.has(axis)) continue;
      const drawn = pickFrom(rollableOptions(catalog, axis), random);
      if (drawn === undefined) return null;
      next[axis] = drawn;
    }
    const scheme = canonicalSelection(catalog, next).colorScheme;
    if (!locks.has('displayMode')) {
      const fits = rollableOptions(catalog, 'displayMode').filter((mode) =>
        rollModeFits(modes, scheme, mode),
      );
      const drawn = pickFrom(fits, random);
      if (drawn === undefined) continue;
      next.displayMode = drawn;
    }
    if (!rollable(catalog, next, locks, modes)) continue;
    if (AXES.every((axis) => canonicalSelection(catalog, next)[axis] === now[axis])) continue;
    return next;
  }
  return null;
}

/** What Roll's announcement says after "Rolled: ": each setting's new value, in dock order. */
export function rolledLine(catalog: AppearanceCatalog, selection: Selection): string {
  const nameOf = (axis: CatalogAxis) => {
    const id = canonicalSelection(catalog, selection)[axis];
    return (
      catalog.axes.find((entry) => entry.axis === axis)?.options.find((each) => each.id === id)
        ?.name ?? id
    );
  };
  return DOCK_ORDER.map((axis) => nameOf(axis) || SETTING_LABEL[axis]).join(', ');
}
