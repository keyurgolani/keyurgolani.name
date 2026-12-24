'use client';

import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from 'react';
import {
  fitScale,
  fillWithin,
  fitWithin,
  FRAME_ATTRIBUTES,
  frameOrigin,
  frameSource,
  heldToSystem,
  linkTarget,
  REDUCED_MOTION,
  type LinkTarget,
  type Viewport,
} from '~/lib/preview-frame';
import { announceSignedOut, AUTH_REQUIRED, onSignedOut, studioFetch } from '~/lib/studio-fetch';
import { openStudioChannel, type StudioChannel } from '~/preview/studio-channel';
import {
  readMessage,
  envelope,
  FRAGMENT,
  TO_FRAME,
  type EditTarget,
  type Rect,
  type ToFramePayload,
  type ToStudioPayload,
} from '~/preview/protocol';
import type { ScrollPosition } from './frame-link';
import { pageLifecycle, type FrameLifecycle } from './frame-lifecycle';
import {
  createGrantSession,
  type GrantSession,
  type LeftGrant,
  type MintRequest,
} from './grant-session';
import {
  createRefreshThrottle,
  type RefreshThrottle,
  type RefreshThrottleOptions,
} from './refresh-throttle';
import { innerSize } from '../split/studio-split';

// PreviewSurface (#7, Slice 4): one preview frame in Studio, its grant, its
// channel, and its states, outside the frame. It mints the frame's grant
// with #61's commands and keeps it (grant-session.ts), loads the frame
// sandboxed, talks to its agent through Studio's half of the channel, and
// sends it the environment, its lifecycle, and nothing before a handshake.
// Loading shows a neutral background with aria-busy; no ready within 10
// seconds, or a frame that fails to render, shows "Preview did not load"
// with Retry; a version mismatch asks for a reload; a link the frame
// cancelled shows its target and opens it only on a click. When the session
// ends, here or in another tab, the frame goes to about:blank, its port
// closes, and "Preview expired" offers sign-in again, keeping the page.
// Slice 5's comparison puts two side by side.
//
// What the frame sends is its own claim: a link's kind comes from its href,
// and nothing it sends moves Studio. A link opens only on the owner's click,
// in a new tab with no opener or referrer.

/** How long a frame has to say ready before it counts as not loaded. */
export const READY_TIMEOUT_MS = 10_000;
/** How long a load has to bring a valid hello before Studio asks for the grant's status. */
export const HELLO_TIMEOUT_MS = 2_000;

export interface PreviewSurfaceProps {
  /** The page's CSRF token, for the grant commands. */
  readonly csrfToken: string;
  /** What the frame shows and the environment it starts in. */
  readonly request: MintRequest;
  /**
   * The subject every mint asks for, where it isn't `request`'s: the draft at its newest version,
   * while the frame keeps showing an older one over this tab's own saves (Studio v1.1). `request`
   * still decides when the frame mints again, so a save alone never reloads it, save a mint the
   * store answered version_conflict, which mints again as this moves on.
   */
  readonly mintSubject?: MintRequest['subject'] | undefined;
  /** The frame's sandbox, which the page decided: '' when JavaScript is off. */
  readonly sandbox: string;
  /** The preview origin frames load from, or null for the deployment's own. */
  readonly previewOrigin: string | null;
  readonly viewport: Viewport;
  /** The frame's title: the state string, then the variant and the viewport. */
  readonly title: string;
  /** Changes to refresh the frame, at most once every 2 seconds: a save, or the Refresh control. */
  readonly refresh: number;
  /** Where "Sign in again" goes, back to this page. */
  readonly signIn: string;
  /** Called when the frame settles after a load: ready, or not loaded. */
  readonly onSettled?: () => void;
  /**
   * What the surface is called, in its region, its Skip link, and what its
   * live region says: Preview, or First preview and Second preview side by
   * side (#7, item 7).
   */
  readonly name?: string;
  /**
   * What its live region says: every phase, as /studio/preview has it, or
   * only what went wrong, for the Appearance view's frame, which loads again
   * on every pick (owner direction, 2026-10-25).
   */
  readonly announce?: 'all' | 'problems';
  /** Whether the frame tells Studio as its reader scrolls, which a linked pair turns on. */
  readonly scrollSync?: boolean;
  /**
   * The Appearance view's frame (owner direction, 2026-10-25): an appearance
   * it shows in place, over the channel, with no load, or null for the one
   * its grant rendered. Each change goes once, skipping one the frame
   * already has, and at most SWITCHES_PER_SECOND a second.
   */
  readonly appearance?: ToFramePayload<'appearance'> | null;
  /**
   * Whether a new load of the frame comes back to where its reader was: its
   * section and how far through it. The Appearance view's frame keeps it
   * across the loads a composition change needs.
   */
  readonly keepPlace?: boolean;
  /**
   * How the frame fits its room: scaled to the stage's width, the default, or
   * contained in the room around the stage, its width and its height, so the
   * whole page width shows and nothing scrolls it out of view.
   */
  readonly fit?: 'width' | 'contain' | 'fill';
  /** Hears the frame's scale, for the toolbar's badge. */
  readonly onScale?: (scale: number) => void;
  /**
   * Shows the problems that keep this version from a preview, where the page
   * lists them (Content's findings): the blocked state's next step. Without
   * it, the blocked state only says so.
   */
  readonly onShowProblems?: () => void;
  /** The task that lists them, when it isn't this one: "Content", from Appearance. */
  readonly problemsIn?: string;
  /** The frame loaded `route`: its ready. */
  readonly onArrived?: (route: string) => void;
  /** The frame moved to `route` itself: its navigated, the frame's claim. */
  readonly onNavigated?: (route: string) => void;
  /** The frame's reader scrolled: its scrolled, the frame's claim. */
  readonly onScrolled?: (position: ScrollPosition) => void;
  /** What a linked pair asks of this frame. */
  readonly handle?: Ref<PreviewSurfaceHandle>;
  /**
   * Click to edit (Studio v1.1, §5.4.2): the frame's edit mode, its picks and focuses, and the
   * labelled outline that follows the piece being edited. Undefined, nothing changes: Look,
   * Compare and /studio/preview stay as they are.
   */
  readonly edit?: EditBridge;
}

