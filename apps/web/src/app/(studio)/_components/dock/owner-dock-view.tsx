'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent } from 'react';
import type { CatalogAxis, SiteEdit } from '~/lib/studio/appearance';
import {
  createAutosave,
  saveStateWords,
  shownSaveState,
  type Autosave,
  type SaveState,
} from '~/lib/studio/autosave';
import { isOwnerBackend } from '~/lib/studio/backend';
import {
  fileNameOf,
  namesIn,
  type DocumentName,
  type SourceDocument,
} from '~/lib/studio/documents';
import { blockingCount, draftFindings } from '~/lib/studio/publication';
import { readLocks, writeLocks } from '~/lib/studio/locks';
import { rollLook, rolledLine } from '~/lib/studio/roll';
import { contentFragment, contentRoute, drawerEntries } from '~/lib/studio/drawer';
import { fieldGroups, readDocument, valueAt } from '~/lib/studio/fields';
import {
  addressPointer,
  commitInPlace,
  donePointer,
  fieldLabel,
  focusWords,
  pickAction,
} from '~/lib/studio/in-place';
import { shownChange } from '~/lib/studio/show-at-once';
import type { EditTarget } from '~/preview/protocol';
import { sectionFor } from '~/lib/studio/sections';
import { siteName } from '~/lib/studio/site-name';
import type { FramePage } from '~/lib/studio/pages';
import { ConflictPanel, OrphanPanel } from '../shell/conflict-panel';
import { LookStage } from '../shell/look-stage';
import { PublishDialog } from '../shell/publish-dialog';
import { SignOut } from '../shell/sign-out';
import { useLookState } from '../shell/use-look-state';
import type { OwnerStudio } from '../shell/use-owner-studio';
import {
  DeviceWidths,
  PHONE_STUDIO,
  Segmented,
  StudioMark,
  useMatchesMedia,
} from '../split/studio-split';
import { ChecksPanel } from './checks-panel';
import { ContentDrawer } from './content-drawer';
import { InPlaceEditor } from './in-place-editor';
import type { EditBridge, EditControls, FramePick, StageBox } from '../preview/preview-surface';
import { FileEditor } from './file-editor';
import { goToFragment, useHash } from './use-hash-route';
import { useTimeline } from './use-timeline';
import { Dock, type DockOpen } from './dock';
import { LooksTray } from './looks-tray';
import { MoreMenu, type MoreItem } from './more-menu';
import { PublishButton } from './publish-button';
import { SaveStateIndicator } from './save-state';
import { StudioLayout } from './studio-layout';
import { TopBar } from './top-bar';
import { Tray } from './tray';
import { VisitorsPanel } from './visitors-panel';

// Owner Studio in the dock shell (Studio v1.1, §5.1–5.6): one top bar over the preview, the
// three sections Look, Content and History, and the Look's dock. It renders useOwnerStudio's
// state, its session, journal, backend and Sign out, and the Look's state from useLookState,
// its picks, undo and frame. The section follows the URL as the tasks before v1.1 did
// (useOwnerStudio's task: #look is Appearance's), so a task link from before v1.1 lands where
// it means.

// Publish history loads with its section, never with the rest of /studio.
const HistoryTask = dynamic(
  () => import('../shell/history-task').then((module) => module.HistoryTask),
  {
    ssr: false,
    loading: () => (
      <p className="studio-source__note" aria-busy="true">
        Loading the history…
      </p>
    ),
  },
);

/** A document's file name as the owner knows it. */
const fileName = fileNameOf;

/** This browser's localStorage, or null where it can't be reached (locks then live in the tab). */
function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const NO_SCRIPT = (
  <p className="studio-alert">
    Portfolio Studio needs JavaScript: it reads and saves the draft from the browser. Turn
    JavaScript on for this site, then reload the page.
  </p>
);

