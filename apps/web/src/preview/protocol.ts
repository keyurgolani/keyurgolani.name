import * as z from '@portfolio/schema/zod';
import { isSectionId } from '@portfolio/schema/ids';
import {
  CONTROL_ATTRIBUTE,
  COPY_ATTRIBUTE,
  DERIVED_ATTRIBUTE,
  FIELD_ATTRIBUTE,
  ITEM_ATTRIBUTE,
  MAX_ADDRESS,
  parseFieldAddress,
} from '@portfolio/variant-contract/field-address';

// The frame reads the markers by these names (frame-edit.ts), through the protocol: the agent
// imports nothing else of the contract.
export { CONTROL_ATTRIBUTE, COPY_ATTRIBUTE, DERIVED_ATTRIBUTE, FIELD_ATTRIBUTE, ITEM_ATTRIBUTE };

// The preview's message protocol (#7, Slice 3): every message between Studio
// and a preview frame, as one zod schema both sides read with. A message is
// an envelope, { protocol: 'kgn-preview', version: 1, seq, type, payload },
// and each side numbers its own from 1.
//
// The handshake goes between the windows. A frame's document has an opaque
// origin, so its messages arrive with origin "null" and Studio tells its
// frame by the window instead: on every load the agent posts `hello` to
// window.parent, for Studio's origin alone, with the frame's channel nonce
// (the grant's, which the server renders, or the one Studio put in a local
// shell's fragment) and an id its document makes for itself, and posts it
// again a few times over the next seconds. Studio takes it only from that
// frame's own contentWindow, with that frame's current nonce, and answers
// `connect` with a MessagePort. The agent takes `connect` only from
// window.parent, from Studio's origin. Everything else goes over the port.
//
// Each side drops what it doesn't take, with no side effect, and counts it:
// a message from the wrong window or origin, with the wrong nonce, not this
// protocol, another version, a type that side doesn't take, over its size,
// or with a payload its schema refuses. Nothing here touches the DOM, so
// both sides and Node tests read with the same code.

/** A schema made the first time it's asked for, so loading this module builds none (#9). */
function once<T>(make: () => T): () => T {
  let made: T | undefined;
  return () => (made ??= make());
}

/**
 * A table of message schemas, each made the first time it's read, so a page
 * that loads this module and reads no message yet, like Demo Studio on its
 * first load, builds none of them (#9). It reads as the plain object did:
 * the same own keys, each giving its schema.
 */
function table<T extends Record<string, z.ZodTypeAny>>(makers: {
  readonly [K in keyof T]: () => T[K];
}): Readonly<T> {
  const built = {} as T;
  for (const key of Object.keys(makers) as Array<keyof T & string>) {
    Object.defineProperty(built, key, { enumerable: true, get: once(makers[key]) });
  }
  return Object.freeze(built);
}

export const PROTOCOL = 'kgn-preview';
export const PROTOCOL_VERSION = 1;

const KIB = 1024;
const MIB = 1024 * KIB;

/** What a message may hold (Slice 3, item 4). sizeOf() says how a message is measured. */
export const LIMITS = Object.freeze({
  /** Any message but a local `document`, and an `asset` but its blob. */
  message: 64 * KIB,
  /** A local `document`: its sources, selection, media document, and snapshots. */
  document: 4 * MIB,
  /** One `asset`'s blob. */
  blob: 20 * MIB,
  /** Everything one frame takes in `document` and `asset` messages, all told. */
  frame: 100 * MIB,
});

/** The most `scrolled` messages a frame sends, and Studio takes, in any second. */
export const SCROLLED_PER_SECOND = 10;

/**
 * The most `navigated` messages Studio takes in any second (#7). A frame
 * sends one as each of its loads starts, so a reader never comes near it,
 * and a linked pair passes no more than this on.
 */
export const NAVIGATED_PER_SECOND = 10;