/** What a linked pair asks of a frame: false when it has no channel open to take it. */
export interface PreviewSurfaceHandle {
  navigate(route: string): boolean;
  scrollTo(position: ScrollPosition): boolean;
  /**
   * Item focus (#8, Slice 4 item 6): scrolls `anchor`'s section to the top
   * of the frame and outlines it there, from the frame's own `rect`. The
   * frame's document is left as a visitor's: nothing in it changes.
   */
  focus(anchor: string): boolean;
  /** In edit mode, follows `target` with the labelled outline, or stops, with null. */
  track(target: EditTarget | null): boolean;
  /** In edit mode, focuses the first piece with `target`'s field in the frame. */
  focusTarget(target: EditTarget): boolean;
  /** Shows a committed text in the frame at once: true once the frame says it did. */
  show(change: ShowChange): Promise<boolean>;
}

/** How many in-place switches a frame takes a second at most: about 6 full repaints, the photosensitivity ceiling. */
export const SWITCHES_PER_SECOND = 6;

/**
 * The gate an in-place switch goes through: `send` runs at once, or, inside
 * 1/SWITCHES_PER_SECOND of the last one, once that passes, and any more asks
 * in the wait join it, so the latest appearance goes once.
 */
export function createSwitchGate(
  send: () => void,
  clock: Pick<RefreshThrottleOptions, 'now' | 'setTimer' | 'clearTimer'> = {},
): RefreshThrottle {
  return createRefreshThrottle({ run: send, intervalMs: 1000 / SWITCHES_PER_SECOND, ...clock });
}

/** Whether an `appearance` payload is one the protocol takes, so a bad one never goes. */
export const sendableAppearance = (payload: ToFramePayload<'appearance'>) =>
  readMessage(envelope('appearance', payload, 1), TO_FRAME).ok;

/** A box in the surface's own coordinates: the frame's box scaled, plus the frame's offset in the stage. */
export interface StageBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A piece the frame picked or focused, in the surface's coordinates. */
export interface FramePick {
  readonly target: EditTarget;
  readonly box: StageBox;
  /** What the frame showed there: '' for a focus. */
  readonly text: string;
  readonly via: 'pointer' | 'keyboard';
  /** The field's marker is derived: its text may be a part of the value from anywhere in it. */
  readonly derived?: boolean;
}

/** A committed text the frame shows at once: its field, what the frame shows there, and the new text. */
export interface ShowChange {
  readonly field: string;
  readonly was: string;
  readonly text: string;
}

/** What a frame's edit mode lets Studio do: follow a piece with the outline, focus one, show text. */
export interface EditControls {
  /** Follows `target` with the labelled outline, or stops, with null. */
  track(target: EditTarget | null): boolean;
  /** Focuses the first piece with `target`'s field in the frame. */
  focusTarget(target: EditTarget): boolean;
  /**
   * Shows a committed text in the frame at once (the owner's decision, §5.4.2): true once the
   * frame says it did; false when it can't, takes over a second, or loads meanwhile.
   */
  show(change: ShowChange): Promise<boolean>;
}

/**
 * Click to edit's bridge (Studio v1.1, §5.4.2): whether the frame is in edit mode, the tag the
 * tracked piece's outline carries, and what Studio does with a pick and a focus. `controls`, a
 * ref the surface fills, reaches the frame from the far side of the preview's lazy chunk.
 */
export interface EditBridge {
  readonly on: boolean;
  readonly label: string | null;
  onPick(pick: FramePick): void;
  onFocused(pick: FramePick): void;
  /** The tracked piece's box as it moves, or null once it's gone. */
  onBox?(box: StageBox | null): void;
  readonly controls?: Ref<EditControls>;
}

type EditSend = <K extends 'edit' | 'track' | 'focus' | 'show'>(
  type: K,
  payload: ToFramePayload<K>,
) => boolean;

/** Two targets that name the same piece, its copy's index included (the fix-pass check's N1). */
const sameTarget = (a: EditTarget | null, b: EditTarget | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.field === b.field &&
    a.item === b.item &&
    a.section === b.section &&
    a.nth === b.nth);