export function OwnerDockView({ studio }: { studio: OwnerStudio }) {
  const {
    csrfToken,
    policy,
    appearance,
    preview,
    task,
    session,
    dispatch,
    backend,
    unavailable,
    verified,
    notice,
    setNotice,
    canSignOut,
    signOutState,
    publishing,
    setPublishing,
    host,
    drawer: drawerHandle,
    canWrite,
    live,
    loadFailed,
    ready,
    failedToLoad,
    dirty,
    reload,
    retry,
    load,
    keepMine,
    go,
    requestSignOut,
    cancelSignOut,
    adoptOrphan,
    dropOrphan,
    edit,
    retryLoad,
    showProblemsInContent,
    fixInContent,
    saveLook,
    ownSave,
    content,
  } = studio;
  // The section follows the task: #validation, Validation's from before, is Look with Checks open.
  const { section, open } = sectionFor(task, null);
  const checksOpen = open === 'checks';
  // Checks closes back to the section it opened from (Content's or Look's); a #validation link
  // that lands on it closes to Look.
  const [checksFrom, setChecksFrom] = useState<'look' | 'content'>('look');
  const openChecks = () => {
    setChecksFrom(section === 'content' ? 'content' : 'look');
    window.location.hash = 'validation';
  };
  const closeChecks = () => {
    window.location.hash = checksFrom;
  };
  const editable = canWrite && session.conflict === null && session.orphan === null;
  const look = useLookState({
    draft: session.draft,
    dirty,
    saving: session.saving,
    canWrite: editable,
    catalog: appearance,
    preview,
    live: session.draft ? null : live,
    announce: setNotice,
    notice,
    inContent: section === 'content',
    ownSave,
  });
  const shown = look.pending ? null : look;
  // Content's route lives in the fragment: the list, an entry open, or Edit as file.
  const hash = useHash();
  // The drawer's open entry outlines its section in the frame; a field's focus refines it.
  const lookSetFieldSection = shown?.setFieldSection;
  const setFieldSection = useCallback(
    (anchor: string | null) => lookSetFieldSection?.(anchor),
    [lookSetFieldSection],
  );
  // A phone's bar (§5.1): the mark, the sections, Publish and More, the rest moved into More.
  const phone = useMatchesMedia(PHONE_STUDIO);
  // Autosave (§5.4.4): every committed change saves the draft, the Look's picks and the text in
  // one write, coalesced, one at a time. Its run reads the newest edits and save when it starts.
  const [saveState, setSaveState] = useState<SaveState>({ kind: 'idle' });
  // A failure said assertively, with the draft version it was said at: a save of this tab's
  // since then, Keep my changes' included, with nothing left unsaved, ends it.
  const [alert, setAlert] = useState<{ text: string; version: number | null }>({
    text: '',
    version: null,
  });
  const latestEdits = useRef<SiteEdit[]>([]);
  const latestSave = useRef(saveLook);
  const latestVersion = useRef<number | null>(null);
  // How the last run went, read as it ends: a Look change it failed to save is still unsaved.
  const lastRun = useRef<SaveState['kind']>('idle');
  // Committed text shows at once (the owner's decision, §5.4.2): what the frame shows at each
  // address since its last load, the saved text the frame rendered then, and the saved text now.
  const shownText = useRef(new Map<string, string>());
  const renderedText = useRef<unknown>(null);
  const savedPortfolio = useRef<SourceDocument | null>(null);
  /** What a failed save that the store refused does to text shown at once: puts the saved back. */
  const restoreShown = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    latestEdits.current = shown ? [...shown.edits] : [];
    latestSave.current = saveLook;
    latestVersion.current = session.draft?.version ?? null;
    savedPortfolio.current = session.draft?.documents.portfolio ?? null;
  });
  // Made once the page runs, so only events and effects reach it, never a render.
  const autosave = useRef<Autosave | null>(null);
  useEffect(() => {
    const created = createAutosave({
      run: () => latestSave.current(latestEdits.current),
      onState: (next) => {
        lastRun.current = next.kind;
        // A run with nothing to write leaves a failure showing: what failed is still unsaved.
        setSaveState((now) => (next.kind === 'idle' && now.kind === 'failed' ? now : next));
        // Each save said once, politely; a failure assertively, until a save goes through.
        const words = saveStateWords(next);
        if (next.kind === 'failed')
          setAlert({ text: words.announce ?? '', version: latestVersion.current });
        // A conflict, or a save the findings refused, puts the saved text back where the frame
        // shows text at once; any other failed save keeps it, the bar saying Not saved (§5.4.2).
        if (
          next.kind === 'failed' &&
          (next.code === 'conflict' || next.code === 'validation_failed')
        )
          restoreShown.current();
        if (next.kind === 'saved') {
          setAlert({ text: '', version: null });
          if (words.announce) setNotice(words.announce);
        }
      },
    });
    autosave.current = created;
    // A change made just before the page goes, or the tab is hidden, saves then, not 400 ms on.
    const now = () => void created.flush();
    const hidden = () => {
      if (document.visibilityState === 'hidden') now();
    };
    window.addEventListener('pagehide', now);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', now);
      document.removeEventListener('visibilitychange', hidden);
      created.cancel();
      autosave.current = null;
    };
  }, [setNotice]);
  // A Look change, from a tray, Roll, Looks, Undo or Visitors, schedules a save.
  const editsKey = shown && shown.edits.length > 0 ? JSON.stringify(shown.edits) : '';
  useEffect(() => {
    if (editsKey !== '' && editable) autosave.current?.schedule('pick');
  }, [editsKey, editable]);
  // What's unsaved decides what the save state shows (§5.1): the Look's picks, and the text.
  const lookUnsaved = shown !== null && shown.edits.length > 0;
  const unsaved = dirty || lookUnsaved;
  const conflictHeld = session.conflict
    ? `version ${session.conflict.version} was saved first`
    : null;
  const shownSave = shownSaveState({
    state: saveState,
    unsaved,
    version: session.draft?.version ?? null,
    held: conflictHeld,
  });
  // Text this browser kept and restored, or text a run left unwritten while another save went,
  // saves as typed text does: nothing is left unsaved with nothing on its way to save it. A run
  // a blur started in the same event as an edit (a new item's title naming its id) read the text
  // from before that edit and ends 'saved' with the edit still unsaved: it saves next, too.
  const draftSaving = session.saving;
  useEffect(() => {
    const settled = saveState.kind === 'idle' || saveState.kind === 'saved';
    if (ready && editable && dirty && settled && !draftSaving) autosave.current?.schedule('text');
  }, [ready, editable, dirty, saveState.kind, draftSaving]);
  // The failure said, until this tab's own save moves the draft on with nothing left unsaved.
  const ownVersion = session.draft !== null && ownSave(session.draft) !== null;
  // A text save of this tab's reloads the frame, which takes a moment: "Updating the preview…"
  // shows on the frame from the save to the frame's settling on it (the Phase 2 review's 6d).
  const savedKey = session.draft ? `${session.draft.draftId}:${session.draft.version}` : null;
  const [seenKey, setSeenKey] = useState(savedKey);
  const [updating, setUpdating] = useState(false);
  // Whether every text change since the frame's last load showed at once: its save then needs no cue.
  const [allShown, setAllShown] = useState(false);
  if (seenKey !== savedKey) {
    setSeenKey(savedKey);
    if (session.draft && ownSave(session.draft) === 'text' && !allShown) setUpdating(true);
  }
  // Click to edit (Studio v1.1, §5.4.2): after a keyboard pick's Done, focus goes back to the
  // piece once the frame's next document is there.
  const editControls = useRef<EditControls | null>(null);
  const refocus = useRef<EditTarget | null>(null);
  /** The committed-text hook as this render has it (showStep, below). */
  const textStepped = useRef<(name: DocumentName, before: string, after: string) => void>(() => {});
  const frameSettled = useCallback(() => {
    setUpdating(false);
    setAllShown(false);
    // The reload wins: what showed at once is the saved text now, or gone.
    shownText.current.clear();
    const saved = savedPortfolio.current ? readDocument(savedPortfolio.current) : null;
    renderedText.current = saved?.ok ? saved.data : null;
    const target = refocus.current;
    refocus.current = null;
    if (target) editControls.current?.focusTarget(target);
  }, []);
  useEffect(() => {
    if (!updating) return;
    // A frame that never settles (it couldn't load) doesn't keep the cue for good.
    const done = window.setTimeout(() => setUpdating(false), 10_000);
    return () => window.clearTimeout(done);
  }, [updating, savedKey]);
  const alertShown =
    alert.text !== '' &&
    (unsaved || !ownVersion || (session.draft?.version ?? null) === alert.version)
      ? alert.text
      : '';
  // Publish waits on a Look change (§5.6): while it saves, and after it fails to.
  const lookHeld = lookUnsaved
    ? saveState.kind === 'failed'
      ? "your last Look change isn't saved"
      : 'your last Look change is still saving'
    : null;

  // The dock's open tray, one at a time, and the settings Roll and Looks keep.
  const [tray, setTray] = useState<DockOpen>(null);
  // Visitors can change (§5.3.6), under More.
  const [visitorsOpen, setVisitorsOpen] = useState(false);
  // Locks are this browser's (§5.3.4), never the draft's: read once the page runs.
  const [locks, setLocks] = useState<ReadonlySet<CatalogAxis>>(() => new Set());
  useEffect(() => {
    const kept = () => setLocks(readLocks(browserStorage()));
    kept();
  }, []);
  const lockSetting = (axis: CatalogAxis, locked: boolean) => {
    const next = new Set(locks);
    if (locked) next.add(axis);
    else next.delete(axis);
    setLocks(next);
    writeLocks(browserStorage(), next);
  };
  // One Undo across Look and Content (§5.4.3): Ctrl/Cmd+Z and Shift (or Ctrl+Y) walk this tab's
  // steps, outside a field the browser undoes, only where what they change shows: not on
  // History, nor under Checks.
  const lookInView = ready && section !== 'history' && !checksOpen;
  const timeline = useTimeline({
    enabled: lookInView && editable,
    history: shown?.history ?? null,
    moveLook: shown?.move ?? null,
    local: session.local,
    draftKey: session.draft
      ? { draftId: session.draft.draftId, version: session.draft.version }
      : null,
    ownVersion: (made) => ownSave(made) !== null,
    putText: (name, sourceText) => {
      edit(name, sourceText);
      autosave.current?.schedule('text');
    },
    onTextStep: (name, before, after) => textStepped.current(name, before, after),
  });
  // The shortcut reaches the timeline as this render has it.
  const stepping = useRef(timeline);
  useLayoutEffect(() => {
    stepping.current = timeline;
  });
  useEffect(() => {
    if (!lookInView) return;
    const move = (direction: 'undo' | 'redo') =>
      direction === 'undo' ? stepping.current.undo() : stepping.current.redo();
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      // Under an open dialog, Publish's or Sign out's, nothing behind it moves (C-M2).
      if (document.querySelector('dialog[open]')) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          'input:not([type="radio"]):not([type="checkbox"]), textarea, select, [contenteditable="true"]',
        )
      )
        return;
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        move(event.shiftKey ? 'redo' : 'undo');
      } else if (key === 'y' && event.ctrlKey) {
        event.preventDefault();
        move('redo');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lookInView]);
  const ownerBackend = backend && isOwnerBackend(backend) ? backend : null;
  const mayPublish = policy.allowed.includes('publish') && ownerBackend !== null;

  const signOut = (
    <SignOut
      canSignOut={canSignOut}
      state={signOutState}
      onSignOut={() =>
        void (autosave.current?.flush() ?? Promise.resolve()).then(() =>
          // A Look change the flush couldn't save is lost by signing out: asked first.
          requestSignOut(lastRun.current === 'failed' && latestEdits.current.length > 0),
        )
      }
      onChoose={(keep) => void go(keep)}
      onCancel={cancelSignOut}
    />
  );

  // What shows before the session is ready: loading, a part that didn't arrive, a draft that
  // didn't read, or the session ended. The same words and controls as before v1.1.
  const waiting = ready ? null : failedToLoad ? (
    <div className="studio-alert" role="alert">
      <p>
        Studio couldn&apos;t load: the part that reaches the draft and the live site didn&apos;t
        arrive. Check your connection, then reload Studio.
      </p>
      <button
        ref={reload}
        type="button"
        className="studio-button"
        onClick={() => window.location.reload()}
      >
        Reload Studio
      </button>
    </div>
  ) : loadFailed ? (
    <div className="studio-alert" role="alert">
      <p>Studio couldn&apos;t read the draft. {session.error}</p>
      <button ref={retry} type="button" className="studio-button" onClick={retryLoad}>
        Try again
      </button>
    </div>
  ) : (
    <p
      className="studio-state__waiting"
      aria-busy={!unavailable && session.phase !== 'expired' ? true : undefined}
    >
      {unavailable
        ? "Studio's storage isn't available in this deployment."
        : session.phase === 'expired'
          ? 'Signed out.'
          : verified
            ? 'Loading the draft…'
            : 'Checking your session…'}
    </p>
  );

  const pages = shown ? (
    <Segmented
      label="Page"
      caption="Page"
      className="studio-dock-shell__page"
      // On a page of the frame's own (a path view), none of the three is pressed.
      value={shown.framePath === null ? shown.pageKind : ''}
      options={[
        { id: 'home', label: 'Home' },
        { id: 'work', label: 'Work' },
        {
          id: 'case',
          label: 'Case study',
          disabled: shown.caseSlug === null,
          reason: 'No case study yet',
        },
      ]}
      onChange={(next) => shown.setPageKind(next as FramePage['kind'])}
    />
  ) : null;

  // Content's route: the list, an entry open, or Edit as file, full width in the drawer's place.
  const route = contentRoute(hash) ?? { kind: 'list' };

  /** A text edit: `step` for a whole Undo step at once (a list's add, remove or move). */
  const editText = (name: DocumentName, sourceText: string, step = false) => {
    // Typing isn't shown at once: its save shows the cue, until a step shows it.
    if (!step) setAllShown(false);
    timeline.edited(name, sourceText, step);
    edit(name, sourceText);
    autosave.current?.schedule('text');
  };

  // Click to edit (Studio v1.1, §5.4.2): in Content, the frame's marked pieces open their editor
  // here, a row or a section in the drawer, or say the preview is catching up.
  const editOn =
    ready && section === 'content' && route.kind !== 'file' && editable && session.local !== null;
  const room = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<{
    readonly pointer: string;
    readonly label: string;
    readonly long: boolean;
    readonly value: string;
    readonly target: EditTarget;
    /** The working text as data when the editor opened, for Done to read its address again. */
    readonly opened: unknown;
    /** The piece's box, in the room's coordinates. */
    readonly box: StageBox;
    readonly via: FramePick['via'];
  } | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  /** What the open editor holds now, typed or not. */
  const typed = useRef<string | null>(null);
  type Working = {
    readonly document: SourceDocument;
    readonly data: unknown;
    readonly entries: ReturnType<typeof drawerEntries>;
  };
  /** The last working text read, kept while its text is the same (each arrow key reads it). */
  const workingRead = useRef<Working | null>(null);
  /** The working text as data, and the drawer's entries over it, for a pick to read. */
  const readWorking = (document: SourceDocument | null = session.local?.portfolio ?? null) => {
    if (!document) return null;
    const kept = workingRead.current;
    if (kept && kept.document.sourceText === document.sourceText) return kept;
    const read = readDocument(document);
    if (!read.ok) return null;
    const next: Working = {
      document,
      data: read.data,
      entries: drawerEntries(fieldGroups(read.data), [], read.data),
    };
    workingRead.current = next;
    return next;
  };
  /** A box in the stage's coordinates, in the room's, where the editor is drawn. */
  const inRoom = (box: StageBox): StageBox => {
    const holder = room.current;
    const stageElement = holder?.querySelector('.preview-surface__stage');
    if (!holder || !stageElement) return box;
    const outer = holder.getBoundingClientRect();
    const inner = stageElement.getBoundingClientRect();
    return { ...box, x: box.x + inner.left - outer.left, y: box.y + inner.top - outer.top };
  };
  /** Closes the editor; focus goes back to the frame, and a keyboard pick's to its piece, unless another pick is taking over. */
  const closeEditor = (
    was: { readonly target: EditTarget; readonly via: FramePick['via'] },
    { focus = true } = {},
  ) => {
    setEditing(null);
    setEditError(null);
    typed.current = null;
    editControls.current?.track(null);
    if (!focus) return;
    room.current?.querySelector<HTMLIFrameElement>('iframe.preview-surface__frame')?.focus();
    if (was.via === 'keyboard') editControls.current?.focusTarget(was.target);
  };
  const onPick = (pick: FramePick) => {
    // The drawer's text first: a pick reads the newest, typed or not.
    timeline.left();
    void autosave.current?.flush();
    // What the open editor holds is committed first, as Done would; refused, it stays open with
    // its text, and the new pick waits (the review's M3).
    let document = session.local?.portfolio ?? null;
    if (editing && typed.current !== null && typed.current !== editing.value) {
      const after = commitEditing(typed.current, { next: true });
      if (!after) return;
      document = after;
    }
    const working = readWorking(document);
    if (!working) return;
    // The saved text the frame rendered at its last load, else the draft's: a pick in the moments
    // between a save and the frame's reload agrees with what the frame shows.
    const draft = session.draft ? readDocument(session.draft.documents.portfolio) : null;
    const action = pickAction({
      target: pick.target,
      text: pick.text,
      derived: pick.derived === true,
      working: working.data,
      saved: renderedText.current ?? (draft?.ok ? draft.data : null),
      shape: content,
      entries: working.entries,
    });
    switch (action.kind) {
      case 'edit':
        setEditError(null);
        typed.current = null;
        setEditing({
          pointer: action.pointer,
          label: action.label,
          long: action.long,
          value: action.value,
          target: pick.target,
          opened: working.data,
          box: inRoom(pick.box),
          via: pick.via,
        });
        editControls.current?.track(pick.target);
        return;
      case 'drawer':
        if (editing) closeEditor(editing, { focus: false });
        drawerHandle.current?.openAt(action.route, action.focus, action.rows);
        if (action.why === 'not-text' && action.focus !== null) {
          setNotice(
            `${fieldLabel(action.focus, working.data, content, working.entries)} is edited in the drawer.`,
          );
        }
        return;
      case 'stale':
        if (editing) closeEditor(editing, { focus: false });
        setNotice('The preview is catching up. Try again in a moment.');
        drawerHandle.current?.openAt(action.route, null, []);
        return;
      case 'none':
        return;
    }
  };
  const onFocused = (pick: FramePick) => {
    const working = readWorking();
    const words = working ? focusWords(pick.target, working.data, content, working.entries) : null;
    if (words) setNotice(words);
  };
  /**
   * Done's commit, its address read again into the working text (the review's C1): a drawer
   * move, an Undo or a Redo while the editor was open can put another item at its index, so
   * Done writes only while the value there is still the one the editor opened on. Refused, the
   * editor stays open with its text and says why. The working text after, or null. With
   * `next`, another pick is taking over: focus stays where that pick puts it.
   */
  const commitEditing = (value: string, { next = false } = {}): SourceDocument | null => {
    const working = readWorking();
    if (!editing || !working) return null;
    if (value === editing.value) {
      closeEditor(editing, { focus: !next });
      return working.document;
    }
    const pointer =
      editing.target.field === undefined
        ? null
        : donePointer({
            field: editing.target.field,
            value: editing.value,
            opened: editing.opened,
            working: working.data,
          });
    if (pointer === null) {
      setEditError(
        'This changed while you were editing, so it isn\u2019t saved. Copy your text, then pick it again.',
      );
      return null;
    }
    const result = commitInPlace(working.document, {
      pointer,
      value,
      data: working.data,
      groups: fieldGroups(working.data),
      shape: content,
    });
    if (!result.ok) {
      setEditError(result.message);
      return null;
    }
    if (result.sourceText !== working.document.sourceText) {
      editText('portfolio', result.sourceText, true);
      void autosave.current?.flush();
      // A keyboard pick's focus comes back once the frame shows the change.
      if (editing.via === 'keyboard' && !next) refocus.current = editing.target;
    }
    closeEditor(editing, { focus: !next });
    return { ...working.document, sourceText: result.sourceText };
  };
  const doneEditing = (value: string) => void commitEditing(value);
  /** The tracked piece moved (the frame scrolled): a desktop editor goes with it. */
  const onBox = (box: StageBox | null) => {
    if (!box || phone) return;
    setEditing((now) => (now ? { ...now, box: inRoom(box) } : now));
  };
  // Leaving Content, or Edit as file, closes the editor: adjusted as edit mode changes, while
  // rendering, as React adjusts state to a changed value.
  const [wasEditOn, setWasEditOn] = useState(editOn);
  if (wasEditOn !== editOn) {
    setWasEditOn(editOn);
    if (!editOn) {
      setEditing(null);
      setEditError(null);
    }
  }
  /** The text at `address` in `data`, or null where it holds none. */
  const textAt = (data: unknown, address: string): string | null => {
    const pointer = addressPointer(address, data);
    const value = pointer === null ? undefined : valueAt(data, pointer);
    return typeof value === 'string' ? value : null;
  };
  /** A committed text step: shown in the frame at once where it's one plain-text field, else the cue. */
  const showStep = (name: DocumentName, before: string, after: string) => {
    const format = session.local?.portfolio.format;
    if (name !== 'portfolio' || !editOn || !format) return;
    const from = readDocument({ format, sourceText: before });
    const to = readDocument({ format, sourceText: after });
    if (!from.ok || !to.ok) return;
    const change = shownChange({
      before: from.data,
      after: to.data,
      shape: content,
      showing: (address) => shownText.current.get(address) ?? textAt(renderedText.current, address),
    });
    if (!change) {
      setAllShown(false);
      return;
    }
    void (editControls.current?.show(change) ?? Promise.resolve(false)).then((ok) => {
      if (ok) {
        shownText.current.set(change.field, change.text);
        setAllShown(true);
        setUpdating(false);
      } else {
        setAllShown(false);
        setUpdating(true);
      }
    });
  };
  const restore = () => {
    const saved = savedPortfolio.current ? readDocument(savedPortfolio.current) : null;
    if (!saved?.ok) return;
    for (const [field, text] of [...shownText.current]) {
      const value = textAt(saved.data, field);
      if (value === null || value === text) continue;
      void (
        editControls.current?.show({ field, was: text, text: value }) ?? Promise.resolve(false)
      ).then((ok) => {
        if (ok) shownText.current.set(field, value);
        else {
          shownText.current.delete(field);
          setUpdating(true);
        }
      });
    }
  };
  useLayoutEffect(() => {
    textStepped.current = showStep;
    restoreShown.current = restore;
  });
  const editBridge: EditBridge = {
    on: editOn,
    label: editing?.label ?? null,
    onPick,
    onFocused,
    onBox,
    controls: editControls,
  };

  // History has no stage of its own: Look's frame and its grant go while it shows.
  const stage =
    section === 'history' ? null : !ready || !shown ? (
      look.pending && ready ? (
        <p className="studio-task__pending" aria-busy={look.pending.busy ? true : undefined}>
          {look.pending.message}
        </p>
      ) : null
    ) : preview ? (
      <div className="studio-dock-shell__frame">
        <div className="studio-dock-shell__frame-top">{pages}</div>
        {/* The frame scales to this room, width and height, as the split's stage area has it. */}
        <div ref={room} className="studio-dock-shell__room" data-fit-room>
          {updating && !shown.intent ? (
            // Over the frame's top, not announced: autosave's save state already is.
            <p className="studio-dock-shell__updating" aria-hidden="true">
              Updating the preview…
            </p>
          ) : null}
          {shown.intent ? (
            // Over the frame's top, not announced: a hover preview is a glance.
            <p
              className="studio-dock-shell__intent studio-dock-shell__intent--over"
              aria-hidden="true"
            >
              Previewing <b>{shown.nameOf(shown.intent.axis, shown.intent.value)}</b>. Click to keep
              it, or press Esc.
            </p>
          ) : null}
          <LookStage
            look={shown}
            catalog={appearance}
            csrfToken={csrfToken}
            preview={preview}
            onSettled={frameSettled}
            edit={editBridge}
            showProblems={
              section === 'content'
                ? {
                    // The entry that holds a finding, else Checks, where every finding is.
                    run: () => {
                      if (!drawerHandle.current?.showProblems()) openChecks();
                    },
                  }
                : session.draft
                  ? { run: showProblemsInContent, in: 'Content' }
                  : undefined
            }
          />
          {editing ? (
            <InPlaceEditor
              key={editing.pointer}
              label={editing.label}
              value={editing.value}
              long={editing.long}
              box={editing.box}
              phone={phone}
              error={editError}
              onDone={doneEditing}
              onCancel={() => closeEditor(editing)}
              onChange={(value) => {
                typed.current = value;
              }}
            />
          ) : null}
        </div>
      </div>
    ) : (
      <p className="studio-task__pending">This session can&apos;t preview the site.</p>
    );

  // Which section a focused Content field is in: the frame outlines it, where it has one.
  const onFieldFocus = (event: FocusEvent<HTMLDivElement>) => {
    if (!shown) return;
    const target = event.target as Element;
    const pointer = target.closest('[data-pointer]')?.getAttribute('data-pointer') ?? '';
    const at = /^\/sections\/(\d+)(?:\/|$)/.exec(pointer);
    const model = session.draft?.documents.portfolio.model as
      { readonly sections?: readonly { readonly id?: unknown }[] } | undefined;
    const id = at ? model?.sections?.[Number(at[1])]?.id : undefined;
    // A work's fields are the Work section's, as the page switch's Work is.
    const work = pointer.startsWith('/works/') ? 'work' : null;
    shown.setFieldSection(typeof id === 'string' && id !== '' ? id : work);
  };

  const fileOpen = ready && section === 'content' && route.kind === 'file';

  const drawer =
    ready && section === 'content' && !fileOpen ? (
      // With no draft, the live revision's text: the first edit starts the draft (§5.4.4).
      session.local ? (
        // A field's blur saves at once (§5.4.4).
        <div
          className="studio-drawer__fields"
          onFocus={(event) => {
            onFieldFocus(event);
            timeline.focused('portfolio');
          }}
          onBlur={() => {
            // A field left is one Undo step, then saved at once (§5.4.3, §5.4.4).
            timeline.left();
            void autosave.current?.flush();
          }}
        >
          <ContentDrawer
            content={content}
            documents={session.local}
            draft={session.draft}
            fileName={fileName}
            readOnly={!editable}
            onEdit={editText}
            route={route}
            onRoute={(next, replace) => goToFragment(contentFragment(next), replace)}
            onFieldSection={setFieldSection}
            handle={drawerHandle}
            onSource={() => goToFragment(contentFragment({ kind: 'file' }))}
          />
        </div>
      ) : (
        <div className="studio-task__empty">
          {session.liveFailed ? (
            <>
              <p>The live revision couldn&apos;t be read, so there&apos;s no text to edit yet.</p>
              <button type="button" className="studio-button" onClick={retryLoad}>
                Try again
              </button>
            </>
          ) : (
            <p>Nothing is live yet, so there&apos;s no text to edit here.</p>
          )}
        </div>
      )
    ) : null;

  const panel = !ready ? (
    waiting
  ) : fileOpen ? (
    session.local ? (
      <div
        className="studio-file__frame"
        onFocus={(event) => {
          const name = (event.target as Element).getAttribute('data-document');
          if (name) timeline.focused(name as DocumentName);
        }}
      >
        <FileEditor
          documents={session.local}
          names={namesIn(session.local)}
          fileName={fileName}
          readOnly={!editable}
          onEdit={editText}
          onBlur={() => {
            // A document's text left is one Undo step, then saved at once.
            timeline.left();
            void autosave.current?.flush();
          }}
        />
      </div>
    ) : (
      <p className="studio-task__pending">
        {session.liveFailed
          ? 'The live revision couldn\u2019t be read, so there\u2019s no text to edit as file yet.'
          : 'Nothing is live yet, so there\u2019s no text to edit as file.'}
      </p>
    )
  ) : checksOpen ? (
    <ChecksPanel
      draft={session.draft}
      fileName={fileName}
      onFix={(view) => fixInContent(view)}
      onClose={closeChecks}
    />
  ) : section === 'history' ? (
    <section className="studio-dock-shell__section" aria-labelledby="studio-history-heading">
      <h2 id="studio-history-heading" className="studio-task__heading">
        History
      </h2>
      {ownerBackend ? (
        <HistoryTask
          backend={ownerBackend}
          session={session}
          canPublish={policy.allowed.includes('publish')}
          canRollback={policy.allowed.includes('rollback')}
          onMoved={() => load(ownerBackend)}
          catalog={appearance}
          held={lookHeld}
        />
      ) : (
        <p className="studio-task__pending">
          Publish history needs the owner&apos;s store, which this Studio doesn&apos;t have.
        </p>
      )}
    </section>
  ) : null;

  const notices =
    ready && (session.orphan || (session.conflict && session.local) || session.error) ? (
      <>
        {session.orphan ? (
          <OrphanPanel
            orphan={session.orphan}
            canAdopt={session.local !== null}
            onAdopt={adoptOrphan}
            onDrop={dropOrphan}
          />
        ) : null}
        {session.conflict && session.local ? (
          <ConflictPanel
            theirs={session.conflict}
            fileName={fileName}
            saving={session.saving}
            onKeepMine={keepMine}
            onTakeTheirs={() => dispatch({ type: 'take-theirs' })}
          />
        ) : null}
        {session.error ? (
          <p className="studio-alert" role="alert">
            {session.error}
          </p>
        ) : null}
      </>
    ) : null;

  const publish = (
    <PublishButton
      count={session.draft ? draftFindings(session.draft).length : 0}
      blocking={session.draft ? blockingCount(session.draft) : 0}
      onOpen={() => {
        // A Look change waiting or saving goes now; the dialog holds Publish until it lands.
        setPublishing(true);
        void autosave.current?.flush();
      }}
      disabledReason={mayPublish ? null : "This session can't publish."}
    />
  );

  const saveIndicator =
    session.draft || saveState.kind !== 'idle' ? (
      <SaveStateIndicator
        state={shownSave}
        // A conflict isn't mended by Retry: its panel is how.
        {...(conflictHeld ? {} : { onRetry: () => autosave.current?.retry() })}
      />
    ) : null;
  const { canUndo, canRedo } = timeline;
  // A save that failed stays in the phone's bar while the failure holds (M13), not under More.
  const saveFailed = shownSave.kind === 'failed';
  // What the phone's bar has no room for, first in More.
  const phoneItems: MoreItem[] = phone
    ? [
        ...(saveIndicator && !saveFailed
          ? [{ id: 'save', label: 'Save state', content: saveIndicator }]
          : []),
        { id: 'undo', label: 'Undo', disabled: !canUndo, onSelect: timeline.undo },
        { id: 'redo', label: 'Redo', disabled: !canRedo, onSelect: timeline.redo },
        ...(shown
          ? [
              {
                id: 'widths',
                label: 'Device width',
                content: <DeviceWidths value={shown.viewportId} onChange={shown.setViewportId} />,
              },
              // The frame's own Page switch is over it on a desktop; a phone's is here.
              { id: 'page', label: 'Page', content: pages },
            ]
          : []),
      ]
    : [];
  const signOutItem: MoreItem[] = phone
    ? [{ id: 'sign-out', label: 'Sign out', content: signOut }]
    : [];
  // Edit as file (§5.4.1): Content's documents as text, full width.
  const editAsFile: MoreItem = {
    id: 'file',
    label: 'Edit as file',
    onSelect: () => goToFragment(contentFragment({ kind: 'file' })),
  };
  const moreItems: MoreItem[] = shown
    ? [
        {
          id: 'motion',
          label: 'Reduced motion',
          ...(shown.systemReduces ? { note: 'Your system asks for it.' } : {}),
          pressed: shown.systemReduces || shown.motion === 'reduce',
          onSelect: () => {
            if (!shown.systemReduces)
              shown.setMotion(shown.motion === 'reduce' ? 'system' : 'reduce');
          },
        },
        {
          id: 'full-window',
          label: 'Open full window',
          content: (
            <a className="studio-menu__item" href="/studio/preview" target="_blank" rel="noopener">
              Open full window
            </a>
          ),
        },
        editAsFile,
        { id: 'checks', label: 'Checks', onSelect: openChecks },
        { id: 'visitors', label: 'Visitors can change', onSelect: () => setVisitorsOpen(true) },
      ]
    : [editAsFile, { id: 'checks', label: 'Checks', onSelect: openChecks }];

  const onLook = ready && shown !== null && section === 'look' && !checksOpen;
  // Roll (§5.3.3): a new whole look, the locked settings kept, said, saved, and one Undo.
  const rollHeld = locks.size >= 5 ? 'Everything is locked.' : null;
  const rollNow = () => {
    if (!shown) return;
    const next = rollLook(appearance, shown.state.selection, locks);
    if (!next) {
      setNotice('No other look fits your locks.');
      return;
    }
    shown.change({ ...shown.state, selection: next }, null);
    shown.say(`Rolled: ${rolledLine(appearance, next)}.`);
  };
  const dock = onLook ? (
    <Dock
      catalog={appearance}
      selection={shown.state.selection}
      locks={locks}
      onLock={lockSetting}
      open={tray}
      onOpen={setTray}
      roll={{ onRoll: rollNow, disabledReason: rollHeld }}
      disabled={!editable}
      compact={phone}
    />
  ) : null;
  const trayAxis = onLook && tray !== null && tray !== 'looks' ? tray : null;
  const looksTray =
    onLook && tray === 'looks' && shown ? (
      <LooksTray
        catalog={appearance}
        selection={shown.state.selection}
        locks={locks}
        disabled={!editable}
        onApply={(next, name) => {
          shown.change({ ...shown.state, selection: next }, null);
          shown.say(`${name} applied.`);
        }}
        onRoll={rollNow}
        rollDisabledReason={rollHeld}
        onClose={() => setTray(null)}
      />
    ) : null;
  const trayElement =
    trayAxis && shown ? (
      <Tray
        axis={trayAxis}
        catalog={appearance}
        value={shown.state.selection[trayAxis]}
        selection={shown.state.selection}
        disabled={!editable}
        onPick={(value) =>
          shown.change(
            { ...shown.state, selection: { ...shown.state.selection, [trayAxis]: value } },
            trayAxis,
          )
        }
        onIntent={shown.point(trayAxis)}
        onClose={() => setTray(null)}
        {...(trayAxis === 'variant' && shown.canCompare
          ? {
              onCompare: () => {
                setTray(null);
                shown.startCompare('grid', 'variant');
              },
            }
          : {})}
      />
    ) : null;

  return (
    <StudioLayout
      topBar={
        <TopBar
          brand={<StudioMark tag={siteName(host, session.draft ?? live) || undefined} site />}
          section={section}
          history={{
            undo: timeline.undo,
            redo: timeline.redo,
            canUndo,
            canRedo,
            shortcut: shown?.shortcut ?? 'Ctrl+Z',
          }}
          widths={
            shown ? <DeviceWidths value={shown.viewportId} onChange={shown.setViewportId} /> : null
          }
          save={saveIndicator}
          keepSave={phone && saveFailed}
          publish={publish}
          more={<MoreMenu items={[...phoneItems, ...moreItems, ...signOutItem]} />}
          compact={phone}
          signOut={signOut}
        />
      }
      // Shown once: while the notices hold the failure's own alert box, the status region still
      // announces Not saved, for a reader alone, and draws no toast over the box saying it again.
      status={{ polite: notice, assertive: alertShown, quiet: Boolean(session.error) }}
      noScript={NO_SCRIPT}
      notices={notices}
      panel={panel}
      panelLabel={
        !ready
          ? undefined
          : fileOpen
            ? 'Edit as file'
            : checksOpen
              ? 'Checks'
              : section === 'history'
                ? 'History'
                : undefined
      }
      stage={stage}
      stageHidden={!ready || section === 'history' || checksOpen || fileOpen}
      drawer={drawer}
      dock={dock}
      tray={trayElement ?? looksTray}
      dialogs={
        <>
          {ready && shown ? (
            <VisitorsPanel
              open={visitorsOpen}
              controls={shown.state.controls}
              disabled={!editable}
              onChange={(axis, control) =>
                shown.change(
                  { ...shown.state, controls: { ...shown.state.controls, [axis]: control } },
                  null,
                )
              }
              onClose={() => setVisitorsOpen(false)}
            />
          ) : null}
          {ready && mayPublish && ownerBackend ? (
            <PublishDialog
              open={publishing}
              backend={ownerBackend}
              session={session}
              catalog={appearance}
              onClose={() => setPublishing(false)}
              onMoved={async (report) => {
                setNotice(report);
                await load(ownerBackend);
              }}
              blockingFirst
              onSeeAllChecks={openChecks}
              held={lookHeld}
            />
          ) : null}
        </>
      }
    />
  );
}
