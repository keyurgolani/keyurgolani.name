'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { flushSync } from 'react-dom';
import {
  isOwnerBackend,
  type RevisionDetail,
  type StudioBackend,
  type StudioPolicy,
} from '~/lib/studio/backend';
import {
  draftSession,
  expectedVersion,
  INITIAL_SESSION,
  isDirty,
  startedOver,
  type DraftSession,
} from '~/lib/studio/draft-session';
import {
  clearJournal,
  dropsOnWrite,
  entryFor,
  JOURNAL_MAX_ENTRIES,
  newTabId,
  pruneJournal,
  readJournal,
  removeEntry,
  tabId,
  writeEntry,
  type JournalEntry,
} from '~/lib/studio/journal';
import { journalStorage, type PendingDiscard } from '~/lib/studio/discard-marker';
import { pageCacheHandlers, restoredMayKeep } from '~/lib/studio/page-cache';
import { claimTab, mayRestore, openTabs } from '~/lib/studio/tab-presence';
import { endSession, NEUTRAL_TITLE, signOutListener } from '~/lib/studio/session-end';
import { loadOwnerBackend } from '~/lib/studio/load-backend';
import {
  LAST_TASK_KEY,
  landingTask,
  tasksFor,
  type StudioTask,
  type TaskId,
} from '~/lib/studio/tasks';
import { AUTH_REQUIRED, onSignedOut, SIGNED_OUT_LOCATION, studioFetch } from '~/lib/studio-fetch';
import { signedOutLocation, signOutWith } from '~/lib/studio/sign-out';
import { appearanceOf, type AppearanceCatalog, type SiteEdit } from '~/lib/studio/appearance';
import { foldAppearance } from '~/lib/studio/fold-appearance';
import type { SaveResult } from '~/lib/studio/autosave';
import type { DocumentName, SourceDocuments } from '~/lib/studio/documents';
import type { DrawerHandle } from '../dock/content-drawer';
import type { ContentShape } from '~/lib/studio/content-shape';
import type { FindingView } from '~/lib/studio/findings';
import { SIGN_OUT_IDLE, type SignOutState } from './sign-out';
import type { PreviewSetup } from './use-look-state';
import { STUDIO_LOAD_TIMEOUT_MS } from '../load/late-alert';
import { useStudioMounted } from '../load/load-boundary';
import {
  forgetOwnSignOut,
  OWN_SIGN_OUT_ASK_MS,
  ownSignOutPost,
  ownSignOutPosted,
  ownSignOutWaitMs,
  type OwnSignOutPost,
} from '../own-sign-out';

// Owner Studio's state and actions (#8), lifted out of StudioShell so more than one view can
// render them (Studio v1.1): the draft session over #3's one working draft, the local journal
// and the conflict path, the backend its policy picks, and Sign out. It runs only inside
// /studio's page, after requireOwnerPage let it, so nothing here, the journal included, runs
// before authentication. It reaches storage only through the StudioBackend its policy picks: the
// owner adapter, loaded only under owner. Signing out is the one exception (row 88): it sends
// auth.logout itself through lib/studio/sign-out.ts, which the adapter uses too, so Sign out works
// from the moment the shell hydrates, whether or not the adapter's chunk comes.

/**
 * How long the owner adapter's chunk may take before Studio says it couldn't
 * load. One that arrives later still loads Studio, and the message goes.
 */
const BACKEND_TIMEOUT_MS = STUDIO_LOAD_TIMEOUT_MS;

/** How long typing pauses before the journal takes the editor's text. */
const JOURNAL_PAUSE_MS = 300;

/**
 * The task the URL names: its fragment, as the task links set it, else a
 * `task` query, which a link from outside Studio, or #11's quality cells,
 * can carry, since a server never sees a fragment. With neither, the last
 * task this tab used, else Appearance (OWN-3), and the one it lands on is
 * kept as this tab's last.
 */
function taskFromHash(tasks: readonly StudioTask[]): TaskId {
  if (typeof window === 'undefined') return landingTask(tasks, '', null);
  const raw =
    window.location.hash.slice(1) ||
    (new URLSearchParams(window.location.search).get('task') ?? '');
  // Studio v1.1's Look is the Appearance task's; Content and History keep their task names.
  const named = raw === 'look' ? 'appearance' : raw.split('/')[0]!;
  const own = tabStorage();
  let kept: string | null = null;
  try {
    kept = own?.getItem(LAST_TASK_KEY) ?? null;
  } catch {
    // Storage that can't be reached keeps no last task.
  }
  const task = landingTask(tasks, named, kept);
  try {
    own?.setItem(LAST_TASK_KEY, task);
  } catch {
    // Storage that can't be reached keeps the task for this page only.
  }
  return task;
}

/** The discard this page found owed as it rendered (row 88c-RC2), set once, before any journal read. */
let pagePending: PendingDiscard | null = null;

/** The browser's localStorage, or null where it can't be reached. */
function storage(): Storage | null {
  // Every journal read goes through here, so a pending discard (a Sign out without JavaScript that
  // chose to discard) prunes what was saved before it, once, before any draft is restored (row
  // 88c-RC2).
  try {
    return journalStorage(window, pagePending);
  } catch {
    return null;
  }
}

/** This tab's sessionStorage, or null where it can't be reached. */
function tabStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

const noChange = () => () => {};

/** How a save says what it did: autosave's are quiet, since its save state says it (Studio v1.1). */
interface SaveOptions {
  readonly quiet?: boolean;
}