/**
 * The surface's half of the edit bridge, free of React and the DOM: it sends the frame edit mode
 * as it changes and again after every `ready`, takes picks and focuses into stage coordinates,
 * and moves the outline with the tracked piece's `box`, which a load drops.
 */
export function createEditLink(options: {
  readonly send: EditSend;
  readonly bridge: () => EditBridge | undefined;
  /** The frame's scale, and its offset in the stage. */
  readonly place: () => { readonly scale: number; readonly x: number; readonly y: number };
  readonly outline: (box: StageBox | null) => void;
  /** How long a `show` waits for the frame's answer, in milliseconds. */
  readonly showTimeout?: number;
}) {
  const { send, bridge, place, outline, showTimeout = 1000 } = options;
  let tracked: EditTarget | null = null;
  /** The shows waiting for the frame's answer, each by its field, the oldest first. */
  const asked: Array<{ field: string; answer: (ok: boolean) => void }> = [];
  const answer = (index: number, ok: boolean) => {
    const [waiting] = asked.splice(index, 1);
    waiting?.answer(ok);
  };
  const toStage = (rect: Rect): StageBox => {
    const { scale, x, y } = place();
    return {
      x: x + rect.x * scale,
      y: y + rect.y * scale,
      width: rect.width * scale,
      height: rect.height * scale,
    };
  };
  return {
    /** The frame's document loaded: edit mode goes to it again, and the old outline goes. */
    ready() {
      // A show still waiting is answered no: the new document shows the saved text.
      while (asked.length > 0) answer(0, false);
      outline(null);
      const edit = bridge();
      if (!edit) return;
      send('edit', { on: edit.on });
      if (tracked) send('track', { target: tracked });
    },
    setOn(on: boolean) {
      if (!bridge()) return;
      send('edit', { on });
      if (!on) this.track(null);
    },
    picked({ target, rect, text, via, derived }: ToStudioPayload<'picked'>) {
      const edit = bridge();
      if (edit?.on)
        edit.onPick({ target, box: toStage(rect), text, via, ...(derived ? { derived } : {}) });
    },
    focused({ target, rect }: ToStudioPayload<'focused'>) {
      const edit = bridge();
      if (edit?.on) edit.onFocused({ target, box: toStage(rect), text: '', via: 'keyboard' });
    },
    box({ target, rect }: ToStudioPayload<'box'>) {
      if (!sameTarget(target, tracked)) return;
      const box = rect ? toStage(rect) : null;
      outline(box);
      bridge()?.onBox?.(box);
      if (!rect) tracked = null;
    },
    track(target: EditTarget | null): boolean {
      tracked = target;
      if (!target) outline(null);
      return send('track', { target });
    },
    focus(target: EditTarget): boolean {
      return send('focus', { target });
    },
    show(change: ShowChange): Promise<boolean> {
      return new Promise<boolean>((resolve) => {
        if (!send('show', change)) {
          resolve(false);
          return;
        }
        const waiting = { field: change.field, answer: resolve };
        asked.push(waiting);
        setTimeout(() => {
          const at = asked.indexOf(waiting);
          if (at >= 0) answer(at, false);
        }, showTimeout);
      });
    },
    shown({ field, ok }: ToStudioPayload<'shown'>) {
      const at = asked.findIndex((waiting) => waiting.field === field);
      if (at >= 0) answer(at, ok);
    },
  };
}

/** How tall the outline's tag runs: a piece nearer the stage's top than this has its tag below it. */
const TAG_ROOM = 24;

/** The tracked piece's outline, in the stage's coordinates, tagged with its label. It never fades. */
export function EditOutline({ box, label }: { box: StageBox; label: string | null }) {
  return (
    <div
      className="preview-surface__focus preview-surface__focus--edit"
      aria-hidden="true"
      data-testid="preview-edit-outline"
      {...(box.y < TAG_ROOM ? { 'data-tag': 'below' } : {})}
      style={{
        insetInlineStart: `${box.x}px`,
        insetBlockStart: `${box.y}px`,
        inlineSize: `${box.width}px`,
        blockSize: `${box.height}px`,
      }}
    >
      {label ? <span className="preview-surface__tag">{label}</span> : null}
    </div>
  );
}

/** How long a focused section's outline shows. */
const FOCUS_OUTLINE_MS = 2500;

export type Phase = 'loading' | 'ready' | 'failed' | 'blocked' | 'outdated' | 'expired';

const ANNOUNCEMENTS: Readonly<Record<Phase, string>> = {
  loading: 'Loading the preview.',
  ready: 'Preview ready.',
  failed: 'Preview did not load.',
  blocked: "This version can't be previewed yet.",
  outdated: 'This preview is out of date.',
  expired: 'Preview expired.',
};

/** The parts of the request a new grant needs; the rest the agent applies in place. */
const mintKey = ({ subject, appearance, environment }: MintRequest) =>
  JSON.stringify([subject, appearance ?? null, environment.enhancement]);