/** Why a side dropped a message. */
export const DROP_REASONS = [
  /** From a window that isn't the other side's. */
  'source',
  /**
   * From an origin that isn't the other side's: a `connect` not from
   * Studio's, or a `hello` not from a frame's own origin, when it has one.
   */
  'origin',
  /** A `hello` with a nonce that isn't the frame's current one. */
  'nonce',
  /** Not an envelope of this protocol. */
  'envelope',
  /** This protocol, another version. */
  'version',
  /** A type this side doesn't take, here or in its mode. */
  'type',
  /** Over its size limit, or past the frame's total. */
  'size',
  /** A payload its schema refuses, or anything but plain data. */
  'payload',
  /** A message this side doesn't take now, such as a `connect` before its `hello`. */
  'state',
  /** A `scrolled` past SCROLLED_PER_SECOND, or a `navigated` past NAVIGATED_PER_SECOND. */
  'rate',
] as const;
export type DropReason = (typeof DROP_REASONS)[number];

/** One dropped message, as the test hook sees it. */
export interface PreviewDrop {
  readonly side: 'studio' | 'frame';
  readonly reason: DropReason;
  /** Its type, once the envelope said one. */
  readonly type?: string;
}

declare global {
  /**
   * Set by tests to see every message either side drops, as the kit's
   * __portfolioFailEnhancements is set to make enhancements fail. Unset, a
   * drop costs nothing but its count.
   */
  var __kgnPreviewDrop: ((drop: PreviewDrop) => void) | undefined;
}

/** Tells the test hook, when a test set one, that `drop` happened. */
export function reportDrop(drop: PreviewDrop): void {
  const hook = globalThis.__kgnPreviewDrop;
  if (typeof hook === 'function') hook(drop);
}

/** A channel nonce, or a document's own id: 128 random bits in base64url, as a grant's nonce is minted. */
export const TOKEN = /^[A-Za-z0-9_-]{22}$/;
const Token = once(() => z.string().regex(TOKEN));

/** A section id, which `scroll-to`, `scrolled`, and `rect` name. #10 adds item ids. */
const Anchor = once(() => z.string().refine(isSectionId));

/** Where a fraction of the way through its anchor is: 0 at its top, 1 at its end. */
const Progress = once(() => z.number().min(0).max(1));

/**
 * A frame's URL fragment as `fragment` carries it: none, or `#` and an id of the kind a page's
 * own in-page links name, as Pull Request's tabs do (#pr--files). Anything else is none.
 */
