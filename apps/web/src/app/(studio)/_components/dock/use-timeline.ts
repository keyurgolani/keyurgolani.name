'use client';

import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { DocumentName, SourceDocuments } from '~/lib/studio/documents';
import {
  EMPTY_TIMELINE,
  lookChange,
  record,
  stepBack,
  stepForward,
  versionClears,
  type Step,
  type Timeline,
} from '~/lib/studio/timeline';

// One Undo across Look and Content (Studio v1.1, §5.4.3), as the dock shell runs it. A Look
// pick is a step when the Look's history gains an entry; a text change is a step when the field
// (or Edit as file's text) it was typed in is left, or at once for a list's add, remove or move.
// Undo and Redo walk the steps in the order they happened: a Look step through the Look's own
// history, a text step by putting its text back, as typing would. Another tab's version clears
// the steps, so Undo never writes an old text over theirs.

/** What the Look's history says, as far as the timeline reads it. */
interface LookHistory {
  readonly past: readonly unknown[];
  readonly future: readonly unknown[];
  /** How many entries it has made, past its cap too (history.ts). */
  readonly commits: number;
}

export interface TimelineControls {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undo: () => void;
  readonly redo: () => void;
  /** A text edit made, before it's put in: `step` when it's a whole step (a list's add, remove or move). */
  readonly edited: (name: DocumentName, after: string, step: boolean) => void;
  /** Focus came into an editor of `name`'s text: what it holds now is what a step starts from. */
  readonly focused: (name: DocumentName) => void;
  /** Focus left the editors: what changed since it came is one step. */
  readonly left: () => void;
}

