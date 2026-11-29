// Studio v1.1's three sections (§5.1): Look, Content and History, in one top bar. The task names
// from before still land (OWN-3): the placeholders on Content while they're pending, Appearance on
// Look, and Validation, which Publish and More › Checks now hold, on Look with Checks open.

export type StudioSection = 'look' | 'content' | 'history';

export const SECTIONS: readonly {
  readonly id: StudioSection;
  readonly label: 'Look' | 'Content' | 'History';
}[] = Object.freeze([
  { id: 'look', label: 'Look' },
  { id: 'content', label: 'Content' },
  { id: 'history', label: 'History' },
]);

/** Where this tab keeps the last section the owner opened. */
export const SECTION_KEY = 'studio.section';

const LEGACY: Readonly<Record<string, { section: StudioSection; open: 'checks' | null }>> = {
  appearance: { section: 'look', open: null },
  'case-studies': { section: 'content', open: null },
  media: { section: 'content', open: null },
  site: { section: 'content', open: null },
  validation: { section: 'look', open: 'checks' },
};

function landing(name: string | null): { section: StudioSection; open: 'checks' | null } | null {
  if (!name) return null;
  if (SECTIONS.some(({ id }) => id === name)) return { section: name as StudioSection, open: null };
  return LEGACY[name] ?? null;
}

/**
 * The section a tab opens on: the one the URL names (its hash, else `?task=`), else the one this
 * tab kept, else Look. A name it doesn't know falls through.
 */
export function sectionFor(
  named: string,
  kept: string | null,
): { section: StudioSection; open: 'checks' | null } {
  return landing(named) ?? landing(kept) ?? { section: 'look', open: null };
}
