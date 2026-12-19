import type { DocumentName } from './documents';
import { HISTORY_LIMIT } from './history';

// One Undo across Look and Content (Studio v1.1, §5.4.3): the steps this tab made, in the order
// it made them. A Look step is one of the Look's own history entries, which its history steps
// back through; a text step is a document's text before and after a committed change: a field
// left, Edit as file left, or a list's add, remove or move. Undo walks back, Redo forward, and a
// new step drops what Redo held. Pure, so a test drives it.

export type Step =
  | { readonly kind: 'look' }
  | {
      readonly kind: 'text';
      readonly name: DocumentName;
      readonly before: string;
      readonly after: string;
    };

export interface Timeline {
  readonly past: readonly Step[];
  readonly future: readonly Step[];
}

export const EMPTY_TIMELINE: Timeline = Object.freeze({ past: [], future: [] });

/** Adds a step and clears what Redo held; keeps the newest HISTORY_LIMIT (history.ts's cap). */
export function record(timeline: Timeline, step: Step): Timeline {
  return { past: [...timeline.past, step].slice(-HISTORY_LIMIT), future: [] };
}

/** The newest step to undo, and the timeline once it's undone; null with none. */
export function stepBack(
  timeline: Timeline,
): { readonly timeline: Timeline; readonly step: Step } | null {
  const step = timeline.past.at(-1);
  if (!step) return null;
  return {
    step,
    timeline: { past: timeline.past.slice(0, -1), future: [step, ...timeline.future] },
  };
}

/** The next step to redo, and the timeline once it's redone; null with none. */
export function stepForward(
  timeline: Timeline,
): { readonly timeline: Timeline; readonly step: Step } | null {
  const [step, ...rest] = timeline.future;
  if (!step) return null;
  return { step, timeline: { past: [...timeline.past, step], future: rest } };
}

/** What the timeline reads of the Look's history: its entries, and how many it has made. */
export interface LookCount {
  readonly past: number;
  readonly future: number;
  readonly commits: number;
}

/**
 * What a change in the Look's history means for the timeline: a new pick (`step`), counted by
 * its commits so the history's cap never hides one (the Phase 2 review's M1); a history that
 * started over (`clear`); or nothing, as Undo and Redo moving through it.
 */
export function lookChange(before: LookCount, now: LookCount): 'step' | 'clear' | null {
  if (now.commits > before.commits) return 'step';
  if (now.commits < before.commits) return 'clear';
  if (now.past === 0 && now.future === 0 && (before.past > 0 || before.future > 0)) return 'clear';
  return null;
}

/**
 * Whether a change of the working draft's version clears the timeline: a version another tab
 * saved, and the draft going away (a discard, a publish), so Undo never writes an old text over
 * theirs or starts a new draft with it (the Phase 2 review's M2). This tab's own saves keep it.
 */
export function versionClears(last: string | null, now: string | null, own: boolean): boolean {
  if (last === now || last === null) return false;
  return now === null || !own;
}
