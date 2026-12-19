'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppearanceSelection } from '@portfolio/schema';
import {
  appearanceEdits,
  appearanceFindings,
  appearanceOf,
  appearanceOfSite,
  canonicalState,
  inPlaceAppearance,
  needsLoad,
  optionNote,
  type AppearanceCatalog,
  type AppearanceState,
  type CatalogAxis,
} from '~/lib/studio/appearance';
import type { RevisionDetail } from '~/lib/studio/backend';
import {
  caseStudySlug,
  followRoute,
  frameRoute,
  type FramePage,
  type PageState,
} from '~/lib/studio/pages';
import type { StudioDraft } from '~/lib/studio/documents';
import { commit, historyOf, redo, undo, undoShortcut, type History } from '~/lib/studio/history';
import type { CompareMode, CompareSelection, VaryAxis } from '~/lib/studio/compare';
import type { PreviewChoice } from '../preview/studio-preview';
import { PHONE_STUDIO, useMatchesMedia, usePlatform, useSettled } from '../split/studio-split';
import {
  REDUCED_MOTION,
  VIEWPORTS,
  type AppearanceOptions,
  type Viewport,
} from '~/lib/preview-frame';

// The Look's state (#8, Slice 5; Studio v1.1), lifted out of the Appearance workspace so more than
// one view can render it: the five axes' pending choices over the saved draft's site document,
// with undo and redo, what the frame shows (its grant's override, what goes in place, a pointer's
// intent), its page, device, motion and scale, and Compare's A and B. Nothing here writes: a view
// hands `edits` to the shell, which saves them.

/** What the page decided for the preview, which the shell passes on. */
export interface PreviewSetup {
  readonly sandbox: string;
  readonly previewOrigin: string | null;
  readonly appearanceOptions: AppearanceOptions;
  readonly signIn: string;
}

/** A section of the draft's portfolio a preview can show: its id and its title. */
export interface PreviewSection {
  readonly id: string;
  readonly title: string;
}

/** The saved draft's sections, by their ids, from the model the store parsed. */
export function sectionsOf(draft: StudioDraft | null): PreviewSection[] {
  return sectionsOfModel(draft?.documents.portfolio.model);
}

/** A portfolio model's sections, by their ids: a draft's, or the live revision's. */
export function sectionsOfModel(portfolio: unknown): PreviewSection[] {
  const model = portfolio as { sections?: unknown } | null | undefined;
  if (!model || !Array.isArray(model.sections)) return [];
  return model.sections.flatMap((section: unknown) => {
    const { id, title, kind } = (section ?? {}) as Record<string, unknown>;
    if (typeof id !== 'string') return [];
    return [{ id, title: typeof title === 'string' && title !== '' ? title : String(kind ?? id) }];
  });
}

/** The axes, heaviest first, as the dossier orders them. */
export const LOOK_AXES: readonly CatalogAxis[] = Object.freeze([
  'variant',
  'colorScheme',
  'typography',
  'designLanguage',
  'displayMode',
]);

const parse = (key: string) => JSON.parse(key) as Record<CatalogAxis, string>;

/** How long a pointer rests on an option before the frame previews it. */
const INTENT_MS = 50;

/** When a pick came, for coalescing a run of them; read only in event handlers. */
const clock = () => Date.now();

/** Compare's state: A, the layout picked (or null, the default), the grid's axis, the wipe, the phone's side. */
export interface CompareState {
  readonly a: CompareSelection;
  readonly mode: CompareMode | null;
  readonly vary: VaryAxis;
  readonly wipe: number;
  readonly side: 'a' | 'b';
}

/** A compared frame's scale, which the toolbar's badge never shows: the badge is B's. */
export const ignoreScale = () => {};

/** What the Look's state starts from: the Appearance workspace's props, less its bars and rail. */
export interface LookInput {
  readonly draft: StudioDraft | null;
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly canWrite: boolean;
  readonly catalog: AppearanceCatalog;
  readonly preview: PreviewSetup | null;
  /** The live revision while there's no draft: `undefined` while it loads, null when there's none. */
  readonly live?: RevisionDetail | null | undefined;
  /** Says a line in the shell's live region: what Compare and its Use this did. */
  readonly announce?: ((text: string) => void) | undefined;
  /** What the shell's live region last said, settled for a status line. */
  readonly notice?: string | undefined;
  /** Whether Content's fields are beside the stage, which offers no Compare and outlines a field's section. */
  readonly inContent: boolean;
  /**
   * Which of this tab's own saves made a draft version (Studio v1.1's autosave): its look alone,
   * or text too; null for another's. The Look's history carries over a version this tab made,
   * and the frame keeps its document over one that changed the look alone.
   */
  readonly ownSave?:
    | ((made: { readonly draftId: string; readonly version: number }) => 'look' | 'text' | null)
    | undefined;
}

