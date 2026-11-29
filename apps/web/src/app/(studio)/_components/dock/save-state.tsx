'use client';

import { saveStateWords, type SaveState } from '~/lib/studio/autosave';

// The save state in the dock shell's top bar (Studio v1.1, §5.1): Studio autosaves, so there's
// no Save draft, only a quiet indicator, "Saving…", then "Draft saved", or "Not saved · Retry"
// when a save fails, Retry a button. What it says to assistive technology carries the version the
// draft was saved as, or why it wasn't; the status region announces each save once.

export function SaveStateIndicator({
  state,
  onRetry,
}: {
  state: SaveState;
  /** Runs the save again; absent where Retry can't mend it, as a conflict, which its panel resolves. */
  onRetry?: () => void;
}) {
  const words = saveStateWords(state);
  if (!words.text) return null;
  return (
    <span className="studio-save-state" data-state={state.kind}>
      <span className="studio-save-state__text" aria-hidden="true">
        {state.kind === 'failed' ? (onRetry ? 'Not saved ·' : 'Not saved') : words.text}
      </span>
      <span className="studio-visually-hidden">
        {state.kind === 'failed' ? words.label.replace(/\. Retry$/, '.') : words.label}
      </span>
      {state.kind === 'failed' && onRetry ? (
        <>
          {' '}
          <button
            type="button"
            className="studio-textbutton studio-save-state__retry"
            onClick={onRetry}
          >
            Retry
          </button>
        </>
      ) : null}
    </span>
  );
}
