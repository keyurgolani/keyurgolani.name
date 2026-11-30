import {
  BOXES_PER_SECOND,
  editTargetOf,
  FIELD_ATTRIBUTE,
  ITEM_ATTRIBUTE,
  PICKED_TEXT,
  type EditTarget,
  type Rect,
  type ToStudioPayload,
  type ToStudioType,
} from './protocol';

// The frame's edit mode (Studio v1.1, §5.4.2): in Studio's Content, a grant frame's agent turns
// a click, a tap, or Enter on a marked piece into `picked`, with what the piece is, its box and
// its text, and never follows it. The frame never edits text itself. While edit mode is on, the
// marked pieces are the frame's one Tab stop, with the arrows, Home and End between them, and
// every other stop in the page steps out of the order, its own tabindex kept to give back. A
// link outside every marker still goes to the link guard, so the page moves by its own links
// (decision 7). Under `(hover: hover)` a hovered piece shows a dashed outline. While Studio
// tracks a piece, its box follows it at most BOXES_PER_SECOND a second. The channel
// (frame-channel.ts) starts it in a grant's frame alone: Demo has no click to edit (§5.7).

/** How the agent sends Studio a message: the channel's own send. */
export type Send = <K extends ToStudioType>(type: K, payload: ToStudioPayload<K>) => boolean;

export interface EditModeOptions {
  /** Whether a click went to a link, as the link guard reads one. */
  readonly isLink?: (event: MouseEvent) => boolean;
}

export interface EditMode {
  set(on: boolean): void;
  track(target: EditTarget | null): void;
  focus(target: EditTarget): void;
  /** Shows `text` in every element marked with `field`, where each reads `was`; false, and none changed, otherwise. */
  show(field: string, was: string, text: string): boolean;
  stop(): void;
}

const FIELD = `[${FIELD_ATTRIBUTE}]`;
const ITEM = `[${ITEM_ATTRIBUTE}]`;
const SECTION = '[data-section-id]';
/** What Tab stops at, which edit mode takes out of the order while it's on. */
const FOCUSABLE =
  'a[href],area[href],button,input,select,textarea,summary,iframe,[tabindex],[contenteditable]';
const OUTLINE = '2px dashed currentColor';

/** A piece's target, and the element that shows it: its field's marker, else its item's, else its section. */
function locate(element: Element): { readonly target: EditTarget; readonly shown: Element } | null {
  const field = element.closest(FIELD);
  const item = (field ?? element).closest(ITEM);
  const section = element.closest(SECTION);
  const target = editTargetOf(
    field?.getAttribute(FIELD_ATTRIBUTE) ?? null,
    item?.getAttribute(ITEM_ATTRIBUTE) ?? null,
    section?.getAttribute('data-section-id') ?? null,
  );
  if (!target) return null;
  const shown = target.field !== undefined ? field : target.item !== undefined ? item : section;
  return shown ? { target, shown } : null;
}

/** What `element` is for click to edit: the nearest field marker, its nearest item marker, and its section. */
export function targetOf(element: Element): EditTarget | null {
  return locate(element)?.target ?? null;
}

/**
 * The one text node an element's text is, through wrappers of one child each (`<h3><a>Atlas`),
 * or null where its text is split, mixed with an element, or empty: there, showing a new text at
 * once could only guess at what the composition would do, so the frame waits for its reload.
 */
export function textNodeFor(element: Element): Text | null {
  let at: Node = element;
  for (;;) {
    const nodes = at.childNodes;
    if (nodes.length !== 1) return null;
    const only = nodes[0]!;
    if (only.nodeType === 3) return (only as Text).data === '' ? null : (only as Text);
    if (only.nodeType !== 1) return null;
    at = only;
  }
}

/** The piece a roving key moves to from `at` of `count`, or null for a key that moves nothing. */
export function nextPiece(count: number, at: number, key: string): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowDown':
    case 'ArrowRight':
      return Math.min(at + 1, count - 1);
    case 'ArrowUp':
    case 'ArrowLeft':
      return Math.max(at - 1, 0);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

const rectOf = (element: Element): Rect => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
};

const textOf = (element: Element) =>
  (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, PICKED_TEXT);

