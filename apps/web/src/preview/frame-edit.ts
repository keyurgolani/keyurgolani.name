import {
  BOXES_PER_SECOND,
  CONTROL_ATTRIBUTE,
  COPY_ATTRIBUTE,
  DERIVED_ATTRIBUTE,
  editTargetOf,
  FIELD_ATTRIBUTE,
  ITEM_ATTRIBUTE,
  MAX_NTH,
  PICKED_TEXT,
  type EditTarget,
  type Rect,
  type ToStudioPayload,
  type ToStudioType,
} from './protocol';

// The frame's edit mode (Studio v1.1, §5.4.2): in Studio's Content, a grant frame's agent turns
// a click, a tap, or Enter on a marked piece into `picked`, with what the piece is, its box and
// its text, and never follows it. The frame never edits text itself, but shows a committed text
// where every marker of its field reads one plain text node, none derived. While edit mode is
// on, the frame is one Tab stop, with the arrows, Home and End between its stops in document
// order: the field markers, the item markers, the sections, and the page's own controls outside
// every marker; every other stop steps out of the order, its own tabindex kept to give back. A
// click or a key on one of the page's controls outside every marker is the page's (a fold opens,
// a link goes to the link guard: decision 7, the review's I2); a click on a section's bare space
// opens the section. A copy the page makes at runtime (data-studio-copy) is no stop and no
// lookup. Under `(hover: hover)` a hovered piece shows a dashed outline. While Studio tracks a
// piece, the one picked or focused, its box follows it at most BOXES_PER_SECOND a second. The
// channel (frame-channel.ts) starts it in a grant's frame alone: Demo has no click to edit (§5.7).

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
/** The page's own controls a key reaches: native ones, and one the composition flags. */
const CONTROL_STOP = `a[href],area[href],button,summary,input,select,textarea,[popovertarget],[role="button"],[role="tab"],[role="switch"],[${CONTROL_ATTRIBUTE}]`;
/** The page's own controls a click reaches: a label's too, which works its control. */
const CONTROL = `${CONTROL_STOP},label`;
/** Single-line fields whose Left, Right, Home and End move a caret: Up and Down rove from them. */
const CARET = new Set(['text', 'search', 'email', 'url', 'tel', 'password']);
/** Fields that move no caret and step no value: the arrows rove from them. */
const PLAIN = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'color', 'file']);

/**
 * Which keys a control of the page's keeps for itself (the fix-pass check's N5): a text area's
 * and a list box's every arrow, Home and End; a single-line field's Left, Right, Home and End; a
 * number's, a date's or a range's every arrow, which step its value; a checkbox's, a radio's or
 * a button's none.
 */
function ownKeys(element: Element): 'all' | 'caret' | null {
  if (element.matches('textarea') || element.matches('select')) return 'all';
  if (!element.matches('input')) return null;
  const type = (element.getAttribute('type') ?? 'text').toLowerCase();
  return CARET.has(type) ? 'caret' : PLAIN.has(type) ? null : 'all';
}
/** What edit mode's stops are, in document order. */
const STOPS = `${FIELD},${ITEM},${SECTION},${CONTROL_STOP}`;
const OUTLINE = '2px dashed currentColor';
/** How often the page may take an element's tabindex back from edit mode before it's left to the page. */
const MAX_RETAKEN = 50;

/** The attribute and the value a target's element is found by: its field's, else its item's, else its section's. */
const keyOf = (target: EditTarget): readonly [string, string] =>
  target.field !== undefined
    ? [FIELD_ATTRIBUTE, target.field]
    : target.item !== undefined
      ? [ITEM_ATTRIBUTE, target.item]
      : ['data-section-id', target.section!];

/** Every element with `target`'s address, in document order, the copies the page made at runtime left out. */
function copiesOf(root: Pick<Document, 'querySelectorAll'>, target: EditTarget): Element[] {
  const [name, value] = keyOf(target);
  // An address or a section id holds no quote or backslash (the protocol read it).
  return [...root.querySelectorAll(`[${name}="${value}"]`)].filter((each) => !isCopy(each));
}

/**
 * A piece's target, and the element that shows it: its field's marker, else its item's, else its
 * section. The target says which copy of its address the element is, past the first.
 */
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
  if (!shown) return null;
  const owner = shown.ownerDocument as Document | null | undefined;
  const nth = owner && !isCopy(shown) ? copiesOf(owner, target).indexOf(shown) : 0;
  return { target: nth > 0 && nth <= MAX_NTH ? { ...target, nth } : target, shown };
}

