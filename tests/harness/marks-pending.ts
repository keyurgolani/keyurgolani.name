// The first-party compositions still being marked for Studio's click to edit (Studio v1.1,
// §5.4.2; the Phase 3 plan's Tasks 6 and 9-23). Each leaves as its task marks it, and Task 25
// removes the list. The mark sweep (apps/web/src/server/mark-sweep-run.test.tsx) counts a pending
// one's problems without failing, and the paint check (tests/e2e/studio-marks-paint.spec.ts)
// skips it.

/** The first-party compositions still being marked. Each leaves as its task marks it. */
export const MARKS_PENDING: ReadonlySet<string> = new Set([
  'aurora-glass',
  'chapters',
  'flux',
  'horizontal-cinema',
  'kinetic-cosmos',
  'mission-control',
  'obsidian-atelier',
  'pull-request',
  'raw-grid',
  'schematic',
  'shell',
  'singular',
  'spatial-bento',
  'swiss-signal',
  'terra-field',
]);