export interface StudioShellProps {
  csrfToken: string;
  policy: StudioPolicy;
  /** What the Appearance workspace may offer, from this build's registry. */
  appearance: AppearanceCatalog;
  /** The preview's sandbox, origin, and override options, or null when the session can't preview. */
  preview: PreviewSetup | null;
  /** The discard /studio found owed as it rendered (row 88c-RC2), or null. */
  pendingDiscard?: PendingDiscard | null;
  /** The content schema as Studio reads it (Studio v1.1, §5.4.5), for the list editors. */
  content: ContentShape;
}

/** Owner Studio's state and actions, under the names StudioShell gave them. */
export function useOwnerStudio({
  csrfToken,
  policy,
  appearance,
  preview,
  pendingDiscard = null,
  content,
}: StudioShellProps) {
  // Before any effect reads the journal: the first render sets what storage() applies.
  useState(() => {
    pagePending = pendingDiscard;
  });
  // The page's load boundary hears that the shell arrived (row 88c).
  useStudioMounted();
  const tasks = useMemo(() => tasksFor(policy.allowed), [policy.allowed]);
  // Where a page lands before its script reads the URL (OWN-3): Appearance, Studio v1.1's Look.
  const [task, setTask] = useState<TaskId>(() => landingTask(tasks, '', null));
  const [session, dispatch] = useReducer(draftSession, INITIAL_SESSION);
  const [backend, setBackend] = useState<StudioBackend | null>(null);
  // The owner adapter's chunk didn't arrive: Studio can't reach its store.
  const [backendFailed, setBackendFailed] = useState(false);
  const reload = useRef<HTMLButtonElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  // The journal write waiting for a pause in typing, which a page going into the cache cancels.
  const journalTimer = useRef<number | null>(null);
  // Demo Studio has its own shell (#9), so this one loads only the owner adapter.
  const unavailable = policy.profile !== 'owner';
  // False while a back-forward cache restore re-checks the session: nothing shows until it does.
  const [verified, setVerified] = useState(true);
  const [notice, setNotice] = useState('');
  // Set once this tab's own sign-out succeeds, so a late 401 doesn't send it to "session ended".
  const signingOut = useRef(false);
  // From the moment a sign-out starts until it fails: no first load starts, and a load's late
  // answer is dropped before it shows anything (row 88). One dropped runs again if it fails.
  const leaving = useRef(false);
  const dropped = useRef(false);
  // What Sign out shows, held here so the header's and the workspace's are one control (row 88).
  const [signOutState, setSignOutState] = useState<SignOutState>(SIGN_OUT_IDLE);
  const signOutBusy = useRef(false);
  // Sign out takes a click once the shell has hydrated, and never waits on anything else: not
  // the adapter, the draft, or `ready` (row 88). False in the server's markup.
  const canSignOut = useSyncExternalStore(
    noChange,
    () => true,
    () => false,
  );
  // Whether the workspace's publish confirmation is open (P1-9).
  const [publishing, setPublishing] = useState(false);
  // The draft versions this tab's own saves made, by `draftId:version`: the look alone, or text
  // too (Studio v1.1's autosave carries the Look's history and the frame over them).
  const [ownSaves, setOwnSaves] = useState<ReadonlyMap<string, 'look' | 'text'>>(() => new Map());
  // The site Studio edits, as the workspace's top bar tags its name: empty on the server.
  const host = useSyncExternalStore(
    noChange,
    () => window.location.hostname,
    () => '',
  );
  const latest = useRef<DraftSession>(session);
  // The backend this render has, for a sign-out that fails after a load it dropped.
  const latestBackend = useRef<StudioBackend | null>(null);
  // This tab's id in the journal, and when the editor's text last changed.
  const tab = useRef<string | null>(null);
  // Settles once this tab holds its id's lock, which a load waits for.
  const claimed = useRef<Promise<void>>(Promise.resolve());
  const editedAt = useRef<number | null>(null);
  // Content's drawer, which a blocked preview's Show the problems and a check's Fix open.
  const drawer = useRef<DrawerHandle | null>(null);
  // What Look's Show the problems in Content, or a check's Fix, asked for: once the task is
  // Content, the drawer shows it, or Checks does when no entry holds it.
  const showOnContent = useRef<'problems' | FindingView | null>(null);
  // Before any other effect reads it: the session this render shows.
  useLayoutEffect(() => {
    latest.current = session;
    latestBackend.current = backend;
  });
  // Before the shell loads anything: what may not stay in the journal goes.
  useLayoutEffect(() => {
    const own = tabStorage();
    tab.current = tabId(own);
    // A duplicated tab starts with a copy of its original's id: it takes one of its own.
    claimed.current = claimTab(tab.current, () => newTabId(own)).then((id) => {
      tab.current = id;
    });
    const store = storage();
    if (store) pruneJournal(store, Date.now());
  }, []);
  const canWrite = policy.allowed.includes('draft.write');
  // The live revision the Appearance task starts from while there's no draft, read and never written.
  const [liveRevision, setLiveRevision] = useState<{
    readonly id: string;
    readonly detail: RevisionDetail | null;
  } | null>(null);

  // The owner adapter, loaded only when the policy says the profile is owner.
  // When its chunk doesn't arrive, refused or past BACKEND_TIMEOUT_MS, Studio
  // says it couldn't load, rather than loading forever.
  useEffect(() => {
    let cancelled = false;
    if (unavailable) return;
    const failed = () => {
      if (!cancelled) setBackendFailed(true);
    };
    const timer = window.setTimeout(failed, BACKEND_TIMEOUT_MS);
    loadOwnerBackend().then(
      ({ ownerBackend }) => {
        window.clearTimeout(timer);
        if (!cancelled) setBackend(ownerBackend(studioFetch, csrfToken));
      },
      () => {
        window.clearTimeout(timer);
        failed();
      },
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [unavailable, csrfToken]);

  /**
   * Writes this tab's unsaved text to the journal, dated by its last edit,
   * or removes this tab's entry once nothing is unsaved. Another tab's entry
   * stays as it is.
   */
  const flush = useCallback(() => {
    const current = latest.current;
    const store = storage();
    const own = tab.current;
    if (!store || !own || current.phase !== 'ready') return;
    // This tab's own entry for another draft stays until the owner takes it or lets it go.
    if (current.orphan?.tabId === own) return;
    const now = Date.now();
    if (current.local && current.draft && isDirty(current)) {
      const entry: JournalEntry = {
        tabId: own,
        draftId: current.draft.draftId,
        baseVersion: current.draft.version,
        documents: current.local,
        savedAt: editedAt.current ?? now,
      };
      // Past the cap, the oldest tab's text goes: say so, rather than let it go unseen.
      const dropped = dropsOnWrite(store, entry, now).length;
      writeEntry(store, entry, now);
      if (dropped > 0) {
        setNotice(
          `This browser keeps unsaved text for at most ${JOURNAL_MAX_ENTRIES} Studio tabs, so the oldest ${dropped === 1 ? "tab's was" : `${dropped} tabs' were`} let go.`,
        );
      }
    } else if (current.draft) {
      removeEntry(store, own, now);
    }
  }, []);

  /** Drops every tab's unsaved text and this page's, as a discard at sign-out does. */
  const discard = useCallback(() => {
    const store = storage();
    if (store) clearJournal(store);
    dispatch({ type: 'expired' });
  }, []);

  const end = useCallback(
    (why: 'session_ended' | 'signed_out', { keep = true }: { keep?: boolean } = {}) =>
      endSession(
        {
          // Text the owner let go elsewhere stays gone: nothing writes it back.
          flush: keep ? flush : () => {},
          drop: () => dispatch({ type: 'expired' }),
          setTitle: (title) => {
            document.title = title;
          },
          here: () => `${window.location.pathname}${window.location.search}${window.location.hash}`,
          navigate: (location) => window.location.assign(location),
        },
        why,
      ),
    [flush],
  );

  const load = useCallback(async (from: StudioBackend) => {
    // A page signing out reads nothing more of the session, and shows nothing it reads late.
    const leavingNow = () => {
      if (leaving.current) dropped.current = true;
      return leaving.current;
    };
    if (leavingNow()) return;
    dropped.current = false;
    const [draft, live] = await Promise.all([from.workingDraft(), from.live(), claimed.current]);
    if (leavingNow()) return;
    if (draft.kind === 'signed-out' || live.kind === 'signed-out') return;
    if (draft.kind === 'failed') {
      dispatch({ type: 'failed', error: draft.message });
      return;
    }
    const store = storage();
    const own = tab.current ?? '';
    // Another tab's entry only once that tab is gone: an open one still holds its text.
    const open = await openTabs();
    if (leavingNow()) return;
    const now = Date.now();
    const restorable = store
      ? readJournal(store, now).filter((entry) => mayRestore(entry.tabId, own, open))
      : [];
    const found = entryFor(restorable, own, draft.value?.draftId ?? null);
    // Text another tab left for the working draft, as a closed tab leaves it, becomes this tab's.
    if (store && found && found.tabId !== own && found.draftId === draft.value?.draftId) {
      writeEntry(store, { ...found, tabId: own }, now);
      removeEntry(store, found.tabId, now);
    }
    editedAt.current = found?.savedAt ?? null;
    // With no draft, the live revision's documents are the text to edit: the first edit
    // starts the draft with it (Studio v1.1, §5.4.4).
    let liveDocuments: SourceDocuments | null = null;
    const liveRevisionId = live.kind === 'read' ? live.value.liveRevisionId : null;
    // A read that failed isn't nothing live (the review's M10): Content says so, with Try again.
    let liveFailed = draft.value === null && live.kind === 'failed';
    if (draft.value === null && liveRevisionId && isOwnerBackend(from)) {
      const revision = await from.revision(liveRevisionId);
      if (leavingNow()) return;
      if (revision.kind === 'failed') liveFailed = true;
      if (revision.kind === 'read' && revision.value) {
        const { portfolio, site, media } = revision.value.documents;
        const own = (document: { format: 'yaml' | 'json'; sourceText: string }) => ({
          format: document.format,
          sourceText: document.sourceText,
        });
        liveDocuments = {
          portfolio: own(portfolio),
          site: own(site),
          ...(media ? { media: own(media) } : {}),
        };
      }
    }
    dispatch({
      type: 'loaded',
      draft: draft.value,
      live: live.kind === 'read' ? live.value : null,
      journal: found,
      liveDocuments,
      liveFrom: liveDocuments ? liveRevisionId : null,
      liveFailed,
    });
  }, []);

  useEffect(() => {
    if (backend) void load(backend);
  }, [backend, load]);

  // The journal follows the editor: each pause in typing, and every save.
  // Leaving the page, or the session ending, writes it at once.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      journalTimer.current = null;
      flush();
    }, JOURNAL_PAUSE_MS);
    journalTimer.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (journalTimer.current === timer) journalTimer.current = null;
    };
  }, [session.local, session.draft, session.conflict, session.orphan, flush]);

  // A 401 anywhere, or another tab's sign-out: keep the journal, then leave,
  // unless the owner chose to discard it there, when this tab drops its text too.
  useEffect(() => {
    // This tab's own sign-out is on its way to sign-in, as signed out: the shell's, once it
    // succeeded, or the native post, from a click before the shell could take it (row 88c-RC2),
    // which leaves the page here until its answer lands, with its script running.
    const ownSignOut = () => signingOut.current || ownSignOutPosted(window);
    // The native post's answer may never take the page away: the page's window.stop(), the
    // reader's Stop or Esc, or an answer that's lost, leave it here with every 401 held. So the post
    // counts for OWN_SIGN_OUT_WAIT_MS from the submit (own-sign-out.ts), and the page leaves as
    // signed out on the server's word alone: a 401, heard while the post counted or in answer to
    // auth.session, which a page still here then asks once. It goes where the post would have: to
    // sign-in as signed out, the journal kept or, on the form's discard, dropped, as the shell's own
    // Sign out leaves. Anything else, a 200, a failure or no answer within OWN_SIGN_OUT_ASK_MS, and
    // as far as the page can tell the post never signed out: it forgets the post and drops nothing,
    // even for a discard, and a 401 or another tab's sign-out means what it says again.
    let live = true;
    // A 401 while the native post counts: the server's word that the session is over.
    let unauthorized = false;
    const leaveAsPosted = (choice: OwnSignOutPost['choice']) => {
      signingOut.current = true;
      leaving.current = true;
      if (choice === 'discard') discard();
      else {
        flush();
        dispatch({ type: 'expired' });
      }
      document.title = NEUTRAL_TITLE;
      window.location.assign(SIGNED_OUT_LOCATION);
    };
    // Nothing to settle once the page leaves another way, or forgets the post on a restore.
    const unsettled = () =>
      live && !leaving.current && !signingOut.current && ownSignOutPosted(window);
    const post = ownSignOutPost(window);
    let bound: number | null = null;
    // The page's last word on its post: signed out on a 401, else the post forgotten.
    const settle = () => {
      if (bound !== null) window.clearTimeout(bound);
      bound = null;
      if (!post || !unsettled()) return;
      if (unauthorized) leaveAsPosted(post.choice);
      else forgetOwnSignOut(window);
    };
    const waiting =
      post && backend
        ? window.setTimeout(
            () => {
              if (!unsettled()) return;
              if (unauthorized) {
                settle();
                return;
              }
              // Its 401 comes through studioFetch's AUTH_REQUIRED, before the answer settles it.
              bound = window.setTimeout(settle, OWN_SIGN_OUT_ASK_MS);
              void backend.session().then(settle);
            },
            ownSignOutWaitMs(post.at, performance.now()),
          )
        : null;
    const required = (event: Event) => {
      event.preventDefault();
      // A 401 that comes after it, such as the preview's grant going as the page hides, or the
      // first reads of a shell that hydrated while the native post was on its way, says nothing
      // new, and going to sign-in from here would abort the post's own way there.
      if (ownSignOut()) {
        unauthorized = true;
        return;
      }
      end('session_ended');
    };
    window.addEventListener(AUTH_REQUIRED, required);
    // Another tab's choice wins over a plain sign-out it sent first, as its preview's grant
    // ending does, so a discard is never undone by this tab writing its text back.
    const signedOut = signOutListener({
      discard: () => {
        discard();
        document.title = NEUTRAL_TITLE;
        window.location.assign(SIGNED_OUT_LOCATION);
      },
      keep: () => end('signed_out'),
      wait: (run, ms) => {
        const timer = window.setTimeout(run, ms);
        return () => window.clearTimeout(timer);
      },
    });
    // A tab whose own sign-out is on its way hears a discard alone: a plain or keep message would
    // only send it to sign-in again, with returnTo (row 88, F4). A discard still drops its text.
    const unsubscribe = onSignedOut((choice) => {
      if (ownSignOut() && choice !== 'discard') return;
      signedOut.heard(choice);
    });
    // Into the back-forward cache, the page hides before it's frozen, and a
    // restore shows nothing until the session checks out.
    const { pagehide, pageshow } = pageCacheHandlers({
      flush,
      cancelPending: () => {
        if (journalTimer.current !== null) window.clearTimeout(journalTimer.current);
        journalTimer.current = null;
      },
      hide: () => flushSync(() => setVerified(false)),
      recheck: () => {
        // A page back from the cache is no longer leaving: a 401 there means what it says, it
        // loads again, and Sign out starts over.
        signingOut.current = false;
        forgetOwnSignOut(window);
        leaving.current = false;
        signOutBusy.current = false;
        setSignOutState(SIGN_OUT_IDLE);
        if (!backend) return;
        void backend.session().then((ok) => {
          if (ok) {
            setVerified(true);
            void load(backend);
          } else {
            // It may have missed a discard while cached: its text goes back only while its entry is there.
            const store = storage();
            const keep =
              store !== null && restoredMayKeep(readJournal(store, Date.now()), tab.current);
            end('session_ended', { keep });
          }
        });
      },
    });
    window.addEventListener('pagehide', pagehide);
    window.addEventListener('pageshow', pageshow);
    return () => {
      live = false;
      if (waiting !== null) window.clearTimeout(waiting);
      if (bound !== null) window.clearTimeout(bound);
      window.removeEventListener(AUTH_REQUIRED, required);
      unsubscribe();
      signedOut.stop();
      window.removeEventListener('pagehide', pagehide);
      window.removeEventListener('pageshow', pageshow);
    };
  }, [backend, discard, end, flush, load]);

  // The task follows the URL's fragment, so Back and a link both reach it.
  useEffect(() => {
    const follow = () => setTask(taskFromHash(tasks));
    follow();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [tasks]);

  // Studio couldn't load: its Reload control takes focus, so the keyboard is where the way out is.
  useEffect(() => {
    if (backendFailed && backend === null) reload.current?.focus();
  }, [backendFailed, backend]);

  // The store couldn't read the draft as Studio loaded: its Try again control takes focus.
  const loadFailed =
    !unavailable && verified && session.phase === 'loading' && session.error !== null;
  useEffect(() => {
    if (loadFailed) retry.current?.focus();
  }, [loadFailed]);

  // A failure state that gives way, as a late chunk arriving or a retry does, takes its focused
  // control with it: focus goes to the task area, not the page's body.
  const stuck = (backendFailed && backend === null) || loadFailed;
  const wasStuck = useRef(false);
  useEffect(() => {
    if (wasStuck.current && !stuck) {
      const focused = document.activeElement;
      if (focused === null || focused === document.body) {
        document.getElementById('studio-main')?.focus();
      }
    }
    wasStuck.current = stuck;
  }, [stuck]);

  const active = tasks.find((each) => each.id === task) ?? tasks[0];
  // Look or Checks asked for a finding: now that the task is Content, the drawer shows it.
  const activeId = active?.id;
  useEffect(() => {
    const asked = showOnContent.current;
    if (activeId !== 'content' || !asked) return;
    showOnContent.current = null;
    const handle = drawer.current;
    const shown = handle
      ? asked === 'problems'
        ? handle.showProblems()
        : handle.reveal(asked)
      : false;
    if (!shown) window.location.hash = 'validation';
  }, [activeId]);

  // Appearance with no draft yet works over the live revision (owner direction,
  // 2026-10-25): its documents are read once the task opens, and nothing is written.
  const liveId = session.live?.liveRevisionId ?? null;
  const wantsLive =
    active?.id === 'appearance' &&
    session.phase === 'ready' &&
    session.draft === null &&
    liveId !== null &&
    policy.allowed.includes('history.read');
  useEffect(() => {
    if (!wantsLive || !backend || !isOwnerBackend(backend) || liveId === null) return;
    if (liveRevision?.id === liveId) return;
    let cancelled = false;
    void backend.revision(liveId).then((found) => {
      if (cancelled) return;
      setLiveRevision({ id: liveId, detail: found.kind === 'read' ? found.value : null });
    });
    return () => {
      cancelled = true;
    };
  }, [wantsLive, backend, liveId, liveRevision]);
  const live: RevisionDetail | null | undefined =
    liveId === null || !policy.allowed.includes('history.read')
      ? null
      : liveRevision?.id === liveId
        ? liveRevision.detail
        : undefined;
  useEffect(() => {
    document.title =
      session.phase === 'expired' || !active ? NEUTRAL_TITLE : `${active.label}, ${NEUTRAL_TITLE}`;
  }, [active, session.phase]);

  /**
   * Saves the editor's text as a new draft version. `quiet`, as autosave asks (Studio v1.1,
   * §5.4.4), says nothing in the notice: autosave's own save state says what happened.
   */
  async function save(
    over?: number,
    documents?: DraftSession['local'],
    what = 'the draft',
    { quiet = false }: SaveOptions = {},
  ): Promise<SaveResult | null> {
    const current = latest.current;
    const version = over ?? expectedVersion(current);
    const sent = documents ?? current.local;
    // Keep my changes over a draft another tab started while this one had none: the draft met.
    const target = current.draft ?? (over !== undefined ? current.conflict : null);
    if (!backend || !target || !sent || version === null || current.saving) return null;
    dispatch({ type: 'save-started' });
    const result = await backend.saveDraft({
      draftId: target.draftId,
      expectedVersion: version,
      documents: sent,
    });
    switch (result.kind) {
      case 'saved':
        setOwnSaves((now) =>
          new Map(now).set(`${result.draft.draftId}:${result.draft.version}`, 'text'),
        );
        dispatch({ type: 'saved', draft: result.draft });
        if (!quiet) setNotice(`Saved ${what} as version ${result.draft.version}.`);
        return { ok: true, version: result.draft.version };
      case 'conflict':
        dispatch({ type: 'conflicted', theirs: result.theirs });
        if (!quiet)
          setNotice(
            `Not saved: version ${result.theirs.version} was saved first. Your changes are kept.`,
          );
        return {
          ok: false,
          reason: `version ${result.theirs.version} was saved first`,
          code: 'conflict',
        };
      case 'failed':
        dispatch({ type: 'failed', error: result.message });
        if (!quiet) setNotice(`Not saved. ${result.message}`);
        return { ok: false, reason: result.message, code: result.code };
      case 'signed-out':
        return { ok: false, reason: 'the session ended' };
    }
  }

  /** Applies the Appearance workspace's edits as a new draft version, through #4's applyEdits. */
  async function applyAppearance(
    edits: SiteEdit[],
    { quiet = false }: SaveOptions = {},
  ): Promise<SaveResult | null> {
    const current = latest.current;
    if (!backend || !current.draft || current.saving || isDirty(current) || edits.length === 0)
      return null;
    dispatch({ type: 'save-started' });
    const result = await backend.applyEdits({
      draftId: current.draft.draftId,
      expectedVersion: current.draft.version,
      edits,
    });
    if (result.kind === 'saved') {
      // Text typed in the meantime stays, and meets the applied version as a conflict.
      const typed = isDirty(latest.current);
      setOwnSaves((now) =>
        new Map(now).set(`${result.draft.draftId}:${result.draft.version}`, 'look'),
      );
      dispatch({ type: 'applied', draft: result.draft });
      if (!quiet)
        setNotice(
          typed
            ? `Applied the appearance as draft version ${result.draft.version}. Your changes since are kept.`
            : `Applied the appearance as draft version ${result.draft.version}.`,
        );
      return { ok: true, version: result.draft.version };
    }
    if (result.kind === 'conflict') {
      if (isDirty(latest.current)) {
        // Text typed in the meantime stays, against the newer version, as a stale save's does.
        dispatch({ type: 'conflicted', theirs: result.theirs });
        if (!quiet)
          setNotice(
            `Not applied: version ${result.theirs.version} was saved first. Your changes are kept.`,
          );
        return {
          ok: false,
          reason: `version ${result.theirs.version} was saved first`,
          code: 'conflict',
        };
      }
      if (!quiet)
        setNotice(`Not applied: version ${result.theirs.version} was saved first. It shows now.`);
      await load(backend);
      return {
        ok: false,
        reason: `version ${result.theirs.version} was saved first`,
        code: 'conflict',
      };
    }
    if (result.kind === 'failed') {
      dispatch({ type: 'failed', error: result.message });
      if (!quiet) setNotice(`Not applied. ${result.message}`);
      return { ok: false, reason: result.message, code: result.code };
    }
    return { ok: false, reason: 'the session ended' };
  }

  /**
   * Save draft from any task (OWN-5): the Appearance workspace's unsaved picks and the editor's
   * unsaved text in one write. With no text unsaved, the picks go through applyEdits as before.
   * With text too, the picks are made in the site document's text by the store's own applyEdits,
   * as the editor's own change, so a conflict keeps them with the text, and draft.save sends
   * every document with the version read: one write, one version check.
   */
  async function saveTogether(
    edits: SiteEdit[],
    options: SaveOptions = {},
  ): Promise<SaveResult | null> {
    const current = latest.current;
    if (!backend || !current.draft || !current.local || current.saving) return null;
    if (!isDirty(current)) return applyAppearance(edits, options);
    const folded = foldAppearance(current.local, edits);
    if (!folded.ok) {
      if (!options.quiet) setNotice(`Not saved. ${folded.message}`);
      return { ok: false, reason: folded.message };
    }
    if (edits.length === 0) return save(undefined, undefined, 'the draft', options);
    editedAt.current = Date.now();
    dispatch({ type: 'edited', name: 'site', sourceText: folded.documents.site.sourceText });
    return save(undefined, folded.documents, 'your changes and the appearance', options);
  }

  /**
   * The first Apply, with no draft yet: starts the working draft from the
   * live revision through draft.create, then applies `edits` over the
   * version it started at, as one action. Opening the task wrote nothing.
   */
  async function startAndApply(
    edits: SiteEdit[],
    { quiet = false }: SaveOptions = {},
  ): Promise<SaveResult | null> {
    const current = latest.current;
    if (!backend || current.draft || current.saving || edits.length === 0) return null;
    dispatch({ type: 'save-started' });
    const started = await backend.startDraft();
    if (started.kind === 'conflict') {
      // Another tab started one first: it shows now, and the choices go with this view.
      if (!quiet) setNotice('Not applied: a draft was started in another tab first. It shows now.');
      await load(backend);
      return { ok: false, reason: 'a draft was started in another tab first' };
    }
    if (started.kind === 'failed') {
      dispatch({ type: 'failed', error: started.message });
      if (!quiet) setNotice(`Not applied. ${started.message}`);
      return { ok: false, reason: started.message };
    }
    if (started.kind !== 'saved') return { ok: false, reason: 'the session ended' };
    const result = await backend.applyEdits({
      draftId: started.draft.draftId,
      expectedVersion: started.draft.version,
      edits,
    });
    if (result.kind === 'saved') {
      setOwnSaves((now) =>
        new Map(now).set(`${result.draft.draftId}:${result.draft.version}`, 'look'),
      );
      dispatch({ type: 'applied', draft: result.draft });
      if (!quiet)
        setNotice(
          `Started the draft and applied the appearance as version ${result.draft.version}.`,
        );
      return { ok: true, version: result.draft.version };
    }
    if (result.kind === 'conflict') {
      if (!quiet)
        setNotice(
          `Started the draft, but not applied: version ${result.theirs.version} was saved first. It shows now.`,
        );
      await load(backend);
      return {
        ok: false,
        reason: `version ${result.theirs.version} was saved first`,
        code: 'conflict',
      };
    }
    if (result.kind === 'failed') {
      dispatch({ type: 'saved', draft: started.draft });
      if (!quiet)
        setNotice(
          `Started the draft as version ${started.draft.version}, but the appearance wasn't applied. ${result.message}`,
        );
      return { ok: false, reason: result.message, code: result.code };
    }
    return { ok: false, reason: 'the session ended' };
  }

  /**
   * The first text edit, with no draft yet (Studio v1.1, §5.4.4): starts the working draft from
   * the live revision through draft.create, then saves the edited documents, the Look's edits
   * made in their text, over the version it started at, as startAndApply does for a pick. When
   * another tab started one first, nothing is written over it: this tab's text meets it as a
   * conflict, and the owner keeps one or the other.
   */
  async function startAndSave(edits: SiteEdit[]): Promise<SaveResult | null> {
    const current = latest.current;
    if (!backend || current.draft || current.saving || !current.local || !isDirty(current))
      return null;
    const folded =
      edits.length > 0
        ? foldAppearance(current.local, edits)
        : ({ ok: true, documents: current.local } as const);
    if (!folded.ok) return { ok: false, reason: folded.message };
    dispatch({ type: 'save-started' });
    const started = await backend.startDraft();
    if (started.kind === 'conflict') {
      const theirs = await backend.workingDraft();
      if (theirs.kind === 'read' && theirs.value) {
        const { draftId, version, documents } = theirs.value;
        dispatch({ type: 'conflicted', theirs: { draftId, version, documents } });
        return { ok: false, reason: `version ${version} was saved first` };
      }
      await load(backend);
      return { ok: false, reason: 'a draft was started in another tab first' };
    }
    if (started.kind === 'failed') {
      dispatch({ type: 'failed', error: started.message });
      return { ok: false, reason: started.message };
    }
    if (started.kind !== 'saved') return { ok: false, reason: 'the session ended' };
    // Another tab published or rolled back since this tab read the live text (the Phase 2
    // review's I4): the draft starts from what's live now, and this tab's text, edited from the
    // older revision, meets it as a conflict, nothing written over it.
    if (startedOver(current, started.draft)) {
      const { draftId, version, documents } = started.draft;
      dispatch({ type: 'saved', draft: started.draft });
      dispatch({ type: 'conflicted', theirs: { draftId, version, documents } });
      return { ok: false, reason: 'the live site changed since this tab read it' };
    }
    if (edits.length > 0) {
      editedAt.current = Date.now();
      dispatch({ type: 'edited', name: 'site', sourceText: folded.documents.site.sourceText });
    }
    const result = await backend.saveDraft({
      draftId: started.draft.draftId,
      expectedVersion: started.draft.version,
      documents: folded.documents,
    });
    switch (result.kind) {
      case 'saved':
        setOwnSaves((now) =>
          new Map(now)
            .set(`${started.draft.draftId}:${started.draft.version}`, 'text')
            .set(`${result.draft.draftId}:${result.draft.version}`, 'text'),
        );
        dispatch({ type: 'saved', draft: result.draft });
        return { ok: true, version: result.draft.version };
      case 'conflict':
        // Another tab saved over the draft as it started: the same conflict a save meets.
        dispatch({ type: 'saved', draft: started.draft });
        dispatch({ type: 'conflicted', theirs: result.theirs });
        return {
          ok: false,
          reason: `version ${result.theirs.version} was saved first`,
          code: 'conflict',
        };
      case 'failed':
        // The draft started; the text is still unsaved, and the next run saves it over it.
        dispatch({ type: 'saved', draft: started.draft });
        dispatch({ type: 'failed', error: result.message });
        return { ok: false, reason: result.message, code: result.code };
      case 'signed-out':
        return { ok: false, reason: 'the session ended' };
    }
  }

  /**
   * Autosave's one write (Studio v1.1, §5.4.4): the Look's edits and any unsaved text, over the
   * draft in one write, or the draft started from the live revision with them; null when there's
   * nothing to write. Quiet: autosave's save state says what happened.
   */
  async function saveLook(edits: SiteEdit[]): Promise<SaveResult | null> {
    if (latest.current.draft) return saveTogether(edits, { quiet: true });
    // The first edit: text (with any picks made in it) starts the draft with it; picks alone apply.
    return isDirty(latest.current) ? startAndSave(edits) : startAndApply(edits, { quiet: true });
  }

  /** Which of this tab's own saves made a draft version: its look alone, or its text too; null for another's. */
  const ownSave = useCallback(
    (made: { readonly draftId: string; readonly version: number }): 'look' | 'text' | null =>
      ownSaves.get(`${made.draftId}:${made.version}`) ?? null,
    [ownSaves],
  );

  async function start() {
    if (!backend || session.saving) return;
    dispatch({ type: 'save-started' });
    const result = await backend.startDraft();
    if (result.kind === 'saved') {
      dispatch({ type: 'saved', draft: result.draft });
      setNotice(`Started the draft from the live revision, version ${result.draft.version}.`);
    } else if (result.kind === 'conflict') {
      // Another tab started one first: read it.
      await load(backend);
    } else if (result.kind === 'failed') {
      dispatch({ type: 'failed', error: result.message });
      setNotice(`No draft started. ${result.message}`);
    }
  }

  function keepMine() {
    const theirs = session.conflict;
    if (!theirs) return;
    dispatch({ type: 'keep-mine' });
    void save(theirs.version);
  }

  /** Whether sign-out asks first: this tab has unsaved text, or the journal holds any tab's. */
  function journalHolds(): boolean {
    if (isDirty(latest.current) || latest.current.orphan) return true;
    const store = storage();
    return store !== null && readJournal(store, Date.now()).length > 0;
  }

  async function signOut(keep: boolean): Promise<boolean> {
    const store = storage();
    // Before the request: a discard leaves no tab's text behind, whatever the server answers.
    if (store) {
      if (keep) flush();
      else clearJournal(store);
    }
    leaving.current = true;
    // Without the adapter (row 88). The other tabs hear the choice: on discard, none writes its text back.
    const answered = await signOutWith(studioFetch, csrfToken, keep ? 'keep' : 'discard');
    if (!answered) {
      leaving.current = false;
      const from = latestBackend.current;
      if (dropped.current && from) void load(from);
      return false;
    }
    signingOut.current = true;
    // Nothing of the session stays on the page as it goes.
    if (keep) dispatch({ type: 'expired' });
    else discard();
    document.title = NEUTRAL_TITLE;
    // To the state that says what the server did: no Try again either way (row 88b).
    window.location.assign(signedOutLocation(answered));
    return true;
  }

  const ready = session.phase === 'ready' && verified;
  const failedToLoad = backendFailed && backend === null;
  const dirty = isDirty(session);
  // The Appearance view is a workspace (owner direction, 2026-10-25): its top
  // bar takes Studio's name, the task links, Save draft, Publish, and Sign
  // out, and its bottom bar the state line. Content is the same workspace
  // with its fields in the rail, over the same stage (the round 4 design
  // review's P0-1), once there's a draft whose site reads. A conflict or
  // another tab's text keeps the full layout, so its panel shows.
  const contentInSplit =
    active?.id === 'content' &&
    session.draft !== null &&
    session.local !== null &&
    appearanceOf(session.draft) !== null;
  const workspace =
    ready &&
    (active?.id === 'appearance' || contentInSplit) &&
    preview !== null &&
    session.conflict === null &&
    session.orphan === null;
  // The confirmation goes with the workspace it was asked over, as to an orphan panel or a site
  // that stops reading, so it never opens again on its own when the workspace comes back (C-L3).
  // Adjusted as the render sees the change, React's way for state that follows a value.
  const [workspaceWas, setWorkspaceWas] = useState(workspace);
  if (workspaceWas !== workspace) {
    setWorkspaceWas(workspace);
    if (!workspace) setPublishing(false);
  }
  /** Signs out, keeping or discarding the journal; a refusal shows until the next try. */
  async function go(keep: boolean) {
    if (signOutBusy.current) return;
    signOutBusy.current = true;
    setSignOutState((now) => ({ ...now, busy: true, failed: false }));
    let ok = false;
    try {
      ok = await signOut(keep);
    } catch {
      ok = false;
    }
    if (!ok) {
      signOutBusy.current = false;
      setSignOutState({ busy: false, failed: true, asking: false });
    }
  }
  /**
   * Sign out's click: asks first while text is unsaved here or kept for any tab, or while a Look
   * change didn't save (`look`, which signing out loses), else signs out.
   */
  const requestSignOut = (look = false) => {
    const text = journalHolds();
    if (text || look) setSignOutState((now) => ({ ...now, asking: true, look, text }));
    else void go(false);
  };
  /** Sign out's question, closed with nothing done. */
  const cancelSignOut = () =>
    setSignOutState((now) => (now.asking ? { ...now, asking: false } : now));
  /** Another tab's text becomes this tab's, under this tab's entry, dated by its own last edit. */
  const adoptOrphan = () => {
    const store = storage();
    if (store && session.orphan && session.orphan.tabId !== tab.current) {
      removeEntry(store, session.orphan.tabId, Date.now());
    }
    editedAt.current = session.orphan?.savedAt ?? null;
    dispatch({ type: 'adopt-orphan' });
  };
  /** Another tab's text goes. */
  const dropOrphan = () => {
    const store = storage();
    if (store && session.orphan) {
      removeEntry(store, session.orphan.tabId, Date.now());
    }
    dispatch({ type: 'drop-orphan' });
  };
  /** The editor's text changed. */
  const edit = (name: DocumentName, sourceText: string) => {
    editedAt.current = Date.now();
    dispatch({ type: 'edited', name, sourceText });
  };
  /** Look's Show the problems in Content: Content opens on the entry that holds a finding. */
  const showProblemsInContent = () => {
    showOnContent.current = 'problems';
    // The sections' own switch, so Back returns to Look.
    window.location.hash = 'content';
  };
  /** A check's Fix: Content opens on the entry that holds `view`, on its field. */
  const fixInContent = (view: FindingView) => {
    showOnContent.current = view;
    window.location.hash = 'content';
  };
  /** Try again, after the store couldn't read the draft. */
  const retryLoad = () => {
    dispatch({ type: 'retry' });
    if (backend) void load(backend);
  };

  return {
    csrfToken,
    policy,
    appearance,
    content,
    preview,
    tasks,
    task,
    setTask,
    active,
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
    drawer,
    showProblemsInContent,
    fixInContent,
    canWrite,
    live,
    loadFailed,
    stuck,
    ready,
    failedToLoad,
    dirty,
    contentInSplit,
    workspace,
    reload,
    retry,
    load,
    discard,
    save,
    saveTogether,
    startAndApply,
    saveLook,
    ownSave,
    start,
    keepMine,
    go,
    requestSignOut,
    cancelSignOut,
    adoptOrphan,
    dropOrphan,
    edit,
    retryLoad,
  };
}

/** What useOwnerStudio gives a view. */
export type OwnerStudio = ReturnType<typeof useOwnerStudio>;