/** Whether the page shows `element`: a piece in a closed popover or a hidden span is no stop. */
const shown = (element: Element) => {
  const check = (element as Partial<Element>).checkVisibility;
  if (typeof check === 'function') {
    return check.call(element, { visibilityProperty: true, contentVisibilityAuto: true });
  }
  const rects = (element as Partial<Element>).getClientRects;
  return typeof rects !== 'function' || rects.call(element).length > 0;
};

const modified = (event: MouseEvent | KeyboardEvent) =>
  event.ctrlKey || event.metaKey || event.altKey || ('shiftKey' in event && event.shiftKey);

/** The element an event started at, through open shadow roots. */
function elementOf(event: Event): Element | null {
  const first = (event.composedPath?.()[0] ?? event.target) as Partial<Element> | null;
  return first && typeof first.closest === 'function' ? (first as Element) : null;
}

/**
 * Starts edit mode's listeners in `win`, off until `set(true)`. Started before the link guard's
 * own, so a pick is cancelled before the guard reads the click.
 */
export function startEditMode(win: Window, send: Send, options: EditModeOptions = {}): EditMode {
  let on = false;
  /** The marked pieces in document order, while edit mode is on. */
  let pieces: Element[] = [];
  /** Each element's own tabindex, or null for none, to give back when edit mode goes off. */
  const saved = new Map<Element, string | null>();
  let hovered: { element: HTMLElement; outline: string; offset: string } | null = null;
  let tracked: { target: EditTarget; element: Element | null } | null = null;
  let boxedAt = Number.NEGATIVE_INFINITY;
  let trailing: ReturnType<typeof setTimeout> | undefined;
  let observer: ResizeObserver | null = null;
  const now = () => win.performance.now();

  const rove = (piece: Element) => {
    for (const each of pieces) each.setAttribute('tabindex', each === piece ? '0' : '-1');
  };

  const unhover = () => {
    if (!hovered) return;
    hovered.element.style.outline = hovered.outline;
    hovered.element.style.outlineOffset = hovered.offset;
    hovered = null;
  };

  const set = (next: boolean) => {
    if (next === on) return;
    on = next;
    if (on) {
      pieces = [...win.document.querySelectorAll(FIELD)];
      const stops = [...win.document.querySelectorAll(FOCUSABLE)];
      for (const element of new Set([...pieces, ...stops])) {
        saved.set(element, element.getAttribute('tabindex'));
      }
      for (const stop of stops) stop.setAttribute('tabindex', '-1');
      const first = pieces.find(shown) ?? pieces[0];
      if (first) rove(first);
      return;
    }
    for (const [element, value] of saved) {
      if (value === null) element.removeAttribute('tabindex');
      else element.setAttribute('tabindex', value);
    }
    saved.clear();
    pieces = [];
    unhover();
  };

  const onClick = (event: MouseEvent) => {
    if (!on || event.defaultPrevented || event.button !== 0 || modified(event)) return;
    const element = elementOf(event);
    const found = element ? locate(element) : null;
    if (!found) return;
    // A link outside every marker moves the page, as it does in Look.
    const marked = found.target.field !== undefined || found.target.item !== undefined;
    if (!marked && options.isLink?.(event)) return;
    event.preventDefault();
    event.stopPropagation();
    send('picked', {
      target: found.target,
      rect: rectOf(found.shown),
      text: textOf(found.shown),
      via: 'pointer',
    });
  };

  const onKey = (event: KeyboardEvent) => {
    if (!on || modified(event)) return;
    const active = win.document.activeElement;
    if (!active || !pieces.includes(active)) return;
    if (event.key === 'Enter') {
      const found = locate(active!);
      if (!found) return;
      event.preventDefault();
      send('picked', {
        target: found.target,
        rect: rectOf(found.shown),
        text: textOf(found.shown),
        via: 'keyboard',
      });
      return;
    }
    // The arrows reach the pieces the page shows now: a details opened since counts, a closed
    // popover's don't.
    const live = pieces.filter((piece) => piece === active || shown(piece));
    const next = nextPiece(live.length, live.indexOf(active), event.key);
    if (next === null) return;
    event.preventDefault();
    const piece = live[next]!;
    rove(piece);
    (piece as HTMLElement).focus();
  };

  const onFocus = (event: FocusEvent) => {
    if (!on) return;
    const element = event.target as Element | null;
    if (!element || !pieces.includes(element)) return;
    rove(element);
    const found = locate(element);
    if (found) send('focused', { target: found.target, rect: rectOf(found.shown) });
  };

  const hoverable = () =>
    typeof win.matchMedia === 'function' && win.matchMedia('(hover: hover)').matches;
  const onOver = (event: PointerEvent) => {
    if (!on || !hoverable()) return;
    const piece = elementOf(event)?.closest(FIELD) as HTMLElement | null | undefined;
    if (!piece || hovered?.element === piece) return;
    unhover();
    hovered = { element: piece, outline: piece.style.outline, offset: piece.style.outlineOffset };
    piece.style.outline = OUTLINE;
    piece.style.outlineOffset = '2px';
  };
  const onOut = (event: PointerEvent) => {
    if (!hovered || elementOf(event)?.closest(FIELD) !== hovered.element) return;
    // Moving onto a part of the piece is still on it.
    if (hovered.element.contains(event.relatedTarget as Node | null)) return;
    unhover();
  };

  /** The first element showing `target`: its field's marker, else its item's, else its section. */
  const find = (target: EditTarget): Element | null => {
    const [name, value] =
      target.field !== undefined
        ? [FIELD_ATTRIBUTE, target.field]
        : target.item !== undefined
          ? [ITEM_ATTRIBUTE, target.item]
          : ['data-section-id', target.section!];
    // An address or a section id holds no quote or backslash (the protocol read it).
    return win.document.querySelectorAll(`[${name}="${value}"]`)[0] ?? null;
  };

  const untrack = () => {
    if (trailing !== undefined) clearTimeout(trailing);
    trailing = undefined;
    observer?.disconnect();
    observer = null;
    tracked = null;
  };

  const sendBox = () => {
    trailing = undefined;
    if (!tracked) return;
    if (!tracked.element?.isConnected) tracked.element = find(tracked.target);
    boxedAt = now();
    const { target, element } = tracked;
    if (!element) {
      send('box', { target, rect: null });
      untrack();
      return;
    }
    send('box', { target, rect: rectOf(element) });
  };

  const onMove = () => {
    if (!tracked) return;
    const wait = boxedAt + 1000 / BOXES_PER_SECOND - now();
    if (wait <= 0) return sendBox();
    trailing ??= setTimeout(sendBox, wait);
  };

  const track = (target: EditTarget | null) => {
    untrack();
    if (!target) return;
    tracked = { target, element: find(target) };
    const Observer = (win as unknown as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    if (typeof Observer === 'function' && tracked.element) {
      observer = new Observer(onMove);
      observer.observe(tracked.element);
    }
    sendBox();
  };

  const focus = (target: EditTarget) => {
    if (!on || target.field === undefined) return;
    const piece = pieces.find((each) => each.getAttribute(FIELD_ATTRIBUTE) === target.field);
    if (!piece) return;
    rove(piece);
    (piece as HTMLElement).focus();
  };

  win.addEventListener('click', onClick, true);
  win.addEventListener('keydown', onKey, true);
  win.addEventListener('focusin', onFocus);
  win.addEventListener('pointerover', onOver);
  win.addEventListener('pointerout', onOut);
  win.addEventListener('scroll', onMove, { capture: true, passive: true });
  win.addEventListener('resize', onMove);

  const show = (field: string, was: string, text: string) => {
    // A field's address holds no quote or backslash (the protocol read it).
    const marked = [...win.document.querySelectorAll(`[${FIELD_ATTRIBUTE}="${field}"]`)];
    const nodes = marked.map(textNodeFor);
    if (nodes.length === 0 || nodes.some((node) => node === null || node.data !== was))
      return false;
    for (const node of nodes) node!.data = text;
    return true;
  };

  return {
    set,
    track,
    focus,
    show,
    stop() {
      set(false);
      untrack();
      win.removeEventListener('click', onClick, true);
      win.removeEventListener('keydown', onKey, true);
      win.removeEventListener('focusin', onFocus);
      win.removeEventListener('pointerover', onOver);
      win.removeEventListener('pointerout', onOut);
      win.removeEventListener('scroll', onMove, { capture: true });
      win.removeEventListener('resize', onMove);
    },
  };
}