/** Two targets that name the same piece, its copy's index included. */
const sameTarget = (a: EditTarget, b: EditTarget) =>
  a.field === b.field && a.item === b.item && a.section === b.section && a.nth === b.nth;

/** A copy the page made at runtime: its text is shown, but it's no stop and no lookup. */
const isCopy = (element: Element) => element.hasAttribute(COPY_ATTRIBUTE);

/** Inside a field or an item marker, the element itself counted. */
const inMarker = (element: Element) =>
  element.closest(FIELD) !== null || element.closest(ITEM) !== null;

/** What a stop is: a piece Studio edits or opens, a control of the page's own, or no stop. */
function stopKind(element: Element): 'piece' | 'control' | null {
  if (element.matches(FIELD)) return isCopy(element) ? null : 'piece';
  if (element.matches(ITEM) || element.matches(SECTION)) return 'piece';
  return element.matches(CONTROL_STOP) && !inMarker(element) ? 'control' : null;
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
  /** Edit mode's stops in document order, while it's on: pieces and the page's controls. */
  let stops: Element[] = [];
  /** Each element's own tabindex, or null for none, to give back when edit mode goes off. */
  const saved = new Map<Element, string | null>();
  let hovered: { element: HTMLElement; outline: string; offset: string } | null = null;
  let tracked: { target: EditTarget; element: Element | null } | null = null;
  /** The piece last picked or focused, and its target: tracking and focus go back to it while it's there. */
  let last: { element: Element; target: EditTarget } | null = null;
  let boxedAt = Number.NEGATIVE_INFINITY;
  let trailing: ReturnType<typeof setTimeout> | undefined;
  let observer: ResizeObserver | null = null;
  /** The stop that holds the frame's one Tab stop, while edit mode is on. */
  let current: Element | null = null;
  /** Hears the page change its Tab stops while edit mode is on (heard, below). */
  let watcher: MutationObserver | null = null;
  /** The tabindex values edit mode wrote that the watcher hasn't heard yet, each element's in order. */
  const written = new Map<Element, string[]>();
  /** How many times the page took each element's tabindex back while edit mode was on. */
  const retaken = new Map<Element, number>();
  const now = () => win.performance.now();

  /** Gives `element` the tabindex `value` where it hasn't it, so the watcher hears it as edit mode's. */
  const write = (element: Element, value: string) => {
    if (element.getAttribute('tabindex') === value) return;
    if (watcher) written.set(element, [...(written.get(element) ?? []), value]);
    element.setAttribute('tabindex', value);
  };

  const rove = (stop: Element) => {
    current = stop;
    for (const each of stops) write(each, each === stop ? '0' : '-1');
  };

  /** The page's stops in document order, each element's own tabindex kept to give back. */
  const gather = (): Element[] => {
    stops = [...win.document.querySelectorAll(STOPS)].filter((each) => stopKind(each) !== null);
    const others = [...win.document.querySelectorAll(FOCUSABLE)];
    for (const element of new Set([...stops, ...others])) {
      if (!saved.has(element)) saved.set(element, element.getAttribute('tabindex'));
    }
    return others;
  };

  /** The frame's stop as edit mode starts: its first field the page shows, what a Tab into the frame is for. */
  const firstStop = () =>
    stops.find((each) => each.matches(FIELD) && shown(each)) ?? stops.find(shown) ?? stops[0];

  /**
   * What the page did to its Tab stops while edit mode is on, as a composition's script that runs
   * once edit mode is on does: Pull Request's review makes its tabs a tab list, its current tab a
   * Tab stop (PR #336's draft run). A value the page gives is the one to give back; the frame
   * stays one Tab stop, on the stop it had; a control the page adds or takes away joins or leaves
   * the stops. An element whose tabindex the page keeps taking back is left to it.
   */
  const heard = (records: MutationRecord[]) => {
    if (!on) return;
    let changed = false;
    const before = new Map<Element, (string | null)[]>();
    for (const record of records) {
      if (record.type === 'childList') {
        const nodes = [...record.addedNodes, ...record.removedNodes];
        if (nodes.some((node) => node.nodeType === 1)) changed = true;
      } else if (record.attributeName === 'tabindex') {
        const element = record.target as Element;
        before.set(element, [...(before.get(element) ?? []), record.oldValue]);
      }
    }
    let taken = false;
    for (const [element, olds] of before) {
      // What each write left: the value the next one found, and the last one's, what's there now.
      const values = [...olds.slice(1), element.getAttribute('tabindex')];
      const mine = written.get(element) ?? [];
      for (const value of values) {
        if (mine.length > 0 && mine[0] === value) {
          mine.shift();
          continue;
        }
        saved.set(element, value);
        retaken.set(element, (retaken.get(element) ?? 0) + 1);
        taken = true;
      }
      if (mine.length > 0) written.set(element, mine);
      else written.delete(element);
    }
    if (!changed && !taken) return;
    const others = changed ? gather() : [...win.document.querySelectorAll(FOCUSABLE)];
    const settle = (element: Element, value: string) => {
      if ((retaken.get(element) ?? 0) <= MAX_RETAKEN) write(element, value);
    };
    for (const other of others) if (!stops.includes(other)) settle(other, '-1');
    const stop = current?.isConnected && stops.includes(current) ? current : firstStop();
    if (!stop) return;
    current = stop;
    for (const each of stops) settle(each, each === stop ? '0' : '-1');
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
      for (const other of gather()) write(other, '-1');
      const first = firstStop();
      if (first) rove(first);
      const Watcher = (win as unknown as { MutationObserver?: typeof MutationObserver })
        .MutationObserver;
      if (typeof Watcher === 'function') {
        watcher = new Watcher(heard);
        watcher.observe(win.document, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['tabindex'],
          attributeOldValue: true,
        });
      }
      return;
    }
    watcher?.disconnect();
    watcher = null;
    written.clear();
    retaken.clear();
    current = null;
    for (const [element, value] of saved) {
      if (value === null) element.removeAttribute('tabindex');
      else element.setAttribute('tabindex', value);
    }
    saved.clear();
    stops = [];
    last = null;
    unhover();
  };

  const pick = (found: { target: EditTarget; shown: Element }, via: 'pointer' | 'keyboard') => {
    last = { element: found.shown, target: found.target };
    send('picked', {
      target: found.target,
      rect: rectOf(found.shown),
      text: textOf(found.shown),
      via,
      // A derived field's text may be a later part of its value (the fix-pass check's N1).
      ...(found.target.field !== undefined && found.shown.hasAttribute(DERIVED_ATTRIBUTE)
        ? { derived: true as const }
        : {}),
    });
  };

  const onClick = (event: MouseEvent) => {
    if (!on || event.defaultPrevented || event.button !== 0 || modified(event)) return;
    const element = elementOf(event);
    const found = element ? locate(element) : null;
    if (!element || !found) return;
    // A link or another control of the page's outside every marker is the page's: a link moves
    // the page, as it does in Look, a fold opens.
    const marked = found.target.field !== undefined || found.target.item !== undefined;
    if (!marked && (options.isLink?.(event) || element.closest(CONTROL) !== null)) return;
    event.preventDefault();
    event.stopPropagation();
    pick(found, 'pointer');
  };

  const onKey = (event: KeyboardEvent) => {
    if (!on || modified(event)) return;
    const active = win.document.activeElement;
    if (!active || !stops.includes(active)) return;
    const control = stopKind(active) === 'control';
    if (event.key === 'Enter') {
      // Enter on a control of the page's is its own: a summary opens its fold.
      if (control) return;
      const found = locate(active);
      if (!found) return;
      event.preventDefault();
      pick(found, 'keyboard');
      return;
    }
    // A field's own keys move its caret or step its value.
    const own = control ? ownKeys(active) : null;
    if (own === 'all' || (own === 'caret' && event.key !== 'ArrowUp' && event.key !== 'ArrowDown'))
      return;
    // The arrows reach the stops the page shows now: a details opened since counts, a closed
    // popover's don't.
    const live = stops.filter((stop) => stop === active || shown(stop));
    const from = live.indexOf(active);
    const next = nextPiece(live.length, from, event.key);
    if (next === null) return;
    // The key is edit mode's: the page's own widget that roves its arrows never sees it (the
    // Phase 3 review's I1), as this listener runs at the window, in capture.
    event.preventDefault();
    event.stopPropagation();
    // A stop focus can't land on (a piece that hides as focus leaves its control) is passed over,
    // on the way the key goes; none lands, and focus stays where it was (I2).
    const step =
      event.key === 'ArrowDown' || event.key === 'ArrowRight' || event.key === 'Home' ? 1 : -1;
    for (let at = next; at >= 0 && at < live.length && at !== from; at += step) {
      const stop = live[at]!;
      rove(stop);
      (stop as HTMLElement).focus();
      if (win.document.activeElement === stop) return;
    }
    rove(active);
  };

  /**
   * Focus left the frame's stops for nothing (the piece it was on hid): the frame's one Tab stop
   * goes back to the piece last focused, where the page shows it, else to the first it shows, so
   * no tabindex is left on a hidden element (the Phase 3 review's I2).
   */
  const onFocusOut = (event: FocusEvent) => {
    if (!on || event.relatedTarget !== null) return;
    const left = event.target as Element | null;
    if (!left || !stops.includes(left)) return;
    win.setTimeout(() => {
      if (!on) return;
      const now = win.document.activeElement;
      if (now && now !== win.document.body && now !== win.document.documentElement) return;
      if (shown(left)) return;
      const back =
        last && last.element.isConnected && shown(last.element) && stops.includes(last.element)
          ? last.element
          : stops.find(shown);
      if (back) rove(back);
    }, 0);
  };

  const onFocus = (event: FocusEvent) => {
    if (!on) return;
    const element = event.target as Element | null;
    if (!element || !stops.includes(element)) return;
    rove(element);
    if (stopKind(element) !== 'piece') return;
    const found = locate(element);
    if (!found) return;
    last = { element, target: found.target };
    send('focused', { target: found.target, rect: rectOf(found.shown) });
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

  /**
   * The element showing `target`: the piece last picked or focused, while it's there, where it's
   * that target, its copy's index too; else, as after a reload, the copy the index names (the
   * fix-pass check's N1), where the page shows it; else the first shown copy that the page
   * didn't make at runtime, else the first such copy.
   */
  const find = (target: EditTarget): Element | null => {
    if (last?.element.isConnected && sameTarget(last.target, target)) return last.element;
    const copies = copiesOf(win.document, target);
    const named = copies[target.nth ?? 0];
    return named && shown(named) ? named : (copies.find(shown) ?? named ?? null);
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
    // A copy the lookup fell back to says which copy it is: after a reload that lost the one
    // Studio tracks, it moves nothing there (the fix-pass check's N1).
    const own = locate(element)?.target;
    const named =
      !own || (own.field === target.field && own.item === target.item && own.nth === target.nth);
    send('box', { target: named ? target : own, rect: rectOf(element) });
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
    if (!on) return;
    const piece = find(target);
    if (!piece || !stops.includes(piece)) return;
    const was = stops.find((stop) => stop.getAttribute('tabindex') === '0');
    rove(piece);
    (piece as HTMLElement).focus();
    // Where focus can't land, the frame's Tab stop stays on a piece the page shows (I2).
    if (win.document.activeElement === piece) return;
    const back = was && shown(was) ? was : stops.find(shown);
    if (back) rove(back);
  };

  win.addEventListener('click', onClick, true);
  win.addEventListener('keydown', onKey, true);
  win.addEventListener('focusin', onFocus);
  win.addEventListener('focusout', onFocusOut);
  win.addEventListener('pointerover', onOver);
  win.addEventListener('pointerout', onOut);
  win.addEventListener('scroll', onMove, { capture: true, passive: true });
  win.addEventListener('resize', onMove);

  const show = (field: string, was: string, text: string) => {
    // A field's address holds no quote or backslash (the protocol read it). A runtime copy shows
    // the text too; a marker whose text the composition derives waits for the reload.
    const marked = [...win.document.querySelectorAll(`[${FIELD_ATTRIBUTE}="${field}"]`)];
    if (marked.some((each) => each.hasAttribute(DERIVED_ATTRIBUTE))) return false;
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
      win.removeEventListener('focusout', onFocusOut);
      win.removeEventListener('pointerover', onOver);
      win.removeEventListener('pointerout', onOut);
      win.removeEventListener('scroll', onMove, { capture: true });
      win.removeEventListener('resize', onMove);
    },
  };
}