/**
 * The fragment a load Studio starts keeps for its new document: the one the frame sent last,
 * while it shows the grant's home page, which every load shows first, so what the fragment picks
 * there (Pull Request's tab) shows again after a save. Another page's stays behind, as the route
 * Studio takes the frame back to carries none, and one the protocol refuses never goes. Studio
 * hands it over with `restore-fragment`, since a src with it would only move to it, not load.
 */
export function reloadFragment(shown: {
  readonly route: string | null;
  readonly fragment: string;
}): string {
  return shown.route === '/' && shown.fragment !== '' && FRAGMENT.test(shown.fragment)
    ? shown.fragment
    : '';
}

/** The sessionStorage key a page that goes keeps its grants' refs under (#7). */
export const LEFT_GRANTS_KEY = 'studio.preview.left-grants';

/**
 * This tab's sessionStorage, as the grant session keeps the refs of the
 * grants a page held as it goes: synchronous, so the write is done before
 * the page is. Only refs, never a token. A duplicated tab gets a copy, but
 * a live page never wrote one, so it carries none. Storage that throws
 * keeps nothing, and the keepalive revoke and the idle limit still bound
 * the grant.
 */
const TAB_LEFT_GRANTS: LeftGrant = {
  keep(ref) {
    try {
      const kept = JSON.parse(sessionStorage.getItem(LEFT_GRANTS_KEY) ?? '[]') as unknown;
      const refs = Array.isArray(kept) ? kept.filter((each) => typeof each === 'string') : [];
      sessionStorage.setItem(LEFT_GRANTS_KEY, JSON.stringify([...refs, ref].slice(-16)));
    } catch {
      // Nothing kept.
    }
  },
  take() {
    try {
      const kept = JSON.parse(sessionStorage.getItem(LEFT_GRANTS_KEY) ?? '[]') as unknown;
      sessionStorage.removeItem(LEFT_GRANTS_KEY);
      return Array.isArray(kept)
        ? kept.filter((each): each is string => typeof each === 'string')
        : [];
    } catch {
      return [];
    }
  },
};

/**
 * `request` as a grant is minted for it: motion held to the owner's system,
 * which the first mint goes out before the controls have read.
 */
const heldRequest = (request: MintRequest): MintRequest => ({
  ...request,
  environment: heldToSystem(request.environment, window.matchMedia(REDUCED_MOTION).matches),
});

/** What a mint asks for now: the frame's request, over its newest subject where it has one. */
const mintOf = ({
  request,
  mintSubject,
}: Pick<PreviewSurfaceProps, 'request' | 'mintSubject'>): MintRequest =>
  heldRequest(mintSubject ? { ...request, subject: mintSubject } : request);

/**
 * Sends a linked pair's move, or a load's kept fragment, over `channel`: false
 * with no channel open, or for a payload the protocol refuses, which reaches
 * the frame never.
 */
function sendSafely<K extends 'navigate' | 'scroll-to' | 'restore-fragment'>(
  channel: StudioChannel | null,
  type: K,
  payload: ToFramePayload<K>,
): boolean {
  try {
    return channel?.send(type, payload) ?? false;
  } catch {
    return false;
  }
}

/** The phases that say nothing went wrong, which a surface that announces only problems keeps quiet. */
const QUIET: ReadonlySet<Phase> = new Set<Phase>(['loading', 'ready']);

/** `text`, as the live region of the surface called `name` says it. */
const announced = (name: string, text: string) => (name === 'Preview' ? text : `${name}: ${text}`);

/** What the live region of the surface called `name` says in `phase`. */
export function announcement(name: string, phase: Phase, which: 'all' | 'problems'): string {
  if (which === 'problems' && QUIET.has(phase)) return '';
  return announced(name, ANNOUNCEMENTS[phase]);
}

/** `name` inside a sentence: First preview becomes first preview. */
const lowered = (name: string) => `${name.charAt(0).toLowerCase()}${name.slice(1)}`;