/** What a frame's grant pins: the version it was minted for, and how the frame shows it. */
interface Framed {
  readonly from: string;
  readonly draftId: string | null;
  readonly selection: Record<CatalogAxis, string> | null;
  readonly choice: PreviewChoice | null;
}

/** The frame the saved draft, or the live revision before there's one, would have now. */
function frameOf(
  catalog: AppearanceCatalog,
  draft: StudioDraft | null,
  live: RevisionDetail | null | undefined,
  saved: AppearanceState | null,
): Framed {
  const from = draft ? `draft:${draft.version}` : live ? `revision:${live.revisionId}` : '';
  const draftId = draft?.draftId ?? null;
  if (!saved || (!draft && !live)) return { from, draftId, selection: null, choice: null };
  return {
    from,
    draftId,
    selection: saved.selection,
    choice: {
      id: draft ? 'draft' : 'live',
      label: draft ? `Draft, version ${draft.version}` : 'Live revision',
      kind: draft ? 'draft' : 'revision',
      subject: draft
        ? { draft: draft.draftId, version: draft.version }
        : { revision: live!.revisionId },
      // An unoffered composition previews as what renders in its place, the catalog's own fallback.
      variant: optionNote(catalog, 'variant', saved.selection.variant).option
        ? saved.selection.variant
        : (catalog.axes.find(({ axis }) => axis === 'variant')?.fallback ??
          saved.selection.variant),
      appearance: saved.selection as unknown as AppearanceSelection,
    },
  };
}

