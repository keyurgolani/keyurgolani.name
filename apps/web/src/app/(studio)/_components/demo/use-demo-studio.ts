'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { DemoBackend, LocalSources } from '~/lib/demo/browser-backend';
import { defaultMode, type CompareMode, type VaryAxis } from '~/lib/studio/compare';
import { demoStateLines } from '~/lib/demo/state-lines';
import {
  frameSource,
  HOME_PAGE,
  keptQuery,
  modeFits,
  selectionSteps,
  sourceAfterImport,
  studioLocation,
  taskFragment,
  type DemoSelection,
  type DemoSource,
  type FramePage,
  type SchemeModes,
  type SelectionRules,
} from '~/lib/demo/url-state';
import { REDUCED_MOTION, VIEWPORTS, type Viewport } from '~/lib/preview-frame';
import { optionNote, type AppearanceCatalog, type CatalogAxis } from '~/lib/studio/appearance';
import { TEXT_PAUSE_MS } from '~/lib/studio/autosave';
import type { StudioPolicy } from '~/lib/studio/backend';
import type { ContentShape } from '~/lib/studio/content-shape';
import { sameDocuments, type DocumentName, type SourceDocuments } from '~/lib/studio/documents';
import { commit, historyOf, redo, undo, undoShortcut, type History } from '~/lib/studio/history';
import { offeredRecipes, surprise, withRecipe, type Recipe } from '~/lib/studio/recipes';
import { tasksFor, type StudioTask, type TaskId } from '~/lib/studio/tasks';
import { usePlatform, useSettled } from '../split/studio-split';
import {
  frameGate,
  frameRequestedAfter,
  NARROW_STUDIO,
  type FrameEvent,
  type FrameGate,
} from './frame-gate';

// Demo Studio's state (#9; Studio v1.1 Phase 2): the selection and its history, the source and
// the visitor's imported documents, the frame's gate, viewport, motion and page, Compare, the
// recipes and the axes they keep, Share, Reset demo, and the status, with every change a named
// action. The split renders it today (demo-studio.tsx), and the dock shell renders it next, so
// both Studios' views are a render of one state, as the owner's are of useOwnerStudio.

export interface DemoStudioProps {
  /** What the build offers on each axis, without generated schemes, which /sample can't render. */
  readonly catalog: AppearanceCatalog;
  readonly schemeModes?: SchemeModes;
  /** What the deployment's policy grants: Demo Studio's tasks, behind sandbox.view. */
  readonly policy: StudioPolicy;
  /** The browser backend, once the page has loaded it, or null until then. */
  readonly backend: DemoBackend | null;
  /** The backend's chunk didn't arrive, so the demo can't start. */
  readonly failed?: boolean;
  /** The task shown before the URL names one, as on the server. */
  readonly task?: TaskId;
  /**
   * The read-only reference startup verified (#9): the name its portfolio
   * gives and its own selection. Null or absent, nothing offers or names one.
   */
  readonly reference?: DemoReferenceProps | null;
  /** What the frame shows as the backend arrives: the source its URL named. */
  readonly initialSource?: DemoSource;
  /** The sample's case study the page switch opens, by its slug, or null when it has none. */
  readonly caseStudy?: string | null;
  /**
   * Whether the frame may load its document from the start, as it may once
   * its gate let it (frame-gate.ts). The page starts without: the frame
   * waits until its stage is near the window, or at a phone's width until asked.
   */
  readonly initialFrameRequested?: boolean;
  /** The content schema as Studio reads it (Studio v1.1, §5.4.5), for the drawer's list editors. */
  readonly content?: ContentShape;
}

export interface DemoReferenceProps {
  readonly name: string;
  readonly defaults: DemoSelection;
}

function subscribeToMotion(change: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
}

