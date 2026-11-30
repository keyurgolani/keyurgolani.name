'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { StageBox } from '../preview/preview-surface';

// The in-place editor (Studio v1.1, §5.4.2; E-Desktop, E-Phone): one field's text, beside the
// piece the owner picked in the frame, with Done and Cancel. A long field (Markdown) is a larger
// box, where Enter is a newline and Ctrl or Cmd+Enter is Done. On a phone it's a bottom sheet, a
// modal dialog. Its title is the field's label, as the drawer has it. Escape is Cancel. An edit
// the text refuses shows beside the field as an alert, the editor still open.

export interface InPlaceEditorProps {
  readonly label: string;
  readonly value: string;
  readonly long: boolean;
  /** The piece's box, in the stage's coordinates. */
  readonly box: StageBox;
  readonly phone: boolean;
  readonly error: string | null;
  onDone(value: string): void;
  onCancel(): void;
  /** Each change to the text, so a second pick can commit what's typed first (the review's M3). */
  onChange?(value: string): void;
}

/** How many rows a long field's box shows at least. */
export const LONG_ROWS = 8;

/**
 * What a key does in the editor: Done, Cancel, or nothing of the editor's. A key that ends an
 * input method's composition (Gujarati, Hindi) is the composition's, as the list editor has it.
 */
export function editorKey(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>,
  long: boolean,
  composing = false,
): 'done' | 'cancel' | null {
  if (composing) return null;
  if (event.key === 'Escape') return 'cancel';
  if (event.key !== 'Enter' || event.altKey || event.shiftKey) return null;
  if (!long) return 'done';
  return event.ctrlKey || event.metaKey ? 'done' : null;
}

/** The gap between the piece and the editor. */
const GAP = 8;

/**
 * Where the editor sits in the stage: below the piece when it fits, else above it, its start at
 * the piece's, clamped inside the stage on both axes.
 */
export function placeEditor(
  box: StageBox,
  size: { readonly width: number; readonly height: number },
  stage: { readonly width: number; readonly height: number },
): { readonly x: number; readonly y: number } {
  const below = box.y + box.height + GAP;
  const above = box.y - GAP - size.height;
  const y = below + size.height <= stage.height || above < 0 ? below : above;
  const clamp = (value: number, room: number, own: number) =>
    Math.max(0, Math.min(value, Math.max(0, room - own)));
  return { x: clamp(box.x, stage.width, size.width), y: clamp(y, stage.height, size.height) };
}

export function InPlaceEditor({
  label,
  value,
  long,
  box,
  phone,
  error,
  onDone,
  onCancel,
  onChange,
}: InPlaceEditorProps) {
  const ids = useId();
  const [text, setText] = useState(value);
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const [place, setPlace] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (phone && sheet.current && !sheet.current.open) sheet.current.showModal();
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, [phone]);

  // Beside the piece, inside the stage, once its own size is known.
  useLayoutEffect(() => {
    if (phone) return;
    const element = root.current;
    const stage = element?.offsetParent as HTMLElement | null;
    if (!element || !stage) return;
    setPlace(
      placeEditor(
        box,
        { width: element.offsetWidth, height: element.offsetHeight },
        { width: stage.clientWidth, height: stage.clientHeight },
      ),
    );
  }, [box, phone, long]);

  const keys = (event: KeyboardEvent<HTMLElement>) => {
    const action = editorKey(event, long, event.nativeEvent.isComposing);
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    if (action === 'done') onDone(text);
    else onCancel();
  };

  const body = (
    <form
      className="studio-inplace__form"
      aria-labelledby={`${ids}-title`}
      onSubmit={(event) => {
        event.preventDefault();
        onDone(text);
      }}
      onKeyDown={keys}
    >
      <label id={`${ids}-title`} className="studio-inplace__title" htmlFor={`${ids}-field`}>
        {label}
      </label>
      {long ? (
        <textarea
          ref={field}
          id={`${ids}-field`}
          className="studio-inplace__field studio-inplace__field--long"
          rows={LONG_ROWS}
          value={text}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${ids}-error` : undefined}
          onChange={(event) => {
            setText(event.currentTarget.value);
            onChange?.(event.currentTarget.value);
          }}
        />
      ) : (
        <input
          ref={field}
          id={`${ids}-field`}
          className="studio-input studio-inplace__field"
          type="text"
          autoComplete="off"
          value={text}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${ids}-error` : undefined}
          onChange={(event) => {
            setText(event.currentTarget.value);
            onChange?.(event.currentTarget.value);
          }}
        />
      )}
      {error ? (
        <p id={`${ids}-error`} className="studio-inplace__error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="studio-inplace__actions">
        <button type="button" className="studio-button studio-button--quiet" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="studio-button">
          Done
        </button>
      </div>
    </form>
  );

  if (phone) {
    return (
      <dialog
        ref={sheet}
        className="studio-inplace studio-inplace--sheet"
        aria-labelledby={`${ids}-title`}
        onCancel={(event) => {
          event.preventDefault();
          onCancel();
        }}
      >
        {body}
      </dialog>
    );
  }
  return (
    <div
      ref={root}
      className="studio-inplace studio-inplace--beside"
      role="dialog"
      aria-modal="false"
      aria-labelledby={`${ids}-title`}
      style={{
        insetInlineStart: `${place?.x ?? box.x}px`,
        // Below the piece until it knows its own size, placed before the first paint.
        insetBlockStart: `${place?.y ?? box.y + box.height + GAP}px`,
      }}
    >
      {body}
    </div>
  );
}
