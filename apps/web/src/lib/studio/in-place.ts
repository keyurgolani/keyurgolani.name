import {
  fieldAddress,
  parseFieldAddress,
  RECORD_ROOTS,
  referenceIndexed,
  type AddressSegment,
} from '@portfolio/variant-contract/field-address';
import type { EditTarget } from '~/preview/protocol';
import { shapeAt, labelOf, type ContentShape } from './content-shape';
import type { SourceDocument } from './documents';
import { entryOf, rowFor, type ContentRoute, type DrawerEntry } from './drawer';
import { editField, valueAt, type FieldEdit, type FieldGroup } from './fields';
import {
  namesItsId,
  removeItem,
  rowSummary,
  setTitle,
  setValue,
  type ListEdit,
} from './list-edits';

// Click to edit's two halves in Studio (Studio v1.1, §5.4.2; the Phase 3 plan's decisions 1, 4
// and 5): what a pick in the frame opens, and how Done commits. A pick's address is read into the
// working text (a record by its id, any other list by its index) and checked against the text
// the frame showed: it agrees with the working value, or with the saved one where nothing but
// that item changed since. A text field opens in place, under the drawer's own label; any other
// field, an item's own space and a section open the drawer there; a pick the working text has
// moved past is stale, and the drawer opens on its entry. Done goes through the edits the drawer
// makes (editField, setValue, setTitle, removeItem), so comments, flow lists and the list
// editors' byte rules hold. Framework-free.