/** Whether the visitor's system reduces motion: false on the server. */
function useSystemReducesMotion(): boolean {
  return useSyncExternalStore(
    subscribeToMotion,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
}

function subscribeToWidth(change: () => void) {
  const query = window.matchMedia(NARROW_STUDIO);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
}

/** Whether Studio is at a phone's width (frame-gate.ts): false on the server. */
function useNarrowStudio(): boolean {
  return useSyncExternalStore(
    subscribeToWidth,
    () => window.matchMedia(NARROW_STUDIO).matches,
    () => false,
  );
}

/**
 * The frame's viewport: the one the visitor picked, or until they pick one,
 * the mobile preset at a phone's width and the desktop preset otherwise.
 */
export function frameViewportId(picked: Viewport['id'] | null, narrow: boolean): Viewport['id'] {
  return picked ?? (narrow ? 'mobile' : 'desktop');
}

function subscribeToHash(change: () => void) {
  window.addEventListener('hashchange', change);
  return () => window.removeEventListener('hashchange', change);
}

/** The task the URL names, by its fragment or a `task` query, as Owner Studio reads it: '' on the server. */
function useUrlTask(): string {
  return useSyncExternalStore(
    subscribeToHash,
    () =>
      window.location.hash.slice(1) ||
      (new URLSearchParams(window.location.search).get('task') ?? ''),
    () => '',
  );
}

/** How long the bottom bar's status line waits for a run of changes to settle. */
export const STATUS_MS = 500;

/** Compare's state: A, the layout the visitor picked (or null, the default), the grid's axis, the wipe, the phone's side. */
export interface CompareState {
  readonly a: DemoSelection;
  readonly mode: CompareMode | null;
  readonly vary: VaryAxis;
  readonly wipe: number;
  readonly side: 'a' | 'b';
}

/** The rail's axes, heaviest first, as the design dossier orders them, the display mode last. */
export const RAIL_AXES: readonly CatalogAxis[] = Object.freeze([
  'variant',
  'colorScheme',
  'typography',
  'designLanguage',
  'displayMode',
]);

/** When the sample's or the reference's frame loads its first document (frame-gate.ts). */
export interface FrameLoad {
  readonly gate: FrameGate;
  readonly requested: boolean;
  readonly onRequest: () => void;
  readonly onAnnounce: (text: string) => void;
}

/** A demo source's two documents as the drawer edits them. */
function documentsOf(sources: LocalSources): SourceDocuments {
  return {
    portfolio: { format: sources.portfolio.format, sourceText: sources.portfolio.text },
    site: { format: sources.site.format, sourceText: sources.site.text },
  };
}

/** Demo Studio's state and actions, for a view to render. */
export function useDemoStudio({
  catalog,
  schemeModes,
  policy,
  backend,
  failed = false,
  task: initialTask,
  reference = null,
  initialSource = 'sample',
  initialFrameRequested = false,
  caseStudy = null,
  content = undefined,
}: DemoStudioProps) {
  const rules: SelectionRules = useMemo(() => ({ catalog, schemeModes }), [catalog, schemeModes]);
  const tasks = useMemo(() => tasksFor(policy.allowed, 'demo'), [policy.allowed]);
  const recipes = useMemo(
    () =>
      offeredRecipes(catalog, (selection) =>
        modeFits(schemeModes, selection.colorScheme, selection.displayMode),
      ),
    [catalog, schemeModes],
  );
  // An entry open in Content (#content/you) is Content's.
  const named = useUrlTask().split('/')[0]!;
  const active: StudioTask | undefined =
    tasks.find((each) => each.id === named) ??
    tasks.find((each) => each.id === initialTask) ??
    tasks[0];
  const [selection, setSelection] = useState<DemoSelection | null>(
    () => backend?.selection() ?? null,
  );
  // Undo and redo over the visitor's picks, recipes, and resets; a source change starts afresh.
  const [history, setHistory] = useState<History<DemoSelection> | null>(() => {
    const first = backend?.selection();
    return first ? historyOf(first) : null;
  });
  // The axes a recipe or Surprise me leaves alone.
  const [kept, setKept] = useState<ReadonlySet<CatalogAxis>>(() => new Set());
  // Each Reset demo, so the Content panel starts again with no report of what it cleared.
  const [resets, setResets] = useState(0);
  const [notice, setNotice] = useState('');
  const shortcut = undoShortcut(usePlatform());
  // The sample unless the page has a reference and the visitor asked for it.
  const [source, setSource] = useState<DemoSource>(reference ? initialSource : 'sample');
  const showing: DemoSource = reference ? source : 'sample';
  const [local, setLocal] = useState<LocalSources | null>(() => backend?.localSources() ?? null);
  const narrow = useNarrowStudio();
  const [pickedViewport, setViewportId] = useState<Viewport['id'] | null>(null);
  const viewportId = frameViewportId(pickedViewport, narrow);
  const viewport = VIEWPORTS.find(({ id }) => id === viewportId) ?? VIEWPORTS[0]!;
  const [motion, setMotion] = useState<'system' | 'reduce'>('system');
  const systemReduces = useSystemReducesMotion();
  // The frame's scale, which the bar's badge shows and the bar over the frame spans.
  const [scale, setScale] = useState(1);
  // Whether the frame was let load its document (frame-gate.ts), kept across tasks.
  // A tab that already holds an import has shown the visitor a preview: no poster after it.
  const [frameRequested, setFrameRequested] = useState(
    () => initialFrameRequested || Boolean(backend?.localSources()),
  );
  const requestFrame = useCallback(() => setFrameRequested(true), []);
  const frameAfter = (event: FrameEvent) =>
    setFrameRequested((requested) => frameRequestedAfter(requested, event));
  const pickViewport = (id: Viewport['id']) => {
    setViewportId(id);
    frameAfter('viewport');
  };
  const load: FrameLoad = {
    gate: frameGate(narrow),
    requested: frameRequested,
    onRequest: requestFrame,
    onAnnounce: setNotice,
  };
  // A task change starts the status afresh: what it said of the last task's changes is stale
  // on the next, so it never stays as the next task's line (DEM-1).
  const [taskWas, setTaskWas] = useState(active?.id);
  if (taskWas !== active?.id) {
    setTaskWas(active?.id);
    setNotice('');
  }
  // The bottom bar's status line follows the live region once a run of changes settles.
  const status = useSettled(notice, STATUS_MS);

  // Compare (the Studio mockup's compareMode): A pinned as it started, B the rail's.
  const [compare, setCompare] = useState<CompareState | null>(null);
  // The page the frame shows (the mockup's page switch), keeping the selection.
  const [pageKind, setPageKind] = useState<FramePage['kind']>('home');
  // No preview on intent here (the round 4 design review, P0-2): until the demo's frame
  // takes a pack in place, a pointer resting on an option would only say "Previewing"
  // over a frame that doesn't show it. A pick commits on click, and Owner Studio keeps its hover.

  // Content's text (Studio v1.1, §5.4.5, §5.7): this tab's copy of the sample, or the visitor's
  // import, as the drawer edits it. Saved after a pause, or at once as a field is left, through
  // the worker's validator; the first edit of the sample starts the copy, as an import does.
  const [text, setText] = useState<SourceDocuments | null>(() =>
    backend ? documentsOf(backend.sources()) : null,
  );
  // The newest text, as each edit makes it, before React renders it; the pause's timer; the save
  // in flight, and whether an edit came while it ran.
  const latestText = useRef<SourceDocuments | null>(text);
  // Text the page put in itself, the backend's arriving or a reset's, is the newest too.
  useLayoutEffect(() => {
    latestText.current = text;
  }, [text]);
  const textTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingText = useRef<Promise<void> | null>(null);
  const textAgain = useRef(false);

  // A backend the page hands over later brings its own selection, read as this renders.
  const [shown, setShown] = useState(backend);
  if (backend !== shown) {
    setShown(backend);
    const first = backend?.selection() ?? null;
    setSelection(first);
    setHistory(first ? historyOf(first) : null);
    setSource(reference ? initialSource : 'sample');
    setLocal(backend?.localSources() ?? null);
    setText(backend ? documentsOf(backend.sources()) : null);
    if (backend?.localSources()) frameAfter('imported');
  }

  // The URL follows the selection, in place, so Back leaves Studio; a flag the page read stays.
  useEffect(() => {
    if (!selection) return;
    const { pathname, search, hash } = window.location;
    const next = new URL(
      studioLocation(pathname, taskFragment(search, hash), selection, rules, showing),
      window.location.origin,
    );
    for (const [key, value] of keptQuery(search)) next.searchParams.append(key, value);
    window.history.replaceState(
      window.history.state,
      '',
      `${next.pathname}${next.search}${next.hash}`,
    );
  }, [selection, rules, showing]);

  const labelOf = (axis: CatalogAxis) =>
    catalog.axes.find((each) => each.axis === axis)?.label ?? axis;
  const nameOf = (axis: CatalogAxis, value: string) =>
    optionNote(catalog, axis, value).option?.name ?? value;
  const undoHint = `Undo with ${shortcut}.`;

  /**
   * Moves the demo to `next`, as one edit batch the backend checks step by
   * step: the history takes it as an entry, or, for undo and redo, as `moved`.
   */
  async function moveTo(
    next: DemoSelection,
    {
      group = null,
      said,
      moved,
    }: {
      group?: string | null;
      said: string;
      moved?: History<DemoSelection>;
    },
  ): Promise<boolean> {
    if (!backend || !selection) return false;
    // A change to what the frame shows is asking to see it.
    frameAfter('choose');
    const steps = selectionSteps(rules, backend.selection(), next);
    if (steps.length === 0) return false;
    const working = await backend.workingDraft();
    if (working.kind !== 'read' || !working.value) return false;
    const result = await backend.applyEdits({
      draftId: working.value.draftId,
      expectedVersion: working.value.version,
      edits: steps.map(({ axis, value }) => ({
        document: 'site',
        pointer: `/appearance/${axis}`,
        op: 'set',
        value,
      })),
    });
    if (result.kind === 'saved') {
      const now = backend.selection();
      setSelection(now);
      setHistory(
        (before) => moved ?? commit(before ?? historyOf(now), now, { group, now: Date.now() }),
      );
      setNotice(said);
      return true;
    }
    if (result.kind === 'failed') setNotice(`Nothing changed. ${result.message}`);
    return false;
  }

  // A change builds on the backend's selection, not the render's: two quick picks
  // before a render each keep the other's axis.
  function choose(axis: CatalogAxis, value: string) {
    if (!selection || !backend) return;
    void moveTo(
      { ...backend.selection(), [axis]: value },
      { group: axis, said: `${labelOf(axis)} is now ${nameOf(axis, value)}. ${undoHint}` },
    );
  }

  function applyRecipe(recipe: Recipe, surprised = false) {
    if (!selection || !backend) return;
    void moveTo(withRecipe(backend.selection(), recipe, kept), {
      said: `${surprised ? 'Surprise: ' : ''}${recipe.name}${kept.size > 0 ? ', keeping your pinned axes' : ''}. ${undoHint}`,
    });
  }

  function surpriseMe() {
    if (!selection) return;
    const picked = surprise(recipes, selection, kept, Math.random());
    if (picked) applyRecipe(picked, true);
    else setNotice('Every recipe matches what you have, with your pinned axes kept.');
  }

  function step(direction: 'undo' | 'redo') {
    if (!history) return;
    const moved = direction === 'undo' ? undo(history) : redo(history);
    if (moved === history) return;
    void moveTo(moved.present, {
      moved,
      said: direction === 'undo' ? 'Undone.' : 'Redone.',
    });
  }

  const ownerOf = () =>
    showing === 'reference' && reference ? `${reference.name}'s own` : "the sample's own";

  function resetAxis(axis: CatalogAxis) {
    if (!backend) return;
    const next = backend.resetAxis(axis);
    setSelection(next);
    setHistory((before) => commit(before ?? historyOf(next), next, { now: Date.now() }));
    setNotice(`${labelOf(axis)} is back to ${ownerOf()}, ${nameOf(axis, next[axis])}. ${undoHint}`);
  }

  /** The frame on the reference, in its own published appearance, or back on the sample. */
  function show(next: DemoSource) {
    if (!backend || !reference) return;
    const now = backend.showSource(next === 'reference' ? reference.defaults : null);
    setSelection(now);
    setHistory(historyOf(now));
    setSource(next);
    setNotice(
      next === 'reference'
        ? `Showing ${reference.name}'s published portfolio, read-only. Nothing here changes ${reference.name}'s site.`
        : local
          ? 'Showing your documents again.'
          : 'Showing the neutral sample again.',
    );
  }

  function resetAll() {
    if (!backend) return;
    setSource('sample');
    const now = backend.resetAll();
    setSelection(now);
    setHistory(historyOf(now));
    setKept(new Set());
    setLocal(null);
    putText(documentsOf(backend.sources()));
    setResets((count) => count + 1);
    setNotice(
      "The demo is back to the sample's own appearance, and this browser holds none of it.",
    );
  }

  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setNotice('Link copied. It opens the demo with this look.');
    } catch {
      setNotice("Couldn't copy the link. Copy it from the address bar: it carries this look.");
    }
  }

  function startCompare(mode: CompareMode | null = null, vary: VaryAxis = 'variant') {
    if (!selection) return;
    // Compare, its Grid too, asks to see its frames: at a phone's width they load with no tap.
    frameAfter('compare');
    setCompare({ a: selection, mode, vary, wipe: 50, side: 'b' });
    setNotice(
      mode === 'grid'
        ? 'Comparing: your look is pinned as A, beside its neighbours.'
        : "Comparing: your look is pinned as A. You're editing B.",
    );
  }

  function stopCompare() {
    setCompare(null);
    setNotice('Stopped comparing.');
  }

  function swapCompare() {
    if (!compare || !selection) return;
    const was = selection;
    void moveTo(compare.a, { said: "Swapped A and B. You're editing what was A." }).then(
      (moved) => {
        if (moved) setCompare((now) => (now ? { ...now, a: was } : now));
      },
    );
  }

  const ready = backend !== null && selection !== null;
  const lines = ready
    ? demoStateLines(
        catalog,
        selection,
        backend.persistent(),
        showing === 'reference' && reference ? reference : undefined,
      )
    : [];

  const reduced = motion === 'reduce' && !systemReduces;
  // The case study and the Work section are the sample's own: the reference and an import
  // show their home.
  const pageOffered = (kind: FramePage['kind']) =>
    kind === 'home' || (showing === 'sample' && !local && (kind === 'work' || caseStudy !== null));
  const page: FramePage =
    !pageOffered(pageKind) || pageKind === 'home'
      ? HOME_PAGE
      : pageKind === 'case' && caseStudy
        ? { kind: 'case', slug: caseStudy }
        : { kind: 'work' };
  // The frame's document in a tab of its own: the bar's button, or the phone's menu.
  const fullPage =
    ready && selection
      ? frameSource(selection, rules, { reduceMotion: reduced, source: showing, page })
      : '/sample';
  const fullPageName = local ? 'Open the sample in a new tab' : 'Open full page';
  const compareMode: CompareMode | null =
    compare && selection ? (compare.mode ?? defaultMode(compare.a, selection)) : null;

  // The view's handlers, each a named action.
  const toggleKept = (axis: CatalogAxis) =>
    setKept((now) => {
      const next = new Set(now);
      if (next.has(axis)) next.delete(axis);
      else next.add(axis);
      return next;
    });
  const toggleCompare = () => (compare ? stopCompare() : startCompare());
  const setCompareMode = (mode: CompareMode) => setCompare((now) => (now ? { ...now, mode } : now));
  const setCompareSide = (side: 'a' | 'b') => setCompare((now) => (now ? { ...now, side } : now));
  const setCompareVary = (vary: VaryAxis) => setCompare((now) => (now ? { ...now, vary } : now));
  const setCompareWipe = (wipe: number) => setCompare((now) => (now ? { ...now, wipe } : now));
  const toggleReadable = () => pickViewport(viewportId === 'tablet' ? 'desktop' : 'tablet');
  /** Grid of 4's Use: B takes the plate's whole selection, so the notice names every axis that moves (M2). */
  const useForB = (next: DemoSelection, line: string) =>
    void moveTo(next, { said: `B is now ${line}. ${undoHint}` });
  const pinAsA = (next: DemoSelection, name: string) => {
    setCompare((now) => (now ? { ...now, a: next } : now));
    setNotice(`Pinned ${name} as A.`);
  };
  const backToA = () => {
    if (compare) void moveTo(compare.a, { said: `B is back to A's look. ${undoHint}` });
  };
  const pickPage = (kind: FramePage['kind']) => setPageKind(kind);
  const pickMotion = (value: 'system' | 'reduce') => setMotion(value);
  const undoStep = () => step('undo');
  const redoStep = () => step('redo');
  const openAppearance = () => {
    window.location.hash = 'appearance';
  };
  /** The Content task's import or clear: what the frame shows follows the visitor's documents. */
  const imported = (sources: LocalSources | null) => {
    if (!backend) return;
    setLocal(sources);
    // The visitor has seen their documents in a frame: clearing them brings no poster.
    frameAfter(sources !== null ? 'imported' : 'cleared');
    // An import shows in the frame: off the reference, and on the visitor's own look.
    const next = sourceAfterImport(showing, sources !== null);
    if (next !== showing) {
      const now = backend.showSource(null);
      setSelection(now);
      setHistory(historyOf(now));
      setSource(next);
    } else {
      setSelection(backend.selection());
    }
    putText(documentsOf(backend.sources()));
  };

  /** The editor's text, replaced: an import's, a reset's, never typing's. */
  function putText(next: SourceDocuments) {
    if (textTimer.current !== null) clearTimeout(textTimer.current);
    textTimer.current = null;
    latestText.current = next;
    setText(next);
  }

  /** Saves the editor's text over this tab's copy, starting it from the sample on the first edit. */
  async function saveText(): Promise<void> {
    if (!backend) return;
    if (savingText.current) {
      textAgain.current = true;
      return savingText.current;
    }
    const run = (async () => {
      const wanted = latestText.current;
      if (!wanted || sameDocuments(wanted, documentsOf(backend.sources()))) return;
      if (!backend.localSources()) {
        const started = await backend.startDraft();
        if (started.kind !== 'saved') {
          if (started.kind === 'failed') setNotice(started.message);
          return;
        }
        setLocal(backend.localSources());
        frameAfter('imported');
      }
      const working = await backend.workingDraft();
      if (working.kind !== 'read' || !working.value) return;
      const result = await backend.saveDraft({
        draftId: working.value.draftId,
        expectedVersion: working.value.version,
        documents: wanted,
      });
      if (result.kind === 'saved') {
        setLocal(backend.localSources());
        frameAfter('imported');
      } else if (result.kind === 'conflict') {
        // A pick moved the copy's version while the worker checked: save again over it.
        textAgain.current = true;
      } else if (result.kind === 'failed') {
        // The worker's validator refused it: the copy stays as it was, and the text stays to fix.
        setNotice(result.message);
      }
    })();
    savingText.current = run;
    try {
      await run;
    } finally {
      savingText.current = null;
    }
    if (textAgain.current) {
      textAgain.current = false;
      await saveText();
    }
  }

  /** A text edit in the drawer: the editor takes it at once, and the copy after a pause. */
  const editText = (name: DocumentName, sourceText: string) => {
    const current = latestText.current;
    const document = current?.[name];
    if (!current || !document) return;
    const next = { ...current, [name]: { ...document, sourceText } };
    latestText.current = next;
    setText(next);
    if (textTimer.current !== null) clearTimeout(textTimer.current);
    textTimer.current = setTimeout(() => {
      textTimer.current = null;
      void saveText();
    }, TEXT_PAUSE_MS);
  };

  /** A field left: what was typed saves now. */
  const flushText = () => {
    if (textTimer.current !== null) clearTimeout(textTimer.current);
    textTimer.current = null;
    void saveText();
  };

  return {
    catalog,
    content,
    text,
    editText,
    flushText,
    schemeModes,
    rules,
    tasks,
    recipes,
    active,
    backend,
    failed,
    reference,
    caseStudy,
    selection,
    history,
    kept,
    resets,
    notice,
    shortcut,
    showing,
    local,
    narrow,
    viewportId,
    viewport,
    motion,
    systemReduces,
    reduced,
    scale,
    load,
    status,
    compare,
    compareMode,
    page,
    pageOffered,
    fullPage,
    fullPageName,
    ready,
    lines,
    labelOf,
    nameOf,
    undoHint,
    say: setNotice,
    setScale,
    pickViewport,
    pickPage,
    pickMotion,
    moveTo,
    choose,
    applyRecipe,
    surpriseMe,
    undoStep,
    redoStep,
    resetAxis,
    show,
    resetAll,
    share,
    startCompare,
    stopCompare,
    swapCompare,
    toggleCompare,
    toggleKept,
    setCompareMode,
    setCompareSide,
    setCompareVary,
    setCompareWipe,
    toggleReadable,
    useForB,
    pinAsA,
    backToA,
    openAppearance,
    imported,
  };
}

/** Demo Studio's state as useDemoStudio returns it. */
export type DemoStudioState = ReturnType<typeof useDemoStudio>;