export function PreviewSurface(props: PreviewSurfaceProps) {
  const { request, sandbox, viewport, title } = props;
  const name = props.name ?? 'Preview';
  const javascript = sandbox !== '';
  const after = useId();
  const stage = useRef<HTMLDivElement | null>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const channel = useRef<StudioChannel | null>(null);
  const session = useRef<GrantSession | null>(null);
  const lifecycle = useRef<FrameLifecycle | null>(null);
  const throttle = useRef<RefreshThrottle | null>(null);
  const latest = useRef({
    props,
    held: null as { grant: string; nonce: string } | null,
    /** Where the reader was, from the frame's last `scrolled`, which a new load comes back to. */
    place: null as ScrollPosition | null,
    /**
     * The frame's URL fragment, from its last `fragment`, which a new load of the same route
     * keeps: what a page's fragment picks, as Pull Request's tab, shows again after a save.
     */
    fragment: '',
    /** The route the frame last said it shows, from its `ready` or its `navigated`. */
    route: null as string | null,
    /** The fragment the load Studio started last keeps, for its document's ready. */
    restore: '',
  });
  /** The appearance the frame was sent last, as JSON, so the same one never goes twice. */
  const sentAppearance = useRef<string | null>(null);
  const switches = useRef<RefreshThrottle | null>(null);
  const scrollSteps = useRef(0);
  useEffect(() => {
    latest.current.props = props;
  });
  const timers = useRef<{
    ready?: ReturnType<typeof setTimeout>;
    hello?: ReturnType<typeof setTimeout>;
  }>({});

  const [phase, setPhase] = useState<Phase>('loading');
  const [blocked, setBlocked] = useState({ diagnostics: 0, kept: false });
  const [link, setLink] = useState<LinkTarget | null>(null);
  const [frameKey, setFrameKey] = useState(0);
  // The stage shows the frame's focus ring while focus is in its document. The iframe's own
  // focus and blur say so out here, and the mark goes on at once, outside React's render,
  // so the ring follows the keyboard in the same frame.
  useEffect(() => {
    const element = frame.current;
    const holder = stage.current;
    if (!element || !holder) return;
    const on = () => holder.setAttribute('data-frame-focus', '');
    const off = () => holder.removeAttribute('data-frame-focus');
    element.addEventListener('focus', on);
    element.addEventListener('blur', off);
    return () => {
      element.removeEventListener('focus', on);
      element.removeEventListener('blur', off);
      off();
    };
  }, [frameKey]);
  const [scale, setScale] = useState(1);
  /** The section item focus asked for, and where the frame says it is, in its own viewport. */
  const focusing = useRef<string | null>(null);
  const [outline, setOutline] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  /** The scale the frame shows at, for picks and the edit outline in stage coordinates. */
  const scaleNow = useRef(1);
  /** The piece being edited's outline, in the stage's coordinates. */
  const [editBox, setEditBox] = useState<StageBox | null>(null);
  const editLink = useRef<ReturnType<typeof createEditLink> | null>(null);
  editLink.current ??= createEditLink({
    send: (type, payload) => channel.current?.send(type, payload) ?? false,
    bridge: () => latest.current.props.edit,
    place: () => {
      const element = frame.current;
      const holder = stage.current;
      const offset =
        element && holder
          ? {
              x: element.getBoundingClientRect().left - holder.getBoundingClientRect().left,
              y: element.getBoundingClientRect().top - holder.getBoundingClientRect().top,
            }
          : { x: 0, y: 0 };
      return { scale: scaleNow.current, ...offset };
    },
    outline: setEditBox,
  });

  const settle = useCallback((next: Phase) => {
    clearTimeout(timers.current.ready);
    setPhase(next);
    if (next === 'ready' || next === 'failed') latest.current.props.onSettled?.();
  }, []);

  /** The environment the agent applies in place, sent after every handshake and each change. */
  const sendEnvironment = useCallback(() => {
    channel.current?.send('environment', latest.current.props.request.environment);
  }, []);

  /**
   * The appearance the frame shows in place, sent when it's new to the
   * frame, and held to SWITCHES_PER_SECOND: one inside the interval waits
   * for it, and the latest goes then.
   */
  const sendAppearance = useCallback(() => {
    // What would go now, or null: the latest appearance, when it's new to the frame.
    const due = () => {
      const shown = latest.current.props.appearance ?? null;
      const open = channel.current;
      if (!shown || !open?.connected) return null;
      const text = JSON.stringify(shown);
      if (text === sentAppearance.current || !sendableAppearance(shown)) return null;
      return { shown, open, text };
    };
    if (!due()) return;
    switches.current ??= createSwitchGate(() => {
      const next = due();
      if (next && next.open.send('appearance', next.shown)) sentAppearance.current = next.text;
    });
    switches.current.request();
  }, []);

  /** Loads the frame of `held` into the current element, its channel opened first. */
  const load = useCallback(
    (held: { grant: string; nonce: string }) => {
      const element = frame.current;
      if (!element) return;
      latest.current.held = held;
      clearTimeout(timers.current.ready);
      clearTimeout(timers.current.hello);
      setPhase('loading');
      if (latest.current.props.sandbox !== '') {
        if (channel.current) channel.current.reset(held.nonce);
        else {
          const { sandbox, previewOrigin } = latest.current.props;
          const origin = frameOrigin(sandbox, previewOrigin);
          channel.current = openStudioChannel({
            iframe: element,
            nonce: held.nonce,
            ...(origin === undefined ? {} : { frameOrigin: origin }),
            on: {
              ready: ({ route }) => {
                // A new document: the fragment a load of this page keeps, first of all, so the
                // panel it picks shows before a focus looks in it; else none, until its own.
                const restore = route === '/' ? latest.current.restore : '';
                latest.current.restore = '';
                latest.current.route = route;
                latest.current.fragment = restore;
                if (restore) sendSafely(channel.current, 'restore-fragment', { hash: restore });
                // Edit mode first, so what the settle asks of the frame (a focus) finds it on.
                editLink.current?.ready();
                settle('ready');
                latest.current.props.onArrived?.(route);
                // Back where the reader was before this load, as the Appearance view keeps it.
                const place = latest.current.place;
                if (latest.current.props.keepPlace && place) {
                  sendSafely(channel.current, 'scroll-to', {
                    anchor: place.anchor,
                    progress: place.progress,
                    seq: (scrollSteps.current += 1),
                  });
                }
              },
              navigated: ({ route }) => {
                // Another page, whose fragment comes after its own ready.
                latest.current.route = route;
                latest.current.fragment = '';
                latest.current.restore = '';
                latest.current.props.onNavigated?.(route);
              },
              fragment: ({ hash }) => {
                latest.current.fragment = hash;
              },
              scrolled: (position) => {
                latest.current.place = position;
                latest.current.props.onScrolled?.(position);
              },
              rect: ({ anchor, rect }) => {
                if (focusing.current !== anchor) return;
                focusing.current = null;
                setOutline(rect);
              },
              picked: (payload) => editLink.current?.picked(payload),
              focused: (payload) => editLink.current?.focused(payload),
              box: (payload) => editLink.current?.box(payload),
              shown: (payload) => editLink.current?.shown(payload),
              status: ({ state }) => {
                if (state === 'ready') settle('ready');
                else if (state === 'version_mismatch') settle('outdated');
                else settle('failed');
              },
              link: ({ href }) =>
                setLink(
                  linkTarget(href, window.location.origin, latest.current.props.previewOrigin),
                ),
              connection: (connected) => {
                if (!connected) return;
                clearTimeout(timers.current.hello);
                sendEnvironment();
                // A new document shows what its grant rendered: the appearance goes to it again.
                sentAppearance.current = null;
                sendAppearance();
                channel.current?.send('sync', {
                  scroll:
                    (latest.current.props.scrollSync ?? false) ||
                    (latest.current.props.keepPlace ?? false),
                });
                if (lifecycle.current) {
                  channel.current?.send('lifecycle', lifecycle.current.current);
                }
              },
            },
          });
        }
      }
      timers.current.ready = setTimeout(() => settle('failed'), READY_TIMEOUT_MS);
      latest.current.restore = reloadFragment(latest.current);
      element.src = frameSource(latest.current.props.previewOrigin, held.grant);
    },
    [sendAppearance, sendEnvironment, settle],
  );

  /** The session ended: blank the frame, close its port, and keep the page. */
  const expire = useCallback(() => {
    clearTimeout(timers.current.ready);
    clearTimeout(timers.current.hello);
    throttle.current?.cancel();
    session.current?.end();
    channel.current?.close();
    channel.current = null;
    latest.current.held = null;
    if (frame.current) frame.current.src = 'about:blank';
    setLink(null);
    setPhase('expired');
  }, []);

  // The grant: minted as the frame mounts, kept, and revoked as it goes.
  useEffect(() => {
    const pending = timers.current;
    const grants = createGrantSession({
      call: studioFetch,
      csrfToken: latest.current.props.csrfToken,
      left: TAB_LEFT_GRANTS,
      latest: () => mintOf(latest.current.props),
      onState: (state) => {
        if (state.kind === 'minting') setPhase((now) => (now === 'expired' ? now : 'loading'));
        else if (state.kind === 'active') load(state);
        else if (state.kind === 'blocked') {
          setBlocked({ diagnostics: state.diagnostics, kept: state.kept !== null });
          setPhase('blocked');
        } else if (state.kind === 'ended') {
          // A grant whose session ended is news to the other tabs: a 401 told them already.
          if (state.announce) announceSignedOut();
          expire();
        } else settle('failed');
      },
    });
    session.current = grants;
    throttle.current = createRefreshThrottle({
      run: () => void grants.mint(mintOf(latest.current.props)),
    });
    void grants.mint(mintOf(latest.current.props));
    // A reload or a closed tab unmounts nothing, so the grant goes with the
    // page, and a page back from the back-forward cache mints a new one.
    const onPageHide = () => grants.leave();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void grants.mint(mintOf(latest.current.props));
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      throttle.current?.cancel();
      grants.stop();
      channel.current?.close();
      channel.current = null;
      clearTimeout(pending.ready);
      clearTimeout(pending.hello);
      switches.current?.cancel();
    };
  }, [expire, load, settle]);

  // A new subject, appearance, or enhancement needs a new grant; a refresh asks for one too.
  const key = mintKey(request);
  const minted = useRef(key);
  const refreshed = useRef(props.refresh);
  useEffect(() => {
    if (key === minted.current && props.refresh === refreshed.current) return;
    minted.current = key;
    refreshed.current = props.refresh;
    throttle.current?.request();
  }, [key, props.refresh]);

  // A mint the store answered version_conflict, a save having moved the draft on while it was out,
  // waits for the page's newest version, which comes as that save answers: it mints again then
  // (grant-session's moved()). A newest version alone never mints, so a save never reloads a frame.
  const newest = JSON.stringify(props.mintSubject ?? request.subject);
  useEffect(() => {
    session.current?.moved();
  }, [newest]);

  // The display mode, contrast, and motion change in place.
  const { displayMode, contrast, motion } = request.environment;
  useEffect(() => {
    sendEnvironment();
  }, [displayMode, contrast, motion, sendEnvironment]);

  // Scroll sync, which a linked pair turns on and off, and a frame that keeps
  // its place needs: sent again after every handshake.
  const scrollSync = (props.scrollSync ?? false) || (props.keepPlace ?? false);
  useEffect(() => {
    channel.current?.send('sync', { scroll: scrollSync });
  }, [scrollSync]);

  // An appearance shown in place goes as it changes.
  const appearanceKey = props.appearance ? JSON.stringify(props.appearance) : '';
  useEffect(() => {
    if (appearanceKey !== '') sendAppearance();
  }, [appearanceKey, sendAppearance]);

  // What a linked pair asks of this frame, over its own channel alone.
  useImperativeHandle(
    props.handle,
    () => ({
      navigate: (route) => sendSafely(channel.current, 'navigate', { route }),
      scrollTo: ({ anchor, progress }) =>
        sendSafely(channel.current, 'scroll-to', {
          anchor,
          progress,
          seq: (scrollSteps.current += 1),
        }),
      focus: (anchor) => {
        focusing.current = anchor;
        return sendSafely(channel.current, 'scroll-to', {
          anchor,
          progress: 0,
          seq: (scrollSteps.current += 1),
        });
      },
      track: (target) => editLink.current?.track(target) ?? false,
      focusTarget: (target) => editLink.current?.focus(target) ?? false,
      show: (change) => editLink.current?.show(change) ?? Promise.resolve(false),
    }),
    [],
  );

  // Edit mode goes to the frame as it changes, and again after every ready (editLink.ready()).
  const editOn = props.edit?.on;
  useEffect(() => {
    if (editOn !== undefined) editLink.current?.setOn(editOn);
  }, [editOn]);
  // The bridge's controls reach the frame from the far side of the preview's lazy chunk.
  useImperativeHandle(
    props.edit?.controls,
    () => ({
      track: (target) => editLink.current?.track(target) ?? false,
      focusTarget: (target) => editLink.current?.focus(target) ?? false,
      show: (change) => editLink.current?.show(change) ?? Promise.resolve(false),
    }),
    [],
  );

  // A focused section's outline fades after a moment, and goes with the frame's next load.
  useEffect(() => {
    if (!outline) return;
    const timer = setTimeout(() => setOutline(null), FOCUS_OUTLINE_MS);
    return () => clearTimeout(timer);
  }, [outline]);

  // JavaScript on or off is a frame of its own, with its own sandbox, for the same grant.
  const wasJavaScript = useRef(javascript);
  useEffect(() => {
    if (wasJavaScript.current === javascript) return;
    wasJavaScript.current = javascript;
    channel.current?.close();
    channel.current = null;
    setFrameKey((count) => count + 1);
  }, [javascript]);
  useEffect(() => {
    if (frameKey === 0) return;
    const held = latest.current.held;
    if (held) load(held);
  }, [frameKey, load]);

  // A load with no valid hello within 2 seconds: ask for the grant's status.
  // A frame with JavaScript off has no port, and counts as ready once it loads.
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const onLoad = () => {
      if (!latest.current.held || element.src === 'about:blank') return;
      if (!javascript) return settle('ready');
      clearTimeout(timers.current.hello);
      timers.current.hello = setTimeout(() => {
        if (!channel.current?.connected) void session.current?.check();
      }, HELLO_TIMEOUT_MS);
    };
    element.addEventListener('load', onLoad);
    return () => element.removeEventListener('load', onLoad);
  }, [frameKey, javascript, settle]);

  // The session ending, here or in another tab.
  useEffect(() => {
    const onAuthRequired = (event: Event) => {
      // Keep the page and its local work: the surface says the session expired.
      event.preventDefault();
      expire();
    };
    window.addEventListener(AUTH_REQUIRED, onAuthRequired);
    const stop = onSignedOut(expire);
    return () => {
      window.removeEventListener(AUTH_REQUIRED, onAuthRequired);
      stop();
    };
  }, [expire]);

  // Its lifecycle: hidden off screen or in a background tab, focused when used last.
  useEffect(() => {
    const element = frame.current;
    const surface = stage.current;
    if (!element || !surface) return;
    const handle = pageLifecycle().register((state) => {
      channel.current?.send('lifecycle', state);
    });
    lifecycle.current = handle;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) handle.setOnScreen(entry.isIntersecting);
    });
    observer.observe(element);
    const used = () => handle.used();
    const onBlur = () => {
      if (document.activeElement === element) handle.used();
    };
    surface.addEventListener('pointerdown', used);
    surface.addEventListener('focusin', used);
    window.addEventListener('blur', onBlur);
    return () => {
      observer.disconnect();
      surface.removeEventListener('pointerdown', used);
      surface.removeEventListener('focusin', used);
      window.removeEventListener('blur', onBlur);
      handle.unregister();
      lifecycle.current = null;
    };
  }, [frameKey]);

  // Fit: the frame scales down to the room it has, its layout width the
  // viewport's. Contained, it fits the room around the stage, width and height.
  // Filled, at a phone's width, it fits across and its viewport's height follows the room's.
  const fill = props.fit === 'fill';
  const contain = props.fit === 'contain' || fill;
  const [fillHeight, setFillHeight] = useState<number | null>(null);
  const shown = fill && fillHeight ? { ...viewport, height: fillHeight } : viewport;
  useEffect(() => {
    const surface = stage.current;
    // The room is the stage's marked ancestor, the split's stage area, else its parent.
    const room = contain
      ? (surface?.closest<HTMLElement>('[data-fit-room]') ?? surface?.parentElement)
      : surface;
    if (!surface || !room) return;
    const resize = () => {
      if (fill) {
        const fitted = fillWithin(innerSize(room).width, innerSize(room).height, viewport);
        setScale(fitted.scale);
        setFillHeight(fitted.height);
        return;
      }
      setFillHeight(null);
      setScale(
        contain
          ? fitWithin(innerSize(room).width, innerSize(room).height, viewport)
          : fitScale(surface.clientWidth, viewport),
      );
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(room);
    return () => observer.disconnect();
  }, [viewport, contain, fill]);
  const onScale = props.onScale;
  useEffect(() => {
    scaleNow.current = scale;
    onScale?.(scale);
  }, [scale, onScale]);

  const retry = () => {
    setPhase('loading');
    void session.current?.mint(mintOf(latest.current.props));
  };
  const openLink = () => {
    if (link) window.open(link.href, '_blank', 'noopener,noreferrer');
    setLink(null);
  };

  return (
    <section className="preview-surface" aria-label={name}>
      <a className="preview-surface__skip" href={`#${after}`}>
        Skip {lowered(name)}
      </a>
      <div
        ref={stage}
        className="preview-surface__stage"
        data-phase={phase}
        aria-busy={phase === 'loading' ? true : undefined}
        style={{
          blockSize: `${Math.ceil(shown.height * scale)}px`,
          ...(contain ? { inlineSize: `${Math.ceil(viewport.width * scale)}px` } : {}),
        }}
      >
        <iframe
          key={frameKey}
          ref={frame}
          className="preview-surface__frame"
          title={title}
          sandbox={sandbox}
          referrerPolicy={FRAME_ATTRIBUTES.referrerPolicy}
          allow={FRAME_ATTRIBUTES.allow}
          style={{
            inlineSize: `${viewport.width}px`,
            blockSize: `${shown.height}px`,
            transform: `scale(${scale})`,
          }}
        />
        {outline && phase === 'ready' ? (
          <div
            className="preview-surface__focus"
            aria-hidden="true"
            data-testid="preview-focus"
            style={{
              insetInlineStart: `${Math.max(0, outline.x) * scale}px`,
              insetBlockStart: `${Math.max(0, outline.y) * scale}px`,
              inlineSize: `${outline.width * scale}px`,
              blockSize: `${Math.min(outline.height, shown.height) * scale}px`,
            }}
          />
        ) : null}
        {editBox && phase === 'ready' && props.edit?.on ? (
          <EditOutline box={editBox} label={props.edit.label} />
        ) : null}
      </div>
      {phase === 'failed' ? (
        // An alert, so a failure says so the moment it happens, whatever loaded around it.
        <div className="preview-surface__state" role="alert">
          <p className="studio-label">Preview did not load</p>
          <button type="button" className="studio-button" onClick={retry}>
            Retry
          </button>
        </div>
      ) : null}
      {phase === 'blocked' ? (
        // With nothing kept, the frame is empty: the notice is all it shows (studio.css centres it).
        <div
          className={
            blocked.kept
              ? 'preview-surface__state'
              : 'preview-surface__state preview-surface__state--alone'
          }
        >
          <p className="studio-label">
            {blocked.diagnostics === 1
              ? 'One problem keeps this version from a preview.'
              : `${blocked.diagnostics} problems keep this version from a preview.`}{' '}
            {blocked.kept
              ? 'The preview shows the last version that worked, and tries again after the next save.'
              : 'The preview tries again after the next save.'}
          </p>
          {props.onShowProblems ? (
            <button type="button" className="studio-button" onClick={props.onShowProblems}>
              {blocked.diagnostics === 1 ? 'Show the problem' : 'Show the problems'}
              {props.problemsIn ? ` in ${props.problemsIn}` : ''}
            </button>
          ) : null}
        </div>
      ) : null}
      {phase === 'outdated' ? (
        <div className="preview-surface__state">
          <p className="studio-label">This preview is out of date.</p>
          <button type="button" className="studio-button" onClick={() => window.location.reload()}>
            Reload Studio
          </button>
        </div>
      ) : null}
      {phase === 'expired' ? (
        <div className="preview-surface__state">
          <p className="studio-label">Preview expired</p>
          <a className="studio-button" href={props.signIn}>
            Sign in again
          </a>
        </div>
      ) : null}
      {link ? (
        <div className="preview-surface__link">
          <p>
            The preview tried to open {link.description}:{' '}
            <span className="preview-surface__href">{link.href}</span>
          </p>
          <button type="button" className="studio-button" onClick={openLink}>
            Open link
          </button>
          <button
            type="button"
            className="studio-button studio-button--quiet"
            onClick={() => setLink(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}
      <p id={after} className="preview-surface__after" tabIndex={-1}>
        End of {lowered(name)}
      </p>
      <p className="preview-surface__live" role="status" aria-live="polite">
        {announcement(name, phase, props.announce ?? 'all')}
      </p>
    </section>
  );
}
