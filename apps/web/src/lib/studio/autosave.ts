// Autosave (Studio v1.1, §5.4.4, the owner's decision of 2026-11-28): every committed change saves
// the draft, and there's no Save draft button. Writes are coalesced: a pick saves after a short
// pause, typed text after a longer one, each pause restarting with the next change, so typing
// never writes per keystroke and versions don't pile up. One write runs at a time; a change made
// during it queues exactly one more, which reads the newest state when it starts.

/** The pause after a pick, a Roll, a Look or a switch before the draft saves. */
export const PICK_PAUSE_MS = 400;
/** The pause after typed text before the draft saves; a field's blur saves at once (flush). */
export const TEXT_PAUSE_MS = 1500;

export type SaveState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'pending' }
  | { readonly kind: 'saving' }
  | { readonly kind: 'saved'; readonly version: number }
  /**
   * `code`, where the save says: the store's error code (`validation_failed`), `network` for one
   * that didn't reach it, `conflict` for another version saved first.
   */
  | { readonly kind: 'failed'; readonly reason: string; readonly code?: string };

export type SaveResult =
  { ok: true; version: number } | { ok: false; reason: string; code?: string };

export interface Autosave {
  /** A change was committed: save after its kind's pause, or with the next run. */
  schedule(kind: 'pick' | 'text'): void;
  /** Saves what's pending now, and resolves once that and any run in flight are done. */
  flush(): Promise<void>;
  /** Drops a pending save. A run in flight finishes. */
  cancel(): void;
  /** Runs again now, as after a failure. */
  retry(): void;
}

interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const SYSTEM_TIMERS: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const PAUSE = { pick: PICK_PAUSE_MS, text: TEXT_PAUSE_MS } as const;

export function createAutosave(options: {
  /** Writes the draft: what it saved as, why not, or null when there was nothing to write. */
  run: () => Promise<SaveResult | null>;
  onState: (state: SaveState) => void;
  timers?: Timers;
}): Autosave {
  const timers = options.timers ?? SYSTEM_TIMERS;
  /** The kinds of change waiting for a run, and the timer that starts it. */
  const waiting = new Set<'pick' | 'text'>();
  let timer: unknown = null;
  let running: Promise<void> | null = null;
  let again = false;
  /** The last run failed: what it tried to write is still unsaved, so a flush runs again. */
  let failedLast = false;

  const stopTimer = () => {
    if (timer !== null) timers.clear(timer);
    timer = null;
  };

  /** Starts a run now, or, with one in flight, queues one more after it. */
  const start = (): Promise<void> => {
    stopTimer();
    if (running) {
      again = true;
      return running;
    }
    waiting.clear();
    failedLast = false;
    options.onState({ kind: 'saving' });
    running = (async () => {
      let result: SaveResult | null;
      try {
        result = await options.run();
      } catch (error) {
        result = {
          ok: false,
          reason: error instanceof Error ? error.message : String(error),
          code: 'network',
        };
      }
      failedLast = result !== null && !result.ok;
      options.onState(
        result === null
          ? { kind: 'idle' }
          : result.ok
            ? { kind: 'saved', version: result.version }
            : {
                kind: 'failed',
                reason: result.reason,
                ...(result.code === undefined ? {} : { code: result.code }),
              },
      );
      running = null;
      if (again) {
        // A change made while it ran: one more run, after a pause, so the page has taken in what
        // this one saved before the next reads it.
        again = false;
        arm();
      }
    })();
    return running;
  };

  /** Starts the pause, the shortest of the waiting kinds', that ends in a run. */
  const arm = () => {
    stopTimer();
    const kinds = waiting.size > 0 ? [...waiting] : (['pick'] as const);
    const pause = Math.min(...kinds.map((each) => PAUSE[each]));
    timer = timers.set(() => {
      timer = null;
      void start();
    }, pause);
  };

  return {
    schedule(kind) {
      waiting.add(kind);
      if (running) {
        // The run in flight read the state before this change: one more follows it.
        again = true;
        return;
      }
      options.onState({ kind: 'pending' });
      // The shorter pause wins while both kinds wait.
      arm();
    },
    async flush() {
      if (running) await running;
      if (waiting.size > 0 || timer !== null || again || failedLast) {
        again = false;
        await start();
      }
      // A follow-up queued meanwhile is part of what flush waits for.
      while (running) await running;
    },
    cancel() {
      stopTimer();
      waiting.clear();
      again = false;
    },
    retry() {
      void start();
    },
  };
}

/**
 * The save state the top bar shows: what's unsaved decides, the last run only says how it went.
 * Nothing unsaved reads as the draft's version, whatever saved it (a run, Keep my changes, or
 * another tab's draft that took the pick's place). Unsaved after a failure stays that failure
 * until a save goes through; unsaved with nothing failed is on its way, as text this browser kept
 * and restored, before its run; and a conflict (`held`) is not saved for that reason, which Retry
 * can't mend.
 */
export function shownSaveState({
  state,
  unsaved,
  version,
  held,
}: {
  state: SaveState;
  unsaved: boolean;
  version: number | null;
  held: string | null;
}): SaveState {
  if (state.kind === 'saving') return state;
  if (!unsaved) return version === null ? { kind: 'idle' } : { kind: 'saved', version };
  if (held !== null) return { kind: 'failed', reason: held };
  if (state.kind === 'failed') return state;
  return { kind: 'pending' };
}

/** What the top bar's save state shows and says for `state`. */
export function saveStateWords(state: SaveState): {
  text: string;
  label: string;
  announce: string | null;
  assertive: boolean;
} {
  switch (state.kind) {
    case 'idle':
      return { text: '', label: '', announce: null, assertive: false };
    case 'pending':
    case 'saving':
      return { text: 'Saving…', label: 'Saving the draft', announce: null, assertive: false };
    case 'saved':
      return {
        text: 'Draft saved',
        label: `Draft saved, version ${state.version}`,
        announce: `Draft saved, version ${state.version}.`,
        assertive: false,
      };
    case 'failed': {
      // A reason that ends its own sentence keeps one full stop, never two.
      const reason = state.reason.trim().replace(/[.!?]+$/, '');
      return {
        text: 'Not saved · Retry',
        label: `Not saved: ${reason}. Retry`,
        announce: `Not saved: ${reason}.`,
        assertive: true,
      };
    }
  }
}
