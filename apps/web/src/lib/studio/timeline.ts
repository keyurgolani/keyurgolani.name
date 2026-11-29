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