export type PickAction =
  | {
      readonly kind: 'edit';
      readonly pointer: string;
      readonly label: string;
      readonly long: boolean;
      readonly value: string;
    }
  | {
      readonly kind: 'drawer';
      readonly route: ContentRoute;
      /** The field to focus once the drawer is there, or null for the row or the section. */
      readonly focus: string | null;
      /** Each row to open on the way, the outermost first. */
      readonly rows: readonly string[];
      readonly why: 'item' | 'section' | 'not-text';
    }
  | { readonly kind: 'stale'; readonly route: ContentRoute }
  | { readonly kind: 'none' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A JSON pointer's segments. */
const segmentsOf = (pointer: string): string[] =>
  pointer === '' ? [] : pointer.slice(1).split('/');
const isIndex = (segment: string | undefined): segment is string =>
  segment !== undefined && /^\d+$/.test(segment);

/**
 * Where `address` is in `data`, as a JSON pointer: a record collection's or the sections' item by
 * its id, any other list's by its index. Null when the id names nothing or an index runs past
 * its list's end.
 */
export function addressPointer(address: string, data: unknown): string | null {
  const segments = parseFieldAddress(address);
  if (!segments) return null;
  const path: AddressSegment[] = [];
  let at: unknown = data;
  let next = 0;
  const root = String(segments[0]);
  if ((RECORD_ROOTS as readonly string[]).includes(root) && segments.length > 1) {
    const list = isRecord(data) ? data[root] : undefined;
    const index = Array.isArray(list)
      ? list.findIndex((record) => isRecord(record) && record.id === segments[1])
      : -1;
    if (index < 0) return null;
    path.push(root, index);
    at = (list as unknown[])[index];
    next = 2;
  }
  for (const segment of segments.slice(next)) {
    if (typeof segment === 'number') {
      if (!Array.isArray(at) || segment >= at.length) return null;
      at = at[segment];
    } else at = isRecord(at) ? at[segment] : undefined;
    path.push(segment);
  }
  // Keys are letters and digits, ids lower-case words: nothing in a pointer to escape.
  return `/${path.join('/')}`;
}

/** Inline and block Markdown as its words. */
function plain(text: string): string {
  return text
    .replace(/^[ \t]*(?:#{1,6}|>|[-*+]|\d+[.)])[ \t]+/gm, '')
    .replace(/!\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')
    .replace(/[*_`~]+/g, '');
}

/** Text as a pick compares it: its words, lower case, punctuation as spaces. */
const words = (text: string) =>
  plain(text)
    .toLocaleLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, ' ')
    .trim();

/** How much of a value a pick compares: a card may cut the rest. */
const COMPARED = 24;

/**
 * Whether the text a frame showed agrees with `value`: their first 24 normalized characters, or
 * one is the other's start, so a cut or a prefix the composition adds still agrees.
 */
function agrees(text: string, value: unknown): boolean {
  const shown = words(text);
  const held = words(
    typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '',
  );
  if (shown === '' || held === '') return shown === held;
  return (
    shown.slice(0, COMPARED) === held.slice(0, COMPARED) ||
    shown.startsWith(held) ||
    held.startsWith(shown)
  );
}

/** A value's sentences, as a pick compares them: each ends at a stop and the space after it. */
const sentencesOf = (text: string) =>
  plain(text)
    .split(/(?<=[.!?\u3002\uff01\uff1f])\s+/u)
    .map(words)
    .filter((each) => each !== '');

/**
 * Whether a derived piece's text is a part of `value` (Studio v1.1, §5.4.2; the fix-pass check's
 * N1): a composition shows a value's later part, a lede's rest or a paragraph of a split field,
 * marked derived. Its words are anywhere in the value, and at least three of them or one of the
 * value's sentences, the floor the mark sweep holds a part to, so a word or two in common is no
 * match. Text cut at PICKED_TEXT may end inside a word.
 */
function holds(text: string, value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const shown = words(text);
  if (shown === '' || !` ${words(value)}`.includes(` ${shown}`)) return false;
  return shown.split(' ').length >= 3 || sentencesOf(value).includes(shown);
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((x, i) => same(x, b[i]))
    );
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => same(a[key], b[key]));
}

/**
 * Whether every list the address indexes holds the same items in the saved and the working
 * text, but the one it names: so a value that changed there was typed, and the index still
 * names the item the frame showed. A move, an add or a remove fails it.
 */
function sameLists(segments: readonly AddressSegment[], saved: unknown, working: unknown): boolean {
  for (let at = 0; at < segments.length; at += 1) {
    const index = segments[at];
    if (typeof index !== 'number') continue;
    const list = fieldAddress(...segments.slice(0, at));
    const before = valueAt(saved, addressPointer(list, saved) ?? '/-');
    const after = valueAt(working, addressPointer(list, working) ?? '/-');
    if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length) {
      return false;
    }
    if (before.some((item, each) => each !== index && !same(item, after[each]))) return false;
  }
  return true;
}

/**
 * Where Done writes `field`, read again into the working text (the review's C1): a drawer move, an
 * Undo or a Redo can change the text under an open editor. The pointer, while the value there is
 * still the one the editor opened on and the item at each index the address names is the one it
 * was then; else null, and Done writes nothing. A record's field follows its record, by its id.
 */
export function donePointer(args: {
  readonly field: string;
  /** The value the editor opened on. */
  readonly value: string;
  /** The working text as data when the editor opened. */
  readonly opened: unknown;
  readonly working: unknown;
}): string | null {
  const { field, value, opened, working } = args;
  const segments = parseFieldAddress(field);
  const pointer = addressPointer(field, working);
  if (!segments || pointer === null) return null;
  const now = valueAt(working, pointer);
  if ((typeof now === 'string' ? now : '') !== value) return null;
  // At each index the address names, the item there is the one that was, apart from what lies on
  // the way to the field: a move, a swap of two equal labels, an add or a remove before it puts
  // another item there; an edit to another line of the list doesn't (the fix-pass check's N2).
  for (let at = 0; at < segments.length; at += 1) {
    if (typeof segments[at] !== 'number') continue;
    const item = fieldAddress(...segments.slice(0, at + 1));
    const before = addressPointer(item, opened);
    const after = addressPointer(item, working);
    if (before === null || after === null) return null;
    if (!sameApart(valueAt(opened, before), valueAt(working, after), segments.slice(at + 1))) {
      return null;
    }
  }
  return pointer;
}

/** Whether `a` and `b` are the same apart from what lies at `path` under them: there, on a list, only the item it names counts. */
function sameApart(a: unknown, b: unknown, path: readonly AddressSegment[]): boolean {
  if (path.length === 0) return true;
  const [step, ...below] = path;
  if (typeof step === 'number') {
    return Array.isArray(a) && Array.isArray(b) && sameApart(a[step], b[step], below);
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) =>
    key === step ? sameApart(a[key], b[key], below) : same(a[key], b[key]),
  );
}

/** Fields whose text is a link or a date: the drawer's, where its control says what it takes. */
const NOT_TEXT = /^(?:url|href|asOf|since|start|end)$|Url$|At$/;

/** The label the drawer gives the field at `pointer`: a group's own, else the content shape's. */
export function fieldLabel(
  pointer: string,
  data: unknown,
  shape: ContentShape,
  entries: readonly DrawerEntry[],
): string {
  const segments = segmentsOf(pointer);
  const key = segments.at(-1) ?? '';
  const parent = `/${segments.slice(0, -1).join('/')}`.replace(/^\/$/, '');
  if (isIndex(key)) {
    const listKey = segments.at(-2) ?? '';
    const holder = `/${segments.slice(0, -2).join('/')}`.replace(/^\/$/, '');
    const object = shapeAt(shape, data, holder);
    const list =
      object?.kind === 'object' ? object.fields.find((field) => field.key === listKey) : undefined;
    return `${list?.label ?? labelOf(listKey)}, line ${Number(key) + 1}`;
  }
  const bound = entries
    .flatMap((entry) => entry.groups)
    .flatMap((group) => group.fields)
    .find((field) => field.pointer === pointer);
  const object = shapeAt(shape, data, parent);
  const own =
    object?.kind === 'object' ? object.fields.find((field) => field.key === key) : undefined;
  const label = bound?.spec.label ?? own?.label ?? labelOf(key);
  // Inside an item, its row's summary says which: a section is an entry of its own.
  let item: string | null = null;
  for (let at = segments.length - 2; at >= 0; at -= 1) {
    if (!isIndex(segments[at])) continue;
    if (at === 1 && segments[0] === 'sections') break;
    item = `/${segments.slice(0, at + 1).join('/')}`;
    break;
  }
  const summary = item === null ? '' : rowSummary(valueAt(data, item));
  return summary === '' ? label : `${label} · ${summary}`;
}

/** The entry `pointer` is in, as a route. */
function routeAt(entries: readonly DrawerEntry[], pointer: string): ContentRoute | null {
  const key = entryOf(entries, pointer);
  return key === null ? null : { kind: 'entry', key };
}

/** A record the section `sectionId` lists by reference: that section's entry and its row there. */
function listedIn(
  entries: readonly DrawerEntry[],
  data: unknown,
  sectionId: string,
  itemPointer: string,
): { readonly entry: string; readonly rows: readonly string[] } | null {
  const [kind, index] = segmentsOf(itemPointer);
  if (!isRecord(data) || !Array.isArray(data.sections) || !kind || !isIndex(index)) return null;
  const at = data.sections.findIndex((section) => isRecord(section) && section.id === sectionId);
  const section = data.sections[at] as unknown;
  if (!isRecord(section) || section.kind !== kind || !Array.isArray(section.items)) return null;
  const records = data[kind];
  const record = Array.isArray(records) ? (records[Number(index)] as unknown) : undefined;
  const id = isRecord(record) ? record.id : undefined;
  const row = typeof id === 'string' ? section.items.indexOf(id) : -1;
  const entry = entries.find((each) => each.anchor === sectionId && each.key.startsWith('section'));
  if (row < 0 || !entry) return null;
  return { entry: entry.key, rows: [`/sections/${at}/items/${row}`] };
}

/** The kind of the section `id` in `data`, if there is one. */
function sectionKind(data: unknown, id: string): string | undefined {
  const sections = isRecord(data) && Array.isArray(data.sections) ? data.sections : [];
  const section = sections.find((each) => isRecord(each) && each.id === id) as unknown;
  return isRecord(section) && typeof section.kind === 'string' ? section.kind : undefined;
}

/**
 * What Studio says of a piece the keyboard reached in the frame (polite): a field's label and
 * "Press Enter to edit.", an item's row or a section's entry and "Press Enter to open it.", as
 * the plan's words have them; null for a piece the working text doesn't hold.
 */
export function focusWords(
  target: EditTarget,
  data: unknown,
  shape: ContentShape,
  entries: readonly DrawerEntry[],
): string | null {
  if (target.field !== undefined) {
    const pointer = addressPointer(target.field, data);
    return pointer === null
      ? null
      : `${fieldLabel(pointer, data, shape, entries)}. Press Enter to edit.`;
  }
  if (target.item !== undefined) {
    const pointer = addressPointer(target.item, data);
    if (pointer !== null) {
      const name = rowSummary(valueAt(data, pointer));
      const key = entryOf(entries, pointer);
      const named = name !== '' ? name : (entries.find((each) => each.key === key)?.name ?? '');
      if (named !== '') return `${named}. Press Enter to open it.`;
    }
  }
  if (target.section !== undefined) {
    const entry = entries.find(
      (each) => each.anchor === target.section && each.key.startsWith('section'),
    );
    if (entry) return `${entry.name}. Press Enter to open it.`;
  }
  return null;
}

/** What a pick in the frame opens: the in-place editor, the drawer, the stale notice, or nothing. */
export function pickAction(args: {
  readonly target: EditTarget;
  readonly text: string;
  /** The piece's field marker is derived: its text may be a part of the value from anywhere in it. */
  readonly derived?: boolean;
  readonly working: unknown;
  /** The documents of the version the frame rendered, or null when that isn't the session's draft. */
  readonly saved: unknown | null;
  readonly shape: ContentShape;
  readonly entries: readonly DrawerEntry[];
}): PickAction {
  const { target, text, working, saved, shape, entries } = args;
  // A plain piece shows its value from the start; a derived one may show a later part of it.
  const shows = (value: unknown) =>
    agrees(text, value) || (args.derived === true && holds(text, value));
  // An index into a list of record ids the public view filters names no fixed place (the kit
  // forbids it): such a pick is its item's or its section's.
  const field =
    target.field !== undefined &&
    referenceIndexed(parseFieldAddress(target.field) ?? [], (id) => sectionKind(working, id)) ===
      null
      ? target.field
      : undefined;
  if (field !== undefined) {
    const segments = parseFieldAddress(field) ?? [];
    const pointer = addressPointer(field, working);
    const before = saved === null ? null : addressPointer(field, saved);
    if (pointer !== null) {
      const fresh =
        shows(valueAt(working, pointer)) ||
        (before !== null && shows(valueAt(saved, before)) && sameLists(segments, saved, working));
      const route = routeAt(entries, pointer);
      if (!fresh) return route ? { kind: 'stale', route } : { kind: 'none' };
      const at = shapeAt(shape, working, pointer);
      const key = segmentsOf(pointer).at(-1) ?? '';
      // Text with the schema's suggestions, as a work's medium, is the drawer's, which offers them.
      if (at?.kind === 'text' && at.suggest === undefined && !NOT_TEXT.test(key)) {
        const value = valueAt(working, pointer);
        return {
          kind: 'edit',
          pointer,
          label: fieldLabel(pointer, working, shape, entries),
          long: at.long,
          value: typeof value === 'string' ? value : '',
        };
      }
      const place = rowFor(entries, pointer, working);
      if (!place && !route) return { kind: 'none' };
      return {
        kind: 'drawer',
        route: place ? { kind: 'entry', key: place.entry } : route!,
        focus: pointer,
        rows: place?.rows ?? [],
        why: 'not-text',
      };
    }
    // Gone from the working text, though the frame shows it: the preview is behind.
    if (before !== null) {
      const route = routeAt(entries, before);
      if (route) return { kind: 'stale', route };
    }
  }
  if (target.item !== undefined) {
    const pointer = addressPointer(target.item, working);
    if (pointer !== null) {
      const place =
        (target.section === undefined
          ? null
          : listedIn(entries, working, target.section, pointer)) ??
        rowFor(entries, pointer, working);
      if (place) {
        return {
          kind: 'drawer',
          route: { kind: 'entry', key: place.entry },
          focus: null,
          rows: place.rows,
          why: 'item',
        };
      }
    }
  }
  if (target.section !== undefined) {
    const entry = entries.find(
      (each) => each.anchor === target.section && each.key.startsWith('section'),
    );
    if (entry) {
      return {
        kind: 'drawer',
        route: { kind: 'entry', key: entry.key },
        focus: null,
        rows: [],
        why: 'section',
      };
    }
  }
  return { kind: 'none' };
}

const asField = (edit: ListEdit): FieldEdit =>
  edit.ok ? { ok: true, sourceText: edit.sourceText } : { ok: false, message: edit.message };

/**
 * Done's edit: `value` at `pointer` through the drawer's own edits. A line goes through setValue,
 * or removeItem once emptied; a minted item's first title names its id (setTitle); a group's
 * field goes through editField, an optional one emptied left out; any other field through
 * setValue, left out once emptied unless the schema requires it.
 */
export function commitInPlace(
  document: SourceDocument,
  args: {
    readonly pointer: string;
    readonly value: string;
    readonly data: unknown;
    readonly groups: readonly FieldGroup[];
    readonly shape: ContentShape;
  },
): FieldEdit {
  const { pointer, value, data, groups, shape } = args;
  const segments = segmentsOf(pointer);
  const key = segments.at(-1) ?? '';
  const parent = `/${segments.slice(0, -1).join('/')}`.replace(/^\/$/, '');
  if (isIndex(key)) {
    return asField(
      value === '' ? removeItem(document, pointer) : setValue(document, pointer, value),
    );
  }
  if (
    (key === 'title' || key === 'name') &&
    value.trim() !== '' &&
    namesItsId(valueAt(data, parent), key)
  ) {
    return asField(setTitle(document, parent, key, value, data));
  }
  const bound = groups.flatMap((group) => group.fields).find((field) => field.pointer === pointer);
  if (bound) return editField(document, bound, value);
  const object = shapeAt(shape, data, parent);
  const own =
    object?.kind === 'object' ? object.fields.find((field) => field.key === key) : undefined;
  return asField(setValue(document, pointer, value === '' && !own?.required ? null : value));
}