export function useTimeline({
  enabled,
  history,
  moveLook,
  local,
  draftKey,
  ownVersion,
  putText,
  resetKey = 0,
  textLocked = false,
  onTextStep,
}: {
  /** Whether Undo and Redo may act: the draft editable, a section that shows what they change. */
  enabled: boolean;
  /** The Look's history, or null before its first pick or once it's reset. */
  history: LookHistory | null;
  moveLook: ((direction: 'undo' | 'redo') => void) | null;
  /** The editor's documents, as this render has them. */
  local: SourceDocuments | null;
  /** The working draft's id and version, or null with none. */
  draftKey: { readonly draftId: string; readonly version: number } | null;
  /** Whether a version is this tab's own save. */
  ownVersion: (made: { readonly draftId: string; readonly version: number }) => boolean;
  /** Puts `sourceText` in the editor as `name`'s text, as typing would, saved as typing is. */
  putText: (name: DocumentName, sourceText: string) => void;
  /**
   * Changes when the editor's text is replaced whole, not by an edit (Demo's Reset demo and an
   * import): every step clears, so Undo never brings back what was cleared (the review's I5).
   */
  resetKey?: string | number;
  /** Whether the text is read-only now (Demo's reference): Undo and Redo leave a text step be. */
  textLocked?: boolean;
  /**
   * Each committed text step, and each text step Undo or Redo puts back, as it's made: what the
   * document's text was and is (the owner's Show at once, §5.4.2).
   */
  onTextStep?: (name: DocumentName, before: string, after: string) => void;
}): TimelineControls {
  const [timeline, setTimeline] = useState<Timeline>(EMPTY_TIMELINE);
  // The text each document holds now, kept in step with every edit as it's made, before React
  // renders it, so a blur's own edit (a title naming its id) is in the step it ends.
  const texts = useRef<Partial<Record<DocumentName, string>>>({});
  useLayoutEffect(() => {
    if (!local) return;
    for (const [name, document] of Object.entries(local))
      if (document) texts.current[name as DocumentName] = document.sourceText;
  });
  // What the focused editor's text was when focus came: a step starts from it.
  const snapshot = useRef<{ name: DocumentName; text: string } | null>(null);
  // The step hook as this render has it, for the callbacks below.
  const stepHook = useRef(onTextStep);
  useLayoutEffect(() => {
    stepHook.current = onTextStep;
  });

  // A Look pick is a step when the Look's history gains an entry; a move this timeline made
  // isn't one. A history that resets (another tab's version) clears the steps.
  const past = history?.past.length ?? 0;
  const future = history?.future.length ?? 0;
  const commits = history?.commits ?? 0;
  const seen = useRef({ past, future, commits });
  const lookMoving = useRef(false);
  // Before paint, so a step is there to undo as soon as the pick shows: Ctrl/Cmd+Z pressed at
  // once never finds the timeline a step behind.
  useLayoutEffect(() => {
    const before = seen.current;
    const now = { past, future, commits };
    seen.current = now;
    if (lookMoving.current) {
      lookMoving.current = false;
      return;
    }
    const change = lookChange(before, now);
    if (change === 'step') setTimeline((current) => record(current, { kind: 'look' }));
    else if (change === 'clear') setTimeline(EMPTY_TIMELINE);
  }, [past, future, commits]);

  // Another tab's version clears the steps: Undo never writes an old text over theirs. Checked
  // as the version changes, while rendering, as React adjusts state to a changed value.
  const version = draftKey ? `${draftKey.draftId}:${draftKey.version}` : null;
  const [lastVersion, setLastVersion] = useState(version);
  if (lastVersion !== version) {
    setLastVersion(version);
    if (versionClears(lastVersion, version, draftKey !== null && ownVersion(draftKey)))
      setTimeline(EMPTY_TIMELINE);
  }
  // Text replaced whole (Reset demo, an import) clears every step too.
  const [lastReset, setLastReset] = useState(resetKey);
  if (lastReset !== resetKey) {
    setLastReset(resetKey);
    setTimeline(EMPTY_TIMELINE);
  }

  const edited = useCallback((name: DocumentName, after: string, step: boolean) => {
    const before = texts.current[name];
    texts.current[name] = after;
    if (!step || before === undefined || before === after) return;
    // Typing before the step, not yet a step of its own, is one first: read before the
    // snapshot moves on to the step's own text.
    const held = snapshot.current;
    const typed = held && held.name === name && held.text !== before ? held.text : null;
    setTimeline((now) => {
      const first =
        typed === null ? now : record(now, { kind: 'text', name, before: typed, after: before });
      return record(first, { kind: 'text', name, before, after });
    });
    if (snapshot.current?.name === name) snapshot.current = { name, text: after };
    if (typed !== null) stepHook.current?.(name, typed, before);
    stepHook.current?.(name, before, after);
  }, []);

  const focused = useCallback((name: DocumentName) => {
    const text = texts.current[name];
    snapshot.current = text === undefined ? null : { name, text };
  }, []);

  const left = useCallback(() => {
    const held = snapshot.current;
    snapshot.current = null;
    if (!held) return;
    const now = texts.current[held.name];
    if (now === undefined || now === held.text) return;
    setTimeline((current) =>
      record(current, { kind: 'text', name: held.name, before: held.text, after: now }),
    );
    stepHook.current?.(held.name, held.text, now);
  }, []);

  const apply = (step: Step, direction: 'undo' | 'redo') => {
    if (step.kind === 'look') {
      if (!moveLook) return false;
      // A Look history that can't move that way any more (it reset) skips the step.
      const moves = direction === 'undo' ? past > 0 : future > 0;
      if (moves) {
        lookMoving.current = true;
        moveLook(direction);
      }
      return true;
    }
    const text = direction === 'undo' ? step.before : step.after;
    const from = texts.current[step.name] ?? (direction === 'undo' ? step.after : step.before);
    texts.current[step.name] = text;
    // A focused editor's step starts from the text Undo put there, not from before it.
    if (snapshot.current?.name === step.name) snapshot.current = { name: step.name, text };
    putText(step.name, text);
    stepHook.current?.(step.name, from, text);
    return true;
  };

  const back = stepBack(timeline);
  const forward = stepForward(timeline);
  // A text step waits while the text is read-only: it would write into what can't be edited.
  const canUndo = enabled && back !== null && !(textLocked && back.step.kind === 'text');
  const canRedo = enabled && forward !== null && !(textLocked && forward.step.kind === 'text');
  const undo = () => {
    if (!canUndo || !back || !apply(back.step, 'undo')) return;
    setTimeline(back.timeline);
  };
  const redo = () => {
    if (!canRedo || !forward || !apply(forward.step, 'redo')) return;
    setTimeline(forward.timeline);
  };

  return {
    canUndo,
    canRedo,
    undo,
    redo,
    edited,
    focused,
    left,
  };
}