export const FRAGMENT = /^(?:#[A-Za-z0-9_-]{1,128})?$/;
const Fragment = once(() => z.string().regex(FRAGMENT));
/** A fragment `restore-fragment` puts back: one, never none. */
const SomeFragment = once(() => Fragment().min(2));

const PATH_SEGMENT = /^[A-Za-z0-9._~!$&'()*+,;=:@%-]+$/;
/** A dot segment, spelled out or percent-encoded, which URL parsing would resolve away. */
const DOT_SEGMENT = /^(?:\.|%2e){1,2}$/i;

/**
 * Whether `route` is a path below a frame's link base: `/`, or `/` then
 * path segments, with no empty or dot segment and no query or fragment, so
 * it names the same place under any base.
 */
export function isRoute(route: string): boolean {
  if (route === '/') return true;
  if (!route.startsWith('/') || route.length > 1024) return false;
  return route
    .slice(1)
    .split('/')
    .every((segment) => PATH_SEGMENT.test(segment) && !DOT_SEGMENT.test(segment));
}
const Route = once(() => z.string().refine(isRoute));

/** The schemes a `link` may name, which Studio may open on an explicit click. */
const LINK_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:']);
const LinkHref = once(() =>
  z
    .string()
    .max(2048)
    .refine((href) => {
      try {
        return LINK_SCHEMES.has(new URL(href).protocol);
      } catch {
        return false;
      }
    }),
);

/** The frame's environment (Slice 4's controls), as a grant holds it. */
const Environment = once(() =>
  z
    .object({
      displayMode: z.enum(['system', 'light', 'dark', 'high-contrast']),
      contrast: z.enum(['system', 'more']),
      motion: z.enum(['system', 'reduce']),
      enhancement: z.enum(['on', 'off']),
    })
    .strict(),
);

const Coordinate = once(() => z.number().finite().min(-1e7).max(1e7));
const Extent = once(() => z.number().finite().min(0).max(1e7));

/** A box in the frame's viewport, as getBoundingClientRect() gives it. */
const RectSchema = once(() =>
  z.object({ x: Coordinate(), y: Coordinate(), width: Extent(), height: Extent() }).strict(),
);
export type Rect = z.infer<ReturnType<typeof RectSchema>>;

/** A field's or an item's address in a preview render's markers (contract 2.2), as parseFieldAddress reads one. */
const Address = once(() =>
  z
    .string()
    .max(MAX_ADDRESS)
    .refine((address) => parseFieldAddress(address) !== null),
);

/** The most copies of one address a target's index counts to. */
export const MAX_NTH = 9999;

/**
 * What a piece of the page is, for click to edit (Studio v1.1, §5.4.2): the field marker around
 * it, that marker's item, and its section, each the nearest; at least one of them. `nth` says
 * which of the page's elements with its address it is, in document order, a copy the page made
 * at runtime not counted; none for the first. A reload finds that copy again by it.
 */
const Target = once(() =>
  z
    .object({
      field: Address().optional(),
      item: Address().optional(),
      section: Anchor().optional(),
      nth: z.number().int().min(0).max(MAX_NTH).optional(),
    })
    .strict()
    .refine(
      ({ field, item, section }) =>
        field !== undefined || item !== undefined || section !== undefined,
    ),
);
export type EditTarget = z.infer<ReturnType<typeof Target>>;

/** A target from a marker's attributes, each kept only where it reads; null when none does. */
export function editTargetOf(
  field: string | null,
  item: string | null,
  section: string | null,
): EditTarget | null {
  const address = (value: string | null) =>
    value !== null && value.length <= MAX_ADDRESS && parseFieldAddress(value) !== null
      ? value
      : undefined;
  const target = {
    ...(address(field) === undefined ? {} : { field: field! }),
    ...(address(item) === undefined ? {} : { item: item! }),
    ...(section !== null && isSectionId(section) ? { section } : {}),
  };
  return Object.keys(target).length > 0 ? target : null;
}

/** The longest a picked piece's text runs: enough to tell it from the value at its address. */
export const PICKED_TEXT = 200;

/** How many `box` messages the frame sends a second while Studio tracks a piece. */
export const BOXES_PER_SECOND = 10;

/** The longest text a `show` carries, in each of its strings: a field's text as the frame shows it. */
export const SHOWN_TEXT = 8 * KIB;

/** A document a local frame renders, as #4 reads one: its file name, format, and text. */
const SourceDocument = once(() =>
  z
    .object({
      name: z.string().min(1).max(255),
      format: z.enum(['yaml', 'json']),
      text: z.string(),
    })
    .strict(),
);

/** What `hello` carries. */
const HelloSchema = once(() =>
  z
    .object({
      nonce: Token(),
      /** The id the frame's document made for itself when it loaded. */
      instance: Token(),
    })
    .strict(),
);

/** The window messages Studio takes: the handshake's first half. */
export const STUDIO_HANDSHAKE = table({ hello: () => HelloSchema() });

/** The window messages a frame takes: `connect`, which brings the port. */
export const FRAME_HANDSHAKE = table({ connect: () => z.object({}).strict() });

/** What the frame sends Studio over the port (Slice 3, item 3). */
export const TO_STUDIO = table({
  /**
   * The frame rendered and holds its port: the version it renders, a draft
   * grant's pinned version or a local document's, or null for a revision or
   * a fixture, and its route below the link base.
   */
  ready: () =>
    z
      .object({
        renderedVersion: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
        route: Route(),
      })
      .strict(),
  /** The frame is going to `route`: a document load in server mode, a route kept in memory in local mode. */
  navigated: () => z.object({ route: Route() }).strict(),
  /** Where the reader is, while scroll sync is on, at most SCROLLED_PER_SECOND times a second. */
  scrolled: () => z.object({ anchor: Anchor(), progress: Progress() }).strict(),
  /**
   * A grant frame's URL fragment, one its page set itself with no navigation, as Pull Request's
   * tabs do with replaceState, or none: one a link or the reader followed goes as none, since
   * Studio keeps the reader's place its own way, unless it names a tab panel, whose tab it picks.
   * After each ready (or status) when there is one,
   * and after it changes. Studio hands it back with `restore-fragment` to the next document it
   * loads for the same page, so the page shows the same after a save's reload.
   */
  fragment: () => z.object({ hash: Fragment() }).strict(),
  /** A link the frame cancelled instead of following, for Studio to show. */
  link: () =>
    z
      .object({
        href: LinkHref(),
        kind: z.enum(['external', 'live', 'mailto', 'tel', 'download']),
      })
      .strict(),
  /** Where an anchor `scroll-to` named is, in the frame's viewport, for Studio to outline. */
  rect: () => z.object({ anchor: Anchor(), rect: RectSchema() }).strict(),
  /** A state Studio shows instead of the frame's own `ready`. */
  status: () =>
    z
      .object({
        state: z.enum(['ready', 'render_failed', 'unavailable', 'version_mismatch']),
        /** The reference the server log carries for a render failure. */
        correlationId: z
          .string()
          .regex(/^[A-Za-z0-9_-]{1,64}$/)
          .optional(),
      })
      .strict(),
  /**
   * In edit mode, a piece the reader clicked, tapped, or pressed Enter on: what it is, its box in
   * the frame's viewport, its text with the spaces squashed, and how (Studio v1.1, §5.4.2).
   * `derived` says its field's marker is derived (DERIVED_ATTRIBUTE): its text may be a part of
   * the value cut from anywhere in it, so Studio checks the pick against the whole value.
   */
  picked: () =>
    z
      .object({
        target: Target(),
        rect: RectSchema(),
        text: z.string().max(PICKED_TEXT),
        via: z.enum(['pointer', 'keyboard']),
        derived: z.literal(true).optional(),
      })
      .strict(),
  /** In edit mode, the piece that took the keyboard's focus, and its box. */
  focused: () => z.object({ target: Target(), rect: RectSchema() }).strict(),
  /** Where the piece Studio tracks is now, at most BOXES_PER_SECOND a second, or null once it's gone. */
  box: () => z.object({ target: Target(), rect: RectSchema().nullable() }).strict(),
  /** Whether a `show` changed what the frame shows: true, or false and nothing changed. */
  shown: () => z.object({ field: Address(), ok: z.boolean() }).strict(),
});

/** A pack's id, as a boundary's data attribute names it. */
const PackId = once(() => z.string().regex(/^[a-z][a-z0-9-]{0,63}$/));

/**
 * A pack's compiled stylesheet, as the build's registry wrote it under
 * /_portfolio/pack/: its id, then its content hash. Nothing else, so a frame
 * links no other sheet, and none from another origin.
 */
export const PACK_STYLESHEET = /^\/_portfolio\/pack\/([a-z][a-z0-9-]{0,63})\.[0-9a-f]{12}\.css$/;
const PackStylesheet = once(() => z.string().regex(PACK_STYLESHEET));

/** The axes a frame swaps in place: each a pack, its id and its stylesheet. */
const PackSwap = once(() =>
  z
    .object({ id: PackId(), stylesheet: PackStylesheet() })
    .strict()
    .refine(({ id, stylesheet }) => PACK_STYLESHEET.exec(stylesheet)?.[1] === id),
);

/** What Studio sends the frame over the port (Slice 3, item 3). */
export const TO_FRAME = table({
  /** The environment to render under. Slice 4 applies it. */
  environment: () => Environment(),
  /**
   * An appearance to show in place, with no load (owner direction,
   * 2026-10-25): the design language, color scheme, and typography packs,
   * each by its id and its build stylesheet, and the site's display mode.
   * The composition is the document's own, so a change to it loads the
   * frame under a new grant instead.
   */
  appearance: () =>
    z
      .object({
        designLanguage: PackSwap(),
        colorScheme: PackSwap(),
        typography: PackSwap(),
        displayMode: z.enum(['system', 'light', 'dark', 'high-contrast']),
      })
      .strict(),
  /**
   * A Demo Studio sample frame's motion, set in place on its presentation boundary with no load
   * (the Compare grid's heavy slot, kgn-e/compare-perf): `full`, which the frame takes only when
   * neither the site's motion policy nor the reader's own reduced-motion setting reduces it, or
   * `reduced`, which it always takes. Any other value is invalid, so the frame drops it.
   */
  motion: () => z.object({ motion: z.enum(['full', 'reduced']) }).strict(),
  /** Scroll `anchor` into view, `progress` of the way through it, without moving focus. */
  'scroll-to': () =>
    z
      .object({
        anchor: Anchor(),
        progress: Progress(),
        /** The sync step that asked for it, so the scroll it causes isn't sent back. */
        seq: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
      })
      .strict(),
  /** Go to `route` below the link base, and nowhere else. */
  navigate: () => z.object({ route: Route() }).strict(),
  /**
   * The fragment the document before this one had, from its last `fragment`, for a load Studio
   * started for the same page (a save's reload): the agent puts it back with replaceState and a
   * hashchange, as a page's own tab does, on a document with none of its own, before it takes
   * what Studio sends next (edit mode, a focus, a scroll). A src with it would only move to it.
   */
  'restore-fragment': () => z.object({ hash: SomeFragment() }).strict(),
  /** Whether the frame shows and has the user's attention, for #6's runtime to pause on. */
  lifecycle: () =>
    z.object({ state: z.enum(['visible', 'hidden']), focused: z.boolean() }).strict(),
  /** Whether the frame sends `scrolled`: scroll sync, off until Studio turns it on (Slice 5). */
  sync: () => z.object({ scroll: z.boolean() }).strict(),
  /** A local frame's document (Slice 6): #4's sources, the selection, and #10's media and snapshots. */
  document: () =>
    z
      .object({
        sources: z.object({ portfolio: SourceDocument(), site: SourceDocument() }).strict(),
        selection: z.record(z.string().regex(/^[A-Za-z]{1,32}$/), z.string().max(128)),
        media: z.unknown().optional(),
        snapshots: z.record(z.string().regex(/^[a-z][a-z0-9-]{0,31}$/), z.unknown()).optional(),
      })
      .strict(),
  /** One local image or file (Slice 6), by `media[].source` for an import or its rendition path otherwise. */
  asset: () =>
    z
      .object({
        key: z.string().min(1).max(1024),
        blob: z.instanceof(Blob).refine((blob) => blob.size <= LIMITS.blob),
      })
      .strict(),
  /**
   * Click to edit's mode (Studio v1.1, §5.4.2): on, the marked pieces are one Tab stop with the
   * arrows between them, and a click, a tap or Enter on one is sent as `picked`, never followed.
   * The frame takes it again after each load's connect, as Studio sends it on every `ready`.
   */
  edit: () => z.object({ on: z.boolean() }).strict(),
  /** Send `box` for the piece `target` names as it moves, or stop, with null. */
  track: () => z.object({ target: Target().nullable() }).strict(),
  /** Focus the first piece with `target`'s field. */
  focus: () => z.object({ target: Target() }).strict(),
  /**
   * Committed text shown at once (the owner's decision, 2026-11-29; §5.4.2): every element
   * marked with `field` takes `text`, where each reads exactly `was` as one text node; else none
   * changes. The frame's next load shows the saved text, which always wins.
   */
  show: () =>
    z
      .object({
        field: Address(),
        was: z.string().max(SHOWN_TEXT),
        text: z.string().max(SHOWN_TEXT),
      })
      .strict(),
});

/** The types only a local frame takes. */
export const LOCAL_ONLY: ReadonlySet<string> = new Set(['document', 'asset']);

/** The types only a sample frame takes: a grant's or a local frame's motion is its environment's. */
export const SAMPLE_ONLY: ReadonlySet<string> = new Set(['motion']);

/**
 * The types only a grant's frame takes: click to edit is the owner's, never Demo's (§5.7), and a
 * save's reload, which `restore-fragment` keeps the page's fragment across, is the owner's too.
 */
export const GRANT_ONLY: ReadonlySet<string> = new Set([
  'edit',
  'track',
  'focus',
  'show',
  'restore-fragment',
]);

type Table = Readonly<Record<string, z.ZodTypeAny>>;
export type ToStudioType = keyof typeof TO_STUDIO;
export type ToFrameType = keyof typeof TO_FRAME;
export type Payload<T extends Table, K extends keyof T> = z.infer<T[K]>;
export type ToStudioPayload<K extends ToStudioType> = Payload<typeof TO_STUDIO, K>;
export type ToFramePayload<K extends ToFrameType> = Payload<typeof TO_FRAME, K>;

/** A message as one side sends it. */
export interface Envelope<K extends string = string, P = unknown> {
  readonly protocol: typeof PROTOCOL;
  readonly version: typeof PROTOCOL_VERSION;
  readonly seq: number;
  readonly type: K;
  readonly payload: P;
}

/** The envelope for `payload`, the sender's `seq`th message. */
export function envelope<K extends string, P>(type: K, payload: P, seq: number): Envelope<K, P> {
  return { protocol: PROTOCOL, version: PROTOCOL_VERSION, seq, type, payload };
}

const Seq = once(() => z.number().int().positive().max(Number.MAX_SAFE_INTEGER));

/** A message read with a table: what it says, or why it was dropped. */
export type Read<T extends Table> =
  | {
      readonly ok: true;
      readonly message: {
        readonly [K in keyof T & string]: {
          readonly type: K;
          readonly seq: number;
          readonly payload: z.infer<T[K]>;
        };
      }[keyof T & string];
    }
  | { readonly ok: false; readonly reason: DropReason; readonly type?: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The nonce a window message carries where `hello` has it, in any version,
 * or undefined. A later version keeps it there, so Studio can tell another
 * version's hello from its frame's current document apart from a message
 * anything else in the frame sent.
 */
export function nonceOf(data: unknown): unknown {
  return isRecord(data) && isRecord(data.payload) ? data.payload.nonce : undefined;
}

/**
 * Reads `data`, a message as it arrived, against `table`, the types this
 * side takes here: the envelope, then the version, the type, the size, and
 * the payload, in that order, so a message's drop reason is the first thing
 * wrong with it.
 */
export function readMessage<T extends Table>(data: unknown, table: T): Read<T> {
  if (!isRecord(data) || data.protocol !== PROTOCOL) return { ok: false, reason: 'envelope' };
  if (data.version !== PROTOCOL_VERSION) return { ok: false, reason: 'version' };
  const { type } = data;
  if (typeof type !== 'string') return { ok: false, reason: 'envelope' };
  if (!Object.hasOwn(table, type)) return { ok: false, reason: 'type', type };
  const limit = type === 'document' ? LIMITS.document : LIMITS.message;
  const size = sizeOf(data, limit, type === 'asset');
  if (size < 0) return { ok: false, reason: 'payload', type };
  if (size > limit) return { ok: false, reason: 'size', type };
  // An asset's blob has its own limit, apart from the message's.
  const blob = isRecord(data.payload) ? data.payload.blob : undefined;
  if (typeof Blob !== 'undefined' && blob instanceof Blob && blob.size > LIMITS.blob) {
    return { ok: false, reason: 'size', type };
  }
  const parsed = envelopeSchema(table, type).safeParse(data);
  if (!parsed.success) return { ok: false, reason: 'payload', type };
  const { seq, payload } = parsed.data as { seq: number; payload: unknown };
  return { ok: true, message: { type, seq, payload } } as Read<T>;
}

const envelopes = new WeakMap<Table, Map<string, z.ZodTypeAny>>();

/** The whole envelope's schema for a `type` message of `table`, made once. */
function envelopeSchema(table: Table, type: string): z.ZodTypeAny {
  let byType = envelopes.get(table);
  if (!byType) envelopes.set(table, (byType = new Map()));
  let schema = byType.get(type);
  if (!schema) {
    schema = z
      .object({
        protocol: z.literal(PROTOCOL),
        version: z.literal(PROTOCOL_VERSION),
        seq: Seq(),
        type: z.literal(type),
        payload: table[type]!,
      })
      .strict();
    byType.set(type, schema);
  }
  return schema;
}

const MAX_DEPTH = 32;

/** The UTF-8 length of `text`, or anything over `budget` once it passes it. */
function utf8Length(text: string, budget: number): number {
  // Every UTF-16 code unit takes at least a byte.
  if (text.length > budget) return budget + 1;
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit < 0x80) bytes += 1;
    else if (unit < 0x800) bytes += 2;
    else if (unit >= 0xd800 && unit < 0xdc00 && i + 1 < text.length) {
      // A surrogate pair is one code point of four bytes.
      bytes += 4;
      i++;
    } else bytes += 3;
    if (bytes > budget) return bytes;
  }
  return bytes;
}

/**
 * The size of `value` as the protocol counts it: the UTF-8 length of every
 * string and key, 8 bytes a number, and 1 for anything else that stands
 * alone. A blob counts nothing where `blobs` lets one in, since its own
 * limit applies, and makes the value invalid anywhere else. -1 for anything
 * but plain data: a cycle or any value reached twice, more than 32 levels,
 * or a value that isn't a string, number, boolean, null, undefined, array,
 * or plain object. Counting stops once it passes `limit`.
 */
export function sizeOf(value: unknown, limit: number, blobs = false): number {
  const seen = new Set<object>();
  let total = 0;
  const stack: Array<{ readonly value: unknown; readonly depth: number }> = [{ value, depth: 0 }];
  while (stack.length > 0) {
    const { value: next, depth } = stack.pop()!;
    if (typeof next === 'string') total += utf8Length(next, limit - total);
    else if (typeof next === 'number') total += 8;
    else if (typeof next === 'boolean' || next === null || next === undefined) total += 1;
    else if (typeof next === 'object') {
      if (depth > MAX_DEPTH || seen.has(next)) return -1;
      seen.add(next);
      if (typeof Blob !== 'undefined' && next instanceof Blob) {
        if (!blobs) return -1;
        continue;
      }
      total += 1;
      if (Array.isArray(next)) {
        // Every item counts at least a byte, a hole too, so a long array is over before it's read.
        if (next.length > limit - total) return limit + 1;
        for (const item of next) stack.push({ value: item, depth: depth + 1 });
      } else {
        const prototype = Object.getPrototypeOf(next);
        if (prototype !== Object.prototype && prototype !== null) return -1;
        for (const key in next) {
          if (!Object.hasOwn(next, key)) continue;
          total += utf8Length(key, limit - total);
          if (total > limit) return total;
          stack.push({ value: (next as Record<string, unknown>)[key], depth: depth + 1 });
        }
      }
    } else return -1;
    if (total > limit) return total;
  }
  return total;
}
