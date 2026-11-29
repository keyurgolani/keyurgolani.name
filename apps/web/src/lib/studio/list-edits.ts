import { applyEdits, isSectionId, jsonIndent, toPointer } from '@portfolio/schema';
import {
  isMap,
  isPair,
  isSeq,
  parseDocument,
  stringify,
  type Node as YamlNode,
  type YAMLSeq,
} from 'yaml';
import { placeAt, REFERENCE_PLACES, type RefTarget, type Shape } from './content-shape';
import type { SourceDocument } from './documents';
import { kindWords } from './drawer';

// Every list edit as a pure edit of the document's text (Studio v1.1, §5.4.5): add, remove,
// move and set by pointer, so nothing else in the file changes. Add and set are #4's applyEdits,
// which changes only what it sets. In YAML, an item's comments are part of it: its span runs
// from the comment lines directly above its dash, at its indent, through its last line and the
// comments indented under it, and a move or a remove cuts and pastes that span as text, so Move
// down then Move up gives the file back byte for byte and a note never lands on another item. A
// flow list (`[a, b]`) stays one: add, remove and set are applyEdits', a move swaps the items'
// source text. A JSON document has no comments: its moves set the list.

export type ListEdit =
  | { readonly ok: true; readonly sourceText: string; readonly pointer: string }
  | { readonly ok: false; readonly message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A JSON pointer's segments, numbers for array indices. */
function pathOf(pointer: string): (string | number)[] {
  if (pointer === '') return [];
  return pointer
    .slice(1)
    .split('/')
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
    .map((segment) => (/^\d+$/.test(segment) ? Number(segment) : segment));
}

function valueAtPath(data: unknown, path: readonly (string | number)[]): unknown {
  let at = data;
  for (const segment of path) {
    if (Array.isArray(at)) at = at[Number(segment)];
    else if (isRecord(at)) at = at[String(segment)];
    else return undefined;
  }
  return at;
}

/** applyEdits, as a ListEdit: what it can't do is said, never thrown. */
function edit(
  document: SourceDocument,
  edits: Parameters<typeof applyEdits>[2],
  pointer: string,
): ListEdit {
  try {
    const sourceText = applyEdits(
      document.sourceText,
      document.format,
      edits,
      document.format === 'json' ? { indent: jsonIndent(document.sourceText) } : {},
    );
    return { ok: true, sourceText, pointer };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

// ---------------------------------------------------------------- ids

/** The prefix a list's minted ids take, by the list that holds the items. */
const ID_PREFIX: Readonly<Record<string, string>> = {
  works: 'work',
  evidence: 'evidence',
  chronology: 'chronology',
};

/** Every id the document holds, for a minted one to stay clear of. */
function idsIn(data: unknown): Set<string> {
  const taken = new Set<string>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (isRecord(value)) {
      if (typeof value.id === 'string') taken.add(value.id);
      Object.values(value).forEach(visit);
    }
  };
  visit(data);
  return taken;
}

/** The longest an id runs. */
const ID_MAX = 64;

/**
 * An id from `title`: lower case, its letters' accents dropped, every run of anything else a
 * hyphen, made unique with -2, -3…; the given fallback id when the title has nothing to make one of.
 */
export function mintId(title: string, taken: ReadonlySet<string>, fallback: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, ID_MAX - 4)
    .replace(/-+$/g, '');
  const base = slug === '' ? fallback : slug;
  if (isSectionId(base) && !taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const next = `${base}-${n}`;
    if (isSectionId(next) && !taken.has(next)) return next;
  }
}

/** The id a new item in `listPointer` gets until its title names it: work-1, evidence-1… */
function fallbackId(listPointer: string, taken: ReadonlySet<string>): string | null {
  const path = pathOf(listPointer);
  const prefix = ID_PREFIX[String(path.at(-1))] ?? 'item';
  for (let n = 1; ; n += 1) {
    const id = `${prefix}-${n}`;
    if (!taken.has(id)) return id;
  }
}

/** Whether `id` is one this module minted, which the first title still names. */
function minted(id: unknown): boolean {
  return typeof id === 'string' && /^(?:work|evidence|chronology|item)-\d+$/.test(id);
}

// ---------------------------------------------------------------- what a new item holds

/** A new value of `shape`: an object its required fields, a choice its first option, text ''. */
function emptyOf(shape: Shape, id: string | null): unknown {
  switch (shape.kind) {
    case 'object': {
      const value: Record<string, unknown> = {};
      for (const field of shape.fields) {
        if (field.shape.kind === 'id') {
          if (id !== null) value[field.key] = id;
          continue;
        }
        if (!field.required) continue;
        value[field.key] = emptyOf(field.shape, null);
      }
      return value;
    }
    case 'list':
      return [];
    case 'choice':
      return shape.options[0] ?? '';
    case 'number':
      return 0;
    case 'switch':
      return false;
    default:
      return '';
  }
}

/**
 * Appends a new item of `of` to the list at `listPointer`, the list made when it's absent: `value`
 * when it's given (a chooser's id), else an empty one.
 */
export function addItem(
  document: SourceDocument,
  listPointer: string,
  of: Shape,
  data: unknown,
  value?: string,
): ListEdit {
  const taken = idsIn(data);
  const hasId = of.kind === 'object' && of.fields.some((field) => field.shape.kind === 'id');
  const item = value ?? emptyOf(of, hasId ? fallbackId(listPointer, taken) : null);
  const list = valueAtPath(data, pathOf(listPointer));
  if (Array.isArray(list)) {
    return blockItem(
      edit(
        document,
        [{ pointer: `${listPointer}/-`, op: 'set', value: item }],
        `${listPointer}/${list.length}`,
      ),
      document,
    );
  }
  return blockItem(
    edit(document, [{ pointer: listPointer, op: 'set', value: [item] }], `${listPointer}/0`),
    document,
  );
}

/**
 * A new record a section's chooser makes (§5.4.5): an item of `of` with a minted id appended to
 * `recordList` (works, evidence, chronology), and that id appended to the section's `listPointer`,
 * in one edit. Its first title then names the id, the section's reference following (setTitle).
 */
export function addRecord(
  document: SourceDocument,
  listPointer: string,
  recordList: string,
  of: Shape,
  data: unknown,
): ListEdit {
  const id = fallbackId(recordList, idsIn(data))!;
  const append = (list: string, value: unknown) => {
    const held = valueAtPath(data, pathOf(list));
    return Array.isArray(held)
      ? { pointer: `${list}/-`, op: 'set' as const, value }
      : { pointer: list, op: 'set' as const, value: [value] };
  };
  const listed = valueAtPath(data, pathOf(listPointer));
  const records = valueAtPath(data, pathOf(recordList));
  const made = edit(
    document,
    [append(recordList, emptyOf(of, id)), append(listPointer, id)],
    `${recordList}/${Array.isArray(records) ? records.length : 0}`,
  );
  const blocked = blockItem(made, document);
  return blocked.ok
    ? { ...blocked, pointer: `${listPointer}/${Array.isArray(listed) ? listed.length : 0}` }
    : blocked;
}

/** A new empty item of `of` at `at` in the list at `listPointer`: Enter's next line. */
export function insertItem(
  document: SourceDocument,
  listPointer: string,
  at: number,
  of: Shape,
  data: unknown,
): ListEdit {
  const added = addItem(document, listPointer, of, data);
  if (!added.ok) return added;
  const last = Number(added.pointer.slice(added.pointer.lastIndexOf('/') + 1));
  if (last === at) return added;
  return moveItem({ ...document, sourceText: added.sourceText }, listPointer, last, at);
}

/** Sets the value at `pointer`; null takes the key out. */
export function setValue(
  document: SourceDocument,
  pointer: string,
  value: string | number | boolean | null,
): ListEdit {
  return value === null
    ? edit(document, [{ pointer, op: 'delete' }], pointer)
    : edit(document, [{ pointer, op: 'set', value }], pointer);
}

/**
 * Whether an item's first title names its id: its id is still the one Add minted and its title
 * (or name) at `key` is empty. The editor asks when the title field takes focus, and names the id
 * once the title is committed.
 */
export function namesItsId(item: unknown, key: string): boolean {
  if (!isRecord(item) || !minted(item.id)) return false;
  const title = item[key];
  return title === undefined || title === null || title === '';
}

/**
 * Sets an item's title (or name) at `key`, and, while its id is still the one Add minted, the id
 * the title makes, every reference to the minted id following it: a new work titled "Delta
 * Works" is delta-works, and the section that made it names delta-works.
 */
export function setTitle(
  document: SourceDocument,
  itemPointer: string,
  key: string,
  title: string,
  data: unknown,
): ListEdit {
  const item = valueAtPath(data, pathOf(itemPointer));
  const id = isRecord(item) ? item.id : undefined;
  const edits: { pointer: string; op: 'set'; value: unknown }[] = [
    { pointer: `${itemPointer}/${key}`, op: 'set', value: title },
  ];
  if (minted(id) && title.trim() !== '') {
    const taken = idsIn(data);
    taken.delete(id as string);
    const named = mintId(title, taken, id as string);
    edits.push({ pointer: `${itemPointer}/id`, op: 'set', value: named });
    for (const { pointer } of referrers(data, id as string))
      edits.push({ pointer, op: 'set', value: named });
  }
  return edit(document, edits, itemPointer);
}

// ---------------------------------------------------------------- block style for new items

/** The column `at` is in. */
const columnOf = (text: string, at: number) => at - (text.lastIndexOf('\n', at - 1) + 1);

/** `value` as block YAML lines, never folded, each line's own indent kept. */
function blockLines(value: unknown): string[] {
  return stringify(value, { lineWidth: 0, minContentWidth: 0 }).replace(/\n$/, '').split('\n');
}

/**
 * An item applyEdits just added, in the style of the list it joined (§5.4.5 call 14). applyEdits
 * writes every new value as one inline line; in a block list whose items are block maps, a new
 * map is written as a block too, and a list of maps made where none was, under a block key, is a
 * block list. A flow list, and a list of text, keep applyEdits' inline style. `edited.pointer` is
 * the new item's; only its own text changes.
 */
function blockItem(edited: ListEdit, before: SourceDocument): ListEdit {
  if (!edited.ok || before.format !== 'yaml') return edited;
  const text = edited.sourceText;
  const path = pathOf(edited.pointer);
  const index = path.at(-1);
  if (typeof index !== 'number') return edited;
  const doc = parseDocument(text);
  const seq = doc.getIn(path.slice(0, -1), true);
  const item = doc.getIn(path, true);
  if (!isSeq(seq) || !isMap(item) || !item.flow || !item.range || !seq.range) return edited;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = blockLines(item.toJSON());
  if (!seq.flow) {
    // Joining a block list: a block map, unless the item before it is written inline.
    const previous = seq.items[index - 1];
    if (isMap(previous) && previous.flow) return edited;
    const [start, end] = item.range;
    const indent = ' '.repeat(columnOf(text, start));
    return {
      ...edited,
      sourceText: text.slice(0, start) + lines.join(`${eol}${indent}`) + text.slice(end),
    };
  }
  // A list made now, of this one map, under a block key: `key:` then a block list.
  if (seq.items.length !== 1) return edited;
  const parent = doc.getIn(path.slice(0, -2), true) ?? doc.contents;
  if (!isMap(parent) || parent.flow) return edited;
  const pair = parent.items.find((each) => isPair(each) && each.value === seq);
  const key = pair && (pair.key as YamlNode | null)?.range;
  if (!key) return edited;
  const indent = ' '.repeat(columnOf(text, key[0]) + 2);
  const colon = text.lastIndexOf(':', seq.range[0]);
  const body = `${eol}${indent}- ${lines.join(`${eol}${indent}  `)}`;
  return {
    ...edited,
    sourceText: text.slice(0, colon + 1) + body + text.slice(seq.range[1]),
  };
}

// ---------------------------------------------------------------- spans, in YAML

/** The offset of the start of the line `at` is on. */
const lineStart = (text: string, at: number) => text.lastIndexOf('\n', at - 1) + 1;

/** The offset just past the line `at` is on, its line break included. */
const lineEnd = (text: string, at: number) => {
  const end = text.indexOf('\n', at);
  return end === -1 ? text.length : end + 1;
};

const indentOf = (line: string) => line.length - line.trimStart().length;

interface Span {
  readonly start: number;
  readonly end: number;
}

/**
 * Each item's span in a block list whose items' nodes are `items`: from the comment lines
 * directly above its dash, at the dash's indent, through the line before the next item's
 * span, the last item through its last line and the lines indented under it.
 */
function blockSpans(text: string, items: readonly YamlNode[]): Span[] | null {
  const dashes: { line: number; indent: number }[] = [];
  for (const item of items) {
    const range = item.range;
    if (!range) return null;
    // The dash is the last non-space before the item's content, on its line or one above.
    let at = range[0] - 1;
    while (
      at >= 0 &&
      (text[at] === ' ' || text[at] === '\t' || text[at] === '\n' || text[at] === '\r')
    )
      at -= 1;
    if (text[at] !== '-') return null;
    const line = lineStart(text, at);
    dashes.push({ line, indent: at - line });
  }
  const starts = dashes.map(({ line, indent }) => {
    // Comment lines directly above, at the dash's own indent.
    let start = line;
    for (;;) {
      if (start === 0) break;
      const above = lineStart(text, start - 1);
      const content = text.slice(above, start).replace(/\r?\n$/, '');
      if (content.trimStart().startsWith('#') && indentOf(content) === indent) start = above;
      else break;
    }
    return start;
  });
  const spans: Span[] = [];
  for (let index = 0; index < items.length; index += 1) {
    if (index + 1 < items.length) {
      spans.push({ start: starts[index]!, end: starts[index + 1]! });
      continue;
    }
    // The last: its lines, and those under it, indented past its dash; blank lines between.
    const { indent } = dashes[index]!;
    let end = lineEnd(text, dashes[index]!.line);
    let kept = end;
    while (end < text.length) {
      const next = lineEnd(text, end);
      const content = text.slice(end, next).replace(/\r?\n$/, '');
      if (content.trim() === '') {
        end = next;
        continue;
      }
      if (indentOf(content) <= indent) break;
      end = next;
      kept = end;
    }
    spans.push({ start: starts[index]!, end: kept });
  }
  return spans;
}

/** The list at `listPointer` as yaml's node, with the document's text, or null. */
function seqAt(document: SourceDocument, listPointer: string): YAMLSeq | null {
  const parsed = parseDocument(document.sourceText, { keepSourceTokens: false });
  const node = parsed.getIn(pathOf(listPointer), true);
  return isSeq(node) ? (node as YAMLSeq) : null;
}

/** A text ending in a line break, so a span pasted after it starts a line of its own. */
const withBreak = (text: string) => (text.endsWith('\n') || text === '' ? text : `${text}\n`);

/** Removes the item at `itemPointer`, its comments with it. */
export function removeItem(document: SourceDocument, itemPointer: string): ListEdit {
  const path = pathOf(itemPointer);
  const index = path.at(-1);
  const listPointer = toPointer(path.slice(0, -1));
  if (document.format === 'yaml' && typeof index === 'number') {
    const seq = seqAt(document, listPointer);
    // A block list keeps more than this item: its span goes. The last one, or a flow list's,
    // is applyEdits' delete, which leaves `[]` or keeps the flow's separators.
    if (seq && !seq.flow && seq.items.length > 1) {
      const spans = blockSpans(document.sourceText, seq.items as YamlNode[]);
      const span = spans?.[index];
      if (span) {
        const text = document.sourceText;
        return {
          ok: true,
          sourceText: text.slice(0, span.start) + text.slice(span.end),
          pointer: listPointer,
        };
      }
    }
  }
  return edit(document, [{ pointer: itemPointer, op: 'delete' }], listPointer);
}

/** Moves the item at `from` in the list at `listPointer` to `to`, its comments with it. */
export function moveItem(
  document: SourceDocument,
  listPointer: string,
  from: number,
  to: number,
): ListEdit {
  if (from === to)
    return { ok: true, sourceText: document.sourceText, pointer: `${listPointer}/${to}` };
  const moved = `${listPointer}/${to}`;
  if (document.format === 'yaml') {
    const seq = seqAt(document, listPointer);
    if (!seq) return { ok: false, message: `${listPointer} is no list.` };
    const count = seq.items.length;
    if (from < 0 || to < 0 || from >= count || to >= count)
      return { ok: false, message: `${listPointer} has no item ${Math.max(from, to)}.` };
    const text = document.sourceText;
    const items = seq.items as YamlNode[];
    if (seq.flow) {
      // Each item's own source text, reordered, back into the same places: separators stay.
      const ranges = items.map((item) => item.range);
      if (ranges.some((range) => !range))
        return { ok: false, message: 'An item has no place in the text.' };
      const own = ranges.map((range) => text.slice(range![0], range![1]));
      const order = own.slice();
      const [taken] = order.splice(from, 1);
      order.splice(to, 0, taken!);
      let out = text;
      for (let index = ranges.length - 1; index >= 0; index -= 1) {
        const [start, end] = ranges[index]!;
        out = out.slice(0, start) + order[index] + out.slice(end);
      }
      return { ok: true, sourceText: out, pointer: moved };
    }
    const spans = blockSpans(text, items);
    if (!spans) return { ok: false, message: "An item's place in the text couldn't be read." };
    const pieces = spans.map(({ start, end }) => withBreak(text.slice(start, end)));
    const order = pieces.slice();
    const [taken] = order.splice(from, 1);
    order.splice(to, 0, taken!);
    const first = spans[0]!.start;
    const last = spans.at(-1)!.end;
    // The last span's line break comes back only if the text had one there.
    let middle = order.join('');
    if (!text.slice(first, last).endsWith('\n')) middle = middle.replace(/\n$/, '');
    return {
      ok: true,
      sourceText: text.slice(0, first) + middle + text.slice(last),
      pointer: moved,
    };
  }
  // JSON: the list set in its new order.
  const parsed = JSON.parse(document.sourceText) as unknown;
  const list = valueAtPath(parsed, pathOf(listPointer));
  if (!Array.isArray(list)) return { ok: false, message: `${listPointer} is no list.` };
  const order = list.slice();
  const [taken] = order.splice(from, 1);
  order.splice(to, 0, taken);
  return edit(document, [{ pointer: listPointer, op: 'set', value: order }], moved);
}

// ---------------------------------------------------------------- references

/** Every concrete path in `data` that matches `pattern`. */
function pathsOf(data: unknown, pattern: readonly string[]): (string | number)[][] {
  const found: (string | number)[][] = [];
  const walk = (at: unknown, index: number, path: (string | number)[]) => {
    if (index === pattern.length) {
      found.push(path);
      return;
    }
    const segment = pattern[index]!;
    if (segment === '*' || segment.startsWith('kind=')) {
      if (!Array.isArray(at)) return;
      at.forEach((item, position) => {
        if (segment.startsWith('kind=') && !(isRecord(item) && item.kind === segment.slice(5)))
          return;
        walk(item, index + 1, [...path, position]);
      });
      return;
    }
    if (isRecord(at) && segment in at) walk(at[segment], index + 1, [...path, segment]);
  };
  walk(data, 0, []);
  return found;
}

/** Every place in `data` that names `id`, in REFERENCE_PLACES' order, with how a line names it. */
export function referrers(
  data: unknown,
  id: string,
): readonly { readonly pointer: string; readonly place: string }[] {
  const found: { pointer: string; place: string }[] = [];
  for (const place of REFERENCE_PLACES) {
    for (const path of pathsOf(data, place.path)) {
      if (valueAtPath(data, path) !== id) continue;
      let name = place.name;
      if (place.name === 'section') {
        const section = valueAtPath(data, path.slice(0, 2));
        name =
          isRecord(section) && typeof section.title === 'string' && section.title !== ''
            ? section.title
            : kindWords(
                isRecord(section) && typeof section.kind === 'string' ? section.kind : 'section',
              );
      }
      found.push({ pointer: toPointer(path), place: name });
    }
  }
  return found;
}

/** The kinds of item a line counts, as it says one and many. */
const COUNTED: Readonly<Record<string, readonly [string, string]>> = {
  work: ['a work', 'works'],
  'chronology entry': ['a chronology entry', 'chronology entries'],
};

/** What points at an item, in words: "Featured and 2 chronology entries point at this work". */
export function referrerLine(
  found: readonly { readonly pointer: string; readonly place: string }[],
  what: 'work' | 'evidence' | 'chronology entry',
): string {
  if (found.length === 0) return '';
  // The items each counted kind is in, once each: two of a chronology entry's works are one entry.
  const parts: { text: string; many: boolean }[] = [];
  const seen = new Set<string>();
  for (const { place } of found) {
    const counted = COUNTED[place];
    if (counted) {
      if (seen.has(place)) continue;
      seen.add(place);
      const owners = new Set(
        found
          .filter((each) => each.place === place)
          .map((each) => pathOf(each.pointer).slice(0, 2).join('/')),
      );
      parts.push(
        owners.size === 1
          ? { text: counted[0], many: false }
          : { text: `${owners.size} ${counted[1]}`, many: true },
      );
      continue;
    }
    if (seen.has(place)) continue;
    seen.add(place);
    parts.push({ text: place, many: false });
  }
  const words = parts.map(({ text }) => text);
  const joined =
    words.length === 1 ? words[0]! : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
  const sentence = joined.charAt(0).toUpperCase() + joined.slice(1);
  const many = parts.length > 1 || parts.some(({ many: plural }) => plural);
  return `${sentence} ${many ? 'point' : 'points'} at this ${what}`;
}

/** The list that holds each kind of item a reference names. */
const TARGET_LIST: Readonly<Record<RefTarget, string>> = {
  work: 'works',
  evidence: 'evidence',
  chronology: 'chronology',
};

/** The items a reference to `to` can name, by title, in the document's order. */
export function refChoices(
  data: unknown,
  to: RefTarget,
): readonly { readonly id: string; readonly title: string }[] {
  const list = isRecord(data) ? data[TARGET_LIST[to]] : undefined;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item) => {
    if (!isRecord(item) || typeof item.id !== 'string') return [];
    const title = [item.title, item.statement, item.name].find(
      (each): each is string => typeof each === 'string' && each.trim() !== '',
    );
    return [{ id: item.id, title: oneLine(title ?? item.id) }];
  });
}

// ---------------------------------------------------------------- rows

/** How long a row's summary runs before "…". */
const SUMMARY_MAX = 80;

function oneLine(text: string): string {
  const lines = text.split(/\r?\n/);
  const first = (lines[0] ?? '').trim();
  const more = lines.slice(1).some((line) => line.trim() !== '');
  if (first.length > SUMMARY_MAX - 1) return `${first.slice(0, SUMMARY_MAX - 1).trimEnd()}…`;
  return more ? `${first}…` : first;
}

/** The keys a row's summary reads, in order: what the item shows first. */
const SUMMARY_KEYS = ['title', 'name', 'label', 'statement', 'text', 'summary', 'url'] as const;

/** One line of what an item shows first. */
export function rowSummary(item: unknown, of: Shape): string {
  void of;
  if (typeof item === 'string') return oneLine(item);
  if (!isRecord(item)) return '';
  for (const key of SUMMARY_KEYS) {
    const value = item[key];
    if (typeof value === 'string' && value.trim() !== '') return oneLine(value);
  }
  return '';
}

/** What a reference at `pointer` names, for a chooser: the place's target, or null. */
export function targetAt(data: unknown, pointer: string): RefTarget | null {
  return placeAt(data, pathOf(pointer))?.to ?? null;
}