/** The Look's state and actions, under the names the Appearance workspace gave them. */
export function useLookState({
  draft,
  dirty,
  saving,
  canWrite,
  catalog,
  preview,
  live = null,
  announce,
  notice,
  inContent,
  ownSave,
}: LookInput) {
  // A retired id reads as its survivor (LANG-1): checked in the picker, with no edit pending, so
  // the stored value stays as it is until the owner saves a change on that axis.
  const saved = useMemo(
    () =>
      canonicalState(
        catalog,
        draft ? appearanceOf(draft) : live ? appearanceOfSite(live.documents.site.model) : null,
      ),
    [catalog, draft, live],
  );
  // What the choices start from: the draft's version, or the live revision before there's a draft.
  const from = draft ? `draft:${draft.version}` : live ? `revision:${live.revisionId}` : '';
  // The workspace's own choices, with undo and redo, from the saved draft until the owner changes one.
  const [chosen, setChosen] = useState<{ from: string; history: History<AppearanceState> } | null>(
    null,
  );
  // A version this tab's own save made carries the history over (Studio v1.1's autosave), so Undo
  // keeps stepping back through this tab's picks; any other version starts it afresh.
  const carried =
    chosen !== null && chosen.from !== from && draft !== null && ownSave?.(draft) != null;
  const history =
    chosen && from !== '' && (chosen.from === from || carried) ? chosen.history : null;
  const state = history ? history.present : saved;
  const caseSlug = caseStudySlug((draft ?? live)?.documents.portfolio.model);
  const [section, setSection] = useState('');
  // The portfolio section of the Content field that has focus, which the frame outlines.
  const [fieldSection, setFieldSection] = useState<string | null>(null);
  // The page the frame shows (the Studio mockup's page switch): Home, its Work section, or
  // the portfolio's case study, over the same selection; or a page of the frame's own it followed
  // a link to, a composition's path view, kept across a reload until a page is picked.
  const [page, setPage] = useState<PageState>({ kind: 'home', path: null });
  const pageKind = page.kind;
  const setPageKind = (kind: FramePage['kind']) => setPage({ kind, path: null });
  const shortcut = undoShortcut(usePlatform());
  // The bar over the frame: the device width, motion, and the frame's scale.
  const phone = useMatchesMedia(PHONE_STUDIO);
  const systemReduces = useMatchesMedia(REDUCED_MOTION);
  const [pickedViewport, setViewportId] = useState<Viewport['id'] | null>(null);
  const viewportId: Viewport['id'] = pickedViewport ?? (phone ? 'mobile' : 'desktop');
  const viewport = VIEWPORTS.find(({ id }) => id === viewportId) ?? VIEWPORTS[0]!;
  const [motion, setMotion] = useState<'system' | 'reduce'>('system');
  const [scale, setScale] = useState(1);
  const settledNotice = useSettled(notice ?? '', 500);
  // Compare (OWN-2, Demo Studio's own, shared): A pinned as it was when Compare started, B the
  // rail's pending picks. Each side and each Grid of 4 plate is a frame of its own, under a
  // grant of its own, minted and revoked as the single frame's is.
  const [compare, setCompare] = useState<CompareState | null>(null);

  // The frame's grant (Studio v1.1, §5.4.4): the version it was minted for, kept while this tab's
  // own look-only saves move the draft on, since the frame already shows those picks over it, so
  // a pick saved never reloads the frame. Text saved, another tab's version, or a reload moves it.
  // Grants pin the documents they were minted for (server/owner/preview.ts), so the kept one
  // still renders, and any new mint asks for the newest version (`choice.newest`). Without
  // ownSave it follows the draft.
  const current = useMemo(
    () => frameOf(catalog, draft, live, saved),
    [catalog, draft, live, saved],
  );
  const [framed, setFramed] = useState<Framed>(current);
  let frame = framed;
  if (framed.from !== current.from || (framed.choice === null && current.choice !== null)) {
    const keep =
      framed.choice !== null &&
      draft !== null &&
      ownSave?.(draft) === 'look' &&
      (framed.draftId === null || framed.draftId === draft.draftId);
    if (!keep) {
      frame = current;
      setFramed(current);
    }
  }

  // What the frame's grant renders: the saved selection, or the pending one
  // the last composition change loaded it with. Every other change goes in place.
  const selectionKey = state ? JSON.stringify(state.selection) : '';
  // Settled with what it started from, so a selection a reload dropped, still settling
  // from before a conflict, never mints for the version that replaced it.
  const settled = useSettled(JSON.stringify([frame.from, selectionKey]));
  const [settledFrom, settledSelection] = JSON.parse(settled) as [string, string];
  const settledKey = settledFrom === frame.from ? settledSelection : '';
  const [minted, setMinted] = useState<{ from: string; key: string }>({ from, key: '' });
  const mintedKey = minted.from === frame.from ? minted.key : '';
  if (frame.selection && settledKey !== '') {
    const next = parse(settledKey);
    const base = mintedKey === '' ? frame.selection : parse(mintedKey);
    const complete = Object.values(next).every((value) => value !== '');
    if (complete && needsLoad(catalog, next, base)) {
      if (frame.from !== current.from) {
        // A load needs a new grant, and the store mints one only for the draft's newest
        // version (server/owner/preview.ts, version_conflict): the kept frame moves onto it.
        frame = current;
        setFramed(current);
        // With its override at once, so the frame loads once, not once bare and once again.
        if (current.selection && needsLoad(catalog, next, current.selection))
          setMinted({ from: current.from, key: settledKey });
      } else {
        const same = JSON.stringify(next) === JSON.stringify(frame.selection);
        const key = same ? '' : settledKey;
        if (key !== mintedKey || minted.from !== frame.from) setMinted({ from: frame.from, key });
      }
    }
  }
  const override = useMemo(
    () => (mintedKey === '' ? null : (JSON.parse(mintedKey) as AppearanceSelection)),
    [mintedKey],
  );
  // Preview on intent (the dossier's ST4): what a mouse points at shows in the frame, in
  // place, after a 50ms settle, and goes the moment it leaves or on Escape. It's never
  // chosen, written, or announced, and an axis the frame can't take in place has none.
  const [intent, setIntent] = useState<{ axis: CatalogAxis; value: string } | null>(null);
  const settle = useRef<number | null>(null);
  const point = (axis: CatalogAxis) => (value: string | null) => {
    if (settle.current !== null) window.clearTimeout(settle.current);
    settle.current = null;
    if (value === null) {
      setIntent(null);
      return;
    }
    settle.current = window.setTimeout(() => setIntent({ axis, value }), INTENT_MS);
  };
  useEffect(() => {
    if (!intent) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIntent(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [intent]);
  useEffect(
    () => () => {
      if (settle.current !== null) window.clearTimeout(settle.current);
    },
    [],
  );
  const intentKey = intent ? `${intent.axis}=${intent.value}` : '';
  const inPlace = useMemo(() => {
    if (selectionKey === '') return null;
    const chosen = parse(selectionKey);
    const [axis, value] = intentKey === '' ? [] : intentKey.split('=');
    if (axis && value) {
      const shown = inPlaceAppearance(catalog, { ...chosen, [axis]: value });
      if (shown) return shown;
    }
    return inPlaceAppearance(catalog, chosen);
  }, [catalog, selectionKey, intentKey]);

  if (!draft && live === undefined) {
    return { pending: { busy: true, message: 'Loading the live revision…' } } as const;
  }
  if (!draft && !live) {
    return {
      pending: {
        busy: false,
        message:
          "There's no draft and no live revision yet, so there's no appearance to start from. Make a first revision live with portfolio-store import, and Studio edits it from there.",
      },
    } as const;
  }
  if (!saved || !state) {
    return {
      pending: {
        busy: false,
        message: draft
          ? "The saved draft's site document doesn't read, or selects no appearance, so there's none to show. Fix it in Edit as file."
          : "The live revision's site document selects no appearance. Add one in Edit as file: your first change there starts a draft.",
      },
    } as const;
  }
  const edits = appearanceEdits(saved, state);
  const findings = draft ? appearanceFindings(draft) : [];
  // A save writes whatever is unsaved, from either section, in one write (OWN-5).
  const blocked = !canWrite || saving || (edits.length === 0 && !(dirty && draft));
  const change = (next: AppearanceState, group: string | null = null) =>
    setChosen({
      from,
      history: commit(history ?? historyOf(saved), next, { group, now: clock() }),
    });
  const move = (direction: 'undo' | 'redo') => {
    if (!history) return;
    setChosen({ from, history: direction === 'undo' ? undo(history) : redo(history) });
  };
  // A kept frame's grant is for an older version than the draft's newest, the only one the store
  // mints (server/owner/preview.ts, version_conflict): every mint, a compared frame's, a frame
  // that comes back from History, a refresh or a grant minted again, asks for the newest, while
  // the mounted frame keeps what it has and never reloads for a save alone.
  const kept = frame.choice ?? frameOf(catalog, draft, live, saved).choice!;
  const choice: PreviewChoice =
    current.choice && frame.from !== current.from
      ? { ...kept, newest: current.choice.subject }
      : kept;

  const labelOf = (axis: CatalogAxis) =>
    catalog.axes.find((entry) => entry.axis === axis)?.label ?? axis;
  const nameOf = (axis: CatalogAxis, value: string) =>
    optionNote(catalog, axis, value).option?.name ?? value;
  const axes = LOOK_AXES.filter((axis) => catalog.axes.some((entry) => entry.axis === axis));
  const changedAxes = axes.filter(
    (axis) =>
      state.selection[axis] !== saved.selection[axis] ||
      state.controls[axis] !== saved.controls[axis],
  );
  // Compare (OWN-2): offered where the owner can change B, in Appearance, beside a preview.
  const canCompare = canWrite && preview !== null && !inContent;
  const comparing = canCompare && compare !== null ? compare : null;
  const say = (text: string) => announce?.(text);
  const undoHint = `Undo with ${shortcut}.`;
  /** B takes `next` whole, as one pick, which autosave saves: Undo takes it back. */
  const pickAll = (next: CompareSelection) =>
    change({ ...state, selection: { ...state.selection, ...next } }, null);
  const startCompare = (mode: CompareMode | null = null, vary: VaryAxis = 'variant') => {
    setCompare({ a: state.selection, mode, vary, wipe: 50, side: 'b' });
    say(
      mode === 'grid'
        ? 'Comparing: your look is pinned as A, beside its neighbours.'
        : "Comparing: your look is pinned as A. You're editing B.",
    );
  };
  const stopCompare = () => {
    setCompare(null);
    say('Stopped comparing.');
  };
  const swapCompare = () => {
    if (!comparing) return;
    const was = state.selection;
    pickAll(comparing.a);
    setCompare({ ...comparing, a: was });
    say(`Swapped A and B. You're editing what was A. ${undoHint}`);
  };
  // The frame's page, focus, and motion, the single frame's and every compared frame's alike.
  const route = frameRoute(page, caseSlug);
  const onRoute = (to: string) => setPage((now) => followRoute(now, to, caseSlug));
  const focusAnchor =
    pageKind === 'work' && page.path === null
      ? 'work'
      : inContent
        ? fieldSection
        : section === ''
          ? null
          : section;
  const frameMotion = systemReduces ? 'reduce' : motion;

  return {
    saved,
    state,
    history,
    caseSlug,
    section,
    setSection,
    fieldSection,
    setFieldSection,
    pageKind,
    setPageKind,
    /** The frame's own page, when it shows one the switch doesn't name: none of the switch's is pressed. */
    framePath: page.path,
    shortcut,
    phone,
    systemReduces,
    viewportId,
    setViewportId,
    viewport,
    motion,
    setMotion,
    scale,
    setScale,
    settledNotice,
    compare,
    setCompare,
    choice,
    override,
    inPlace,
    intent,
    point,
    edits,
    findings,
    blocked,
    change,
    move,
    labelOf,
    nameOf,
    axes,
    changedAxes,
    canCompare,
    comparing,
    say,
    undoHint,
    pickAll,
    startCompare,
    stopCompare,
    swapCompare,
    route,
    onRoute,
    focusAnchor,
    frameMotion,
  };
}

/** The Look's state once it has a look to show. */
export type LookState = Exclude<ReturnType<typeof useLookState>, { readonly pending: unknown }>;
