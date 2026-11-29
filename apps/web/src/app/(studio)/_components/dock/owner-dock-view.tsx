'use client';

import dynamic from 'next/dynamic';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CatalogAxis, SiteEdit } from '~/lib/studio/appearance';
import {
  createAutosave,
  saveStateWords,
  type Autosave,
  type SaveState,
} from '~/lib/studio/autosave';
import { isOwnerBackend } from '~/lib/studio/backend';
import { fileNameOf, namesIn } from '~/lib/studio/documents';
import { blockingCount, draftFindings } from '~/lib/studio/publication';
import { readLocks, writeLocks } from '~/lib/studio/locks';
import { rollLook, rolledLine } from '~/lib/studio/roll';
import { sectionFor } from '~/lib/studio/sections';
import { siteName } from '~/lib/studio/site-name';
import type { FramePage } from '~/lib/studio/pages';
import { ContentEditor } from '../fields/content-editor';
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
// state, the same session, journal, backend and Sign out as the classic view, and the Look's
// state from useLookState, the same picks, undo and frame. The section follows the URL as the
// classic tasks do (useOwnerStudio's task: #look is Appearance's), so a task link from before
// v1.1 lands where it means.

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
    findings,
    canWrite,
    live,
    loadFailed,
    ready,
    failedToLoad,
    dirty,
    reload,
    retry,
    load,
    start,
    keepMine,
    go,
    requestSignOut,
    cancelSignOut,
    adoptOrphan,
    dropOrphan,
    edit,
    retryLoad,
    showProblemsInContent,
    saveLook,
    ownSave,
  } = studio;
  // The section follows the task: #validation, Validation's from before, is Look with Checks open.
  const { section, open } = sectionFor(task, null);
  const checksOpen = open === 'checks';
  const openChecks = () => {
    window.location.hash = 'validation';
  };
  const closeChecks = () => {
    window.location.hash = 'look';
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
  // A phone's bar (§5.1): the mark, the sections, Publish and More, the rest moved into More.
  const phone = useMatchesMedia(PHONE_STUDIO);
  // Autosave (§5.4.4): every committed change saves the draft, the Look's picks and the text in
  // one write, coalesced, one at a time. Its run reads the newest edits and save when it starts.
  const [saveState, setSaveState] = useState<SaveState>({ kind: 'idle' });
  const [alert, setAlert] = useState('');
  const latestEdits = useRef<SiteEdit[]>([]);
  const latestSave = useRef(saveLook);
  useLayoutEffect(() => {
    latestEdits.current = shown ? [...shown.edits] : [];
    latestSave.current = saveLook;
  });
  // Made once the page runs, so only events and effects reach it, never a render.
  const autosave = useRef<Autosave | null>(null);
  useEffect(() => {
    const created = createAutosave({
      run: () => latestSave.current(latestEdits.current),
      onState: (next) => {
        // A run with nothing to write leaves a failure showing: what failed is still unsaved.
        setSaveState((now) => (next.kind === 'idle' && now.kind === 'failed' ? now : next));
        // Each save said once, politely; a failure assertively, until a save goes through.
        const words = saveStateWords(next);
        if (next.kind === 'failed') setAlert(words.announce ?? '');
        if (next.kind === 'saved') {
          setAlert('');
          if (words.announce) setNotice(words.announce);
        }
      },
    });
    autosave.current = created;
    return () => {
      created.cancel();
      autosave.current = null;
    };
  }, [setNotice]);
  // A Look change, from a tray, Roll, Looks, Undo or Visitors, schedules a save.
  const editsKey = shown && shown.edits.length > 0 ? JSON.stringify(shown.edits) : '';
  useEffect(() => {
    if (editsKey !== '' && editable) autosave.current?.schedule('pick');
  }, [editsKey, editable]);
  const shownSave: SaveState =
    saveState.kind === 'idle' && session.draft
      ? { kind: 'saved', version: session.draft.version }
      : saveState;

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
  // Ctrl/Cmd+Z and Shift (or Ctrl+Y) step the Look's history, outside a field the browser undoes.
  const move = shown?.move;
  useEffect(() => {
    if (!move) return;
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
  }, [move]);
  const ownerBackend = backend && isOwnerBackend(backend) ? backend : null;
  const mayPublish = policy.allowed.includes('publish') && ownerBackend !== null;

  const signOut = (
    <SignOut
      canSignOut={canSignOut}
      state={signOutState}
      onSignOut={() => void (autosave.current?.flush() ?? Promise.resolve()).then(requestSignOut)}
      onChoose={(keep) => void go(keep)}
      onCancel={cancelSignOut}
    />
  );

  // What shows before the session is ready: loading, a part that didn't arrive, a draft that
  // didn't read, or the session ended. The same words and controls as the classic view.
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
      value={shown.pageKind}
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
        <div className="studio-dock-shell__room" data-fit-room>
          {shown.intent ? (
            // Over the frame's top, not announced: a hover preview is a glance.
            <p className="studio-split__intent studio-split__intent--over" aria-hidden="true">
              Previewing <b>{shown.nameOf(shown.intent.axis, shown.intent.value)}</b>. Click to keep
              it, or press Esc.
            </p>
          ) : null}
          <LookStage
            look={shown}
            catalog={appearance}
            csrfToken={csrfToken}
            preview={preview}
            showProblems={
              section === 'content'
                ? { run: () => findings.current?.show() }
                : session.draft
                  ? { run: showProblemsInContent, in: 'Content' }
                  : undefined
            }
          />
        </div>
      </div>
    ) : (
      <p className="studio-task__pending">This session can&apos;t preview the site.</p>
    );

  const drawer =
    ready && section === 'content' ? (
      session.draft && session.local ? (
        // A field's blur saves at once (§5.4.4).
        <div className="studio-drawer__fields" onBlur={() => void autosave.current?.flush()}>
          <ContentEditor
            documents={session.local}
            draft={session.draft}
            names={namesIn(session.local)}
            fileName={fileName}
            readOnly={!editable}
            dirty={dirty}
            saving={session.saving}
            onEdit={(name, sourceText) => {
              edit(name, sourceText);
              autosave.current?.schedule('text');
            }}
            onSave={() => void autosave.current?.flush()}
            saveInBar
            findings={findings}
          />
        </div>
      ) : (
        <div className="studio-task__empty">
          <p>
            There is no working draft yet. Start one from the live revision to edit the portfolio
            and site documents.
          </p>
          {canWrite ? (
            <button
              type="button"
              className="studio-button"
              aria-disabled={session.saving ? true : undefined}
              onClick={() => void start()}
            >
              Start a draft
            </button>
          ) : null}
        </div>
      )
    ) : null;

  const panel = !ready ? (
    waiting
  ) : checksOpen ? (
    <ChecksPanel
      draft={session.draft}
      fileName={fileName}
      onFix={() => showProblemsInContent()}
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
      onOpen={() => setPublishing(true)}
      disabledReason={mayPublish ? null : "This session can't publish."}
    />
  );

  const saveIndicator =
    session.draft || saveState.kind !== 'idle' ? (
      <SaveStateIndicator state={shownSave} onRetry={() => autosave.current?.retry()} />
    ) : null;
  const canUndo = (shown?.history?.past.length ?? 0) > 0;
  const canRedo = (shown?.history?.future.length ?? 0) > 0;
  // What the phone's bar has no room for, first in More.
  const phoneItems: MoreItem[] = phone
    ? [
        ...(saveIndicator ? [{ id: 'save', label: 'Save state', content: saveIndicator }] : []),
        { id: 'undo', label: 'Undo', disabled: !canUndo, onSelect: () => shown?.move('undo') },
        { id: 'redo', label: 'Redo', disabled: !canRedo, onSelect: () => shown?.move('redo') },
        ...(shown
          ? [
              {
                id: 'widths',
                label: 'Device width',
                content: <DeviceWidths value={shown.viewportId} onChange={shown.setViewportId} />,
              },
            ]
          : []),
      ]
    : [];
  const signOutItem: MoreItem[] = phone
    ? [{ id: 'sign-out', label: 'Sign out', content: signOut }]
    : [];
  const moreItems: MoreItem[] = shown
    ? [
        {
          id: 'motion',
          label: shown.systemReduces
            ? 'Reduced motion (your system asks for it)'
            : 'Reduced motion',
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
        { id: 'page', label: 'Page', content: pages },
        { id: 'checks', label: 'Checks', onSelect: openChecks },
        { id: 'visitors', label: 'Visitors can change', onSelect: () => setVisitorsOpen(true) },
      ]
    : [{ id: 'checks', label: 'Checks', onSelect: openChecks }];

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
    <>
      <StudioLayout
        topBar={
          <TopBar
            brand={<StudioMark tag={siteName(host, session.draft ?? live) || undefined} site />}
            section={section}
            history={{
              undo: () => shown?.move('undo'),
              redo: () => shown?.move('redo'),
              canUndo,
              canRedo,
              shortcut: shown?.shortcut ?? 'Ctrl+Z',
            }}
            widths={
              shown ? (
                <DeviceWidths value={shown.viewportId} onChange={shown.setViewportId} />
              ) : null
            }
            save={saveIndicator}
            publish={publish}
            more={<MoreMenu items={[...phoneItems, ...moreItems, ...signOutItem]} />}
            compact={phone}
            signOut={signOut}
          />
        }
        status={{ polite: notice, assertive: alert }}
        noScript={NO_SCRIPT}
        notices={notices}
        panel={panel}
        stage={stage}
        stageHidden={!ready || section === 'history' || checksOpen}
        drawer={drawer}
        dock={dock}
        tray={trayElement ?? looksTray}
      />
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
        />
      ) : null}
    </>
  );
}
