import { applyEdits, isSectionId, jsonIndent, toPointer } from '@portfolio/schema';
import { yaml } from '@portfolio/schema/yaml';
import type { Document, Node as YamlNode, Pair, YAMLMap, YAMLSeq } from 'yaml';
import { REFERENCE_PLACES, type RefTarget, type Shape } from './content-shape';
import type { SourceDocument } from './documents';
import { kindWords } from './drawer';

// yaml, for YAML documents alone: a JSON list edit never reaches it, so Demo
// Studio's JSON sample edits without yaml loaded ('#yaml', #9).
const isMap = (node: unknown): node is YAMLMap => yaml().isMap(node);
const isPair = (node: unknown): node is Pair => yaml().isPair(node);
const isSeq = (node: unknown): node is YAMLSeq => yaml().isSeq(node);
const parseDocument = (text: string, options?: { keepSourceTokens?: boolean }): Document =>
  yaml().parseDocument(text, options);
const stringify = (value: unknown, options: { lineWidth: number; minContentWidth: number }) =>
  yaml().stringify(value, options);

// Every list edit as a pure edit of the document's text (Studio v1.1, §5.4.5): add, remove,
// move and set by pointer, so nothing else in the file changes. Add and set are #4's applyEdits,
// which changes only what it sets. In YAML a block list's layout is read as spans and separators
// (§5.4.5 call 13, as amended after the Phase 2 review): an item's span is its own comment block,
// the one directly above its dash with no blank line above it, through its last line; between
// spans lie blank lines and dividers, comment blocks a blank line sets apart, or the one under the
// list's key, which stay where they are. A move swaps spans and leaves the separators in place,
// so Move down then Move up gives the file back byte for byte; next to a divider, Move up or Move
// down crosses the divider alone. A flow list (`[a, b]`) stays one: add, remove and set are
// applyEdits', a move swaps the items' source text. A JSON document has no comments: its moves
// set the list. Every text edit is read back and compared with what it meant; one that doesn't
// match is refused, with nothing applied.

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

/** The value of `key` most of `siblings` hold, or null when none holds one. */
function mostHeld(siblings: readonly unknown[], key: string): string | null {
  const counts = new Map<string, number>();
  for (const sibling of siblings) {
    const value = isRecord(sibling) ? sibling[key] : undefined;
    if (typeof value === 'string' && value !== '') counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  let best: string | null = null;
  for (const [value, count] of counts) if (best === null || count > counts.get(best)!) best = value;
  return best;
}

/**
 * A new value of `shape`: an object its required fields, a choice its first option, text '' or,
 * where the schema suggests values (a work's medium), the one most of `siblings` hold, else its
 * first, so a new item is as valid as it can be before its title is typed (the review's I6).
 */
function emptyOf(shape: Shape, id: string | null, siblings: readonly unknown[] = []): unknown {
  switch (shape.kind) {
    case 'object': {
      const value: Record<string, unknown> = {};
      for (const field of shape.fields) {
        if (field.shape.kind === 'id') {
          if (id !== null) value[field.key] = id;
          continue;
        }
        if (!field.required) continue;
        const suggest = field.shape.kind === 'text' ? field.shape.suggest : undefined;
        value[field.key] = suggest
          ? (mostHeld(siblings, field.key) ?? suggest[0] ?? '')
          : emptyOf(field.shape, null);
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
  const list = valueAtPath(data, pathOf(listPointer));
  const siblings = Array.isArray(list) ? list : [];
  const item = value ?? emptyOf(of, hasId ? fallbackId(listPointer, taken) : null, siblings);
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
    [
      append(recordList, emptyOf(of, id, Array.isArray(records) ? records : [])),
      append(listPointer, id),
    ],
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

// ---------------------------------------------------------------- reading the text back

/** What a list edit couldn't do safely, said with where to do it instead (the review's I2, M3). */
export const UNSAFE_LIST =
  "This list is written in a way the list editor can't change without touching other text. Make the change in Edit as file.";

/** Plain data equality, for what a re-read finds against what an edit meant. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => same(item, b[index]));
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) return false;
    return keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]));
  }
  return false;
}

/** The document's data, read as a list edit reads it, or undefined when it doesn't read. */
function readBack(text: string, format: SourceDocument['format']): unknown {
  try {
    if (format === 'json') return JSON.parse(text) as unknown;
    const parsed = parseDocument(text);
    if (parsed.errors.length > 0) return undefined;
    return parsed.toJS({ maxAliasCount: 100 }) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * `edited`, when its text reads back as `meant` (the data the edit was to make) and nothing else
 * in the document changed; UNSAFE_LIST otherwise, with nothing applied. A text edit that cuts and
 * pastes spans can't move an alias past its anchor, mangle a list inside a list, or leave the
 * rest of the document different without this saying so (the review's I2).
 */
function checked(edited: ListEdit, document: SourceDocument, meant: unknown): ListEdit {
  if (!edited.ok) return edited;
  const back = readBack(edited.sourceText, document.format);
  return back !== undefined && same(back, meant) ? edited : { ok: false, message: UNSAFE_LIST };
}

/** The document's data with the list at `path` changed by `change`, or undefined. */
function withList(
  document: SourceDocument,
  path: readonly (string | number)[],
  change: (list: unknown[]) => unknown[],
): unknown {
  const data = readBack(document.sourceText, document.format);
  if (data === undefined) return undefined;
  const copy = structuredClone(data);
  if (path.length === 0) return Array.isArray(copy) ? change(copy) : undefined;
  const parent = valueAtPath(copy, path.slice(0, -1));
  const key = path.at(-1)!;
  const list = Array.isArray(parent)
    ? parent[Number(key)]
    : isRecord(parent)
      ? parent[key]
      : undefined;
  if (!Array.isArray(list)) return undefined;
  if (Array.isArray(parent)) parent[Number(key)] = change(list);
  else (parent as Record<string, unknown>)[String(key)] = change(list);
  return copy;
}

// ---------------------------------------------------------------- block style for new items

/** The column `at` is in. */
const columnOf = (text: string, at: number) => at - (text.lastIndexOf('\n', at - 1) + 1);

/** `value` as block YAML lines, never folded, each line's own indent kept. */
function blockLines(value: unknown): string[] {
  return stringify(value, { lineWidth: 0, minContentWidth: 0 }).replace(/\n$/, '').split('\n');
}

/**
 * The style the same list has in the items beside this one: `works[n].highlights` written as a
 * block in another work is written as a block here too (the review's M5). Null when no sibling
 * holds a list there.
 */
function siblingStyle(doc: ReturnType<typeof parseDocument>, path: readonly (string | number)[]) {
  const key = path.at(-1);
  const index = path.at(-2);
  if (typeof key !== 'string' || typeof index !== 'number') return null;
  const parent = doc.getIn(path.slice(0, -2), true);
  if (!isSeq(parent)) return null;
  for (let at = 0; at < parent.items.length; at += 1) {
    if (at === index) continue;
    const list = doc.getIn([...path.slice(0, -2), at, key], true);
    if (isSeq(list) && list.items.length > 0) return list.flow ? 'flow' : 'block';
  }
  return null;
}

/**
 * An item applyEdits just added, in the style of the list it joined (§5.4.5 call 14). applyEdits
 * writes every new value as one inline line:
 * - in a block list whose items are block maps, a new map is written as a block too, with the
 *   blank line before it that the list's items are set apart by;
 * - a list made now, or refilled from `[]`, of this one item, is a block list under a block key
 *   when its siblings write the same list as a block, or, with none to follow, when it's a map;
 * - a flow list, and a new list of text with nothing to follow, keep applyEdits' inline style.
 * `edited.pointer` is the new item's; only its own text changes, which a re-read checks.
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
  if (!isSeq(seq) || !item || !(item as YamlNode).range || !seq.range) return edited;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const meant = readBack(text, 'yaml');
  if (!seq.flow) {
    if (!isMap(item) || !item.flow) return edited;
    // Joining a block list: a block map, unless the item before it is written inline.
    const previous = seq.items[index - 1];
    if (isMap(previous) && previous.flow) return edited;
    const [start, end] = item.range!;
    const indent = ' '.repeat(columnOf(text, start));
    let out =
      text.slice(0, start) + blockLines(item.toJSON()).join(`${eol}${indent}`) + text.slice(end);
    // The blank line the list's items are set apart by, when every one of them is.
    const prior = seqAt(before, toPointer(path.slice(0, -1)));
    const layout =
      prior && !prior.flow ? blockLayout(before.sourceText, prior.items as YamlNode[]) : null;
    if (
      layout &&
      layout.seps.length > 0 &&
      layout.seps.every((sep) => blankPart(before.sourceText, sep) !== '')
    ) {
      const line = lineStart(out, start);
      out = out.slice(0, line) + eol + out.slice(line);
    }
    return checked({ ...edited, sourceText: out }, before, meant);
  }
  // A list made now, or refilled from `[]`, holding this one item, under a block key.
  if (seq.items.length !== 1) return edited;
  const style = siblingStyle(doc, path.slice(0, -1));
  if (style === 'flow' || (style === null && !isMap(item))) return edited;
  const parent = doc.getIn(path.slice(0, -2), true) ?? doc.contents;
  if (!isMap(parent) || parent.flow) return edited;
  const pair = parent.items.find((each) => isPair(each) && each.value === seq);
  const key = pair && (pair.key as YamlNode | null)?.range;
  if (!key) return edited;
  const indent = ' '.repeat(columnOf(text, key[0]) + 2);
  const colon = text.lastIndexOf(':', seq.range[0]);
  const lines = blockLines((item as YamlNode & { toJSON(): unknown }).toJSON());
  const body = `${eol}${indent}- ${lines.join(`${eol}${indent}  `)}`;
  return checked(
    { ...edited, sourceText: text.slice(0, colon + 1) + body + text.slice(seq.range[1]) },
    before,
    meant,
  );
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

/** One line's text, without its line break. */
const lineAt = (text: string, start: number) =>
  text.slice(start, lineEnd(text, start)).replace(/\r?\n$/, '');

interface Span {
  readonly start: number;
  readonly end: number;
}

/**
 * How a block list's text is laid out (§5.4.5 call 13, as the coordinator amended it after the
 * Phase 2 review's I1 and M4):
 * - `spans[i]`: item i's own text, from its own comment lines (the block directly above its dash,
 *   at its indent, with no blank line above it) through its last line that isn't blank, the lines
 *   indented under it included;
 * - `seps[i]`: what lies between item i and item i+1: blank lines, then any divider, a comment
 *   block at the dash's indent that a blank line sets apart from the item above, which stays
 *   where it is when items move;
 * - `lead`: what lies above the first item, under the list's key; a comment block there is a
 *   divider too (the owner's "# ── Amazon ──" under `works:`), never the first item's own.
 * Null when an item's dash can't be found.
 */
interface Layout {
  readonly spans: readonly Span[];
  readonly seps: readonly Span[];
  readonly lead: Span;
}

function blockLayout(text: string, items: readonly YamlNode[]): Layout | null {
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
    // A dash that isn't the first thing on its line is a list inside a list's item: not ours.
    if (text.slice(line, at).trim() !== '') return null;
    dashes.push({ line, indent: at - line });
  }
  if (dashes.length === 0) return null;
  // Each item's last line that isn't blank, its line break included.
  const ends = dashes.map(({ line, indent }) => {
    let end = lineEnd(text, line);
    let kept = end;
    while (end < text.length) {
      const content = lineAt(text, end);
      const next = lineEnd(text, end);
      if (content.trim() === '') {
        end = next;
        continue;
      }
      if (indentOf(content) <= indent) break;
      end = next;
      kept = end;
    }
    return kept;
  });
  // Each item's own comment lines, directly above its dash with no blank line above them; the
  // first item has none: a block at the top of the list is a divider.
  const starts = dashes.map(({ line, indent }, index) => {
    if (index === 0) return line;
    let start = line;
    while (start > ends[index - 1]!) {
      const above = lineStart(text, start - 1);
      const content = lineAt(text, above);
      if (content.trimStart().startsWith('#') && indentOf(content) === indent) start = above;
      else break;
    }
    // A block set apart by a blank line above it is a divider, not the item's own.
    return start === line || start === ends[index - 1] ? start : line;
  });
  // The lead: blank and comment lines at the dash's indent above the first item.
  let lead = starts[0]!;
  while (lead > 0) {
    const above = lineStart(text, lead - 1);
    const content = lineAt(text, above);
    if (
      content.trim() === '' ||
      (content.trimStart().startsWith('#') && indentOf(content) === dashes[0]!.indent)
    )
      lead = above;
    else break;
  }
  const spans = starts.map((start, index) => ({ start, end: ends[index]! }));
  const seps = spans
    .slice(0, -1)
    .map((span, index) => ({ start: span.end, end: spans[index + 1]!.start }));
  return { spans, seps, lead: { start: lead, end: starts[0]! } };
}

/** A separator's leading blank lines. */
function blankPart(text: string, sep: Span): string {
  let at = sep.start;
  while (at < sep.end && lineAt(text, at).trim() === '') at = lineEnd(text, at);
  return text.slice(sep.start, Math.min(at, sep.end));
}

/** A separator's divider: what follows its blank lines, '' when it has none. */
const dividerPart = (text: string, sep: Span) =>
  text.slice(sep.start + blankPart(text, sep).length, sep.end);

/** The list at `listPointer` as yaml's node, with the document's text, or null. */
function seqAt(document: SourceDocument, listPointer: string): YAMLSeq | null {
  const parsed = parseDocument(document.sourceText, { keepSourceTokens: false });
  const node = parsed.getIn(pathOf(listPointer), true);
  return isSeq(node) ? (node as YAMLSeq) : null;
}

/** Whether a flow list's text holds a comment between its items, which no reorder can keep in place. */
function flowHasComment(text: string, seq: YAMLSeq): boolean {
  const [open, close] = seq.range ?? [0, 0];
  const items = seq.items as YamlNode[];
  let at = open;
  for (const item of items) {
    if (!item.range) return true;
    if (text.slice(at, item.range[0]).includes('#')) return true;
    at = item.range[1];
  }
  return text.slice(at, close).includes('#');
}

/**
 * Removes the item at `itemPointer`, its own comments with it. In a block list its span goes
 * with the blank lines below it, or, when a divider is below it, those above it, so a divider
 * stays where it is, above the next item (the review's M4). The last item of a list, or a flow
 * list's, is applyEdits' delete, which leaves `[]` or keeps the flow's separators.
 */
export function removeItem(document: SourceDocument, itemPointer: string): ListEdit {
  const path = pathOf(itemPointer);
  const index = path.at(-1);
  const listPath = path.slice(0, -1);
  const listPointer = toPointer(listPath);
  const meant =
    typeof index === 'number'
      ? withList(document, listPath, (list) => list.filter((_, at) => at !== index))
      : undefined;
  if (document.format === 'yaml' && typeof index === 'number') {
    const seq = seqAt(document, listPointer);
    if (seq && !seq.flow && seq.items.length > 1) {
      const text = document.sourceText;
      const layout = blockLayout(text, seq.items as YamlNode[]);
      if (!layout || index >= layout.spans.length) return { ok: false, message: UNSAFE_LIST };
      const span = layout.spans[index]!;
      const below = layout.seps[index];
      const above = layout.seps[index - 1];
      let cut: Span;
      if (below && dividerPart(text, below) === '') cut = { start: span.start, end: below.end };
      else if (above && dividerPart(text, above) === '')
        cut = { start: above.start, end: span.end };
      else cut = span;
      return checked(
        {
          ok: true,
          sourceText: text.slice(0, cut.start) + text.slice(cut.end),
          pointer: listPointer,
        },
        document,
        meant,
      );
    }
  }
  return checked(
    edit(document, [{ pointer: itemPointer, op: 'delete' }], listPointer),
    document,
    meant,
  );
}

/** `text` with `middle` in place of `at`. */
const splice = (text: string, at: Span, middle: string) =>
  text.slice(0, at.start) + middle + text.slice(at.end);

/**
 * One step of the item at `index` in a block list, `by` -1 (up) or 1 (down), as Move up and Move
 * down make it (§5.4.5 call 13, amended): next to a divider, the item crosses the divider alone
 * and keeps its place in the list ([A, header, B, C] with B moved up is [A, B, header, C]): the
 * separators above and below it trade places. Otherwise it swaps with its neighbour, the blank
 * lines between them staying where they were. Either way Move down then Move up gives the file
 * back byte for byte. Returns the text and the item's index after the step, or null at an end.
 */
function blockStep(
  text: string,
  layout: Layout,
  index: number,
  by: -1 | 1,
): { text: string; index: number } | null {
  const { spans, seps, lead } = layout;
  const span = spans[index]!;
  const own = text.slice(span.start, span.end);
  const piece = (at: Span) => text.slice(at.start, at.end);
  if (by === -1) {
    if (index === 0) return null;
    const above = seps[index - 1]!;
    if (dividerPart(text, above) !== '') {
      const below = seps[index];
      if (below)
        return {
          text: splice(
            text,
            { start: above.start, end: below.end },
            piece(below) + own + piece(above),
          ),
          index,
        };
      // The last item: the divider goes below it, at the list's end, set apart as before.
      const blank = blankPart(text, above);
      const divider = dividerPart(text, above).replace(/(\r?\n)(\s*\r?\n)+$/, '$1');
      return {
        text: splice(text, { start: above.start, end: span.end }, blank + own + blank + divider),
        index,
      };
    }
    const previous = spans[index - 1]!;
    return {
      text: splice(
        text,
        { start: previous.start, end: span.end },
        own + piece(above) + piece(previous),
      ),
      index: index - 1,
    };
  }
  if (index === spans.length - 1) return null;
  const below = seps[index]!;
  if (dividerPart(text, below) !== '') {
    if (index > 0) {
      const above = seps[index - 1]!;
      return {
        text: splice(
          text,
          { start: above.start, end: below.end },
          piece(below) + own + piece(above),
        ),
        index,
      };
    }
    // The first item: the divider joins the top of the list, above it.
    return {
      text: splice(
        text,
        { start: lead.start, end: below.end },
        piece(lead) + dividerPart(text, below) + own + blankPart(text, below),
      ),
      index,
    };
  }
  const next = spans[index + 1]!;
  return {
    text: splice(text, { start: span.start, end: next.end }, piece(next) + piece(below) + own),
    index: index + 1,
  };
}

/** Move up or Move down: one step of the item at `index`, `by` -1 or 1. The pointer is where it is after. */
export function stepItem(
  document: SourceDocument,
  listPointer: string,
  index: number,
  by: -1 | 1,
): ListEdit {
  if (document.format === 'yaml') {
    const seq = seqAt(document, listPointer);
    if (seq && !seq.flow) {
      const layout = blockLayout(document.sourceText, seq.items as YamlNode[]);
      if (!layout) return { ok: false, message: UNSAFE_LIST };
      const step = blockStep(document.sourceText, layout, index, by);
      if (!step) return { ok: false, message: `${listPointer} has no item ${index + by}.` };
      const meant = withList(document, pathOf(listPointer), (list) =>
        reorder(list, index, step.index),
      );
      return checked(
        { ok: true, sourceText: step.text, pointer: `${listPointer}/${step.index}` },
        document,
        meant,
      );
    }
  }
  return moveItem(document, listPointer, index, index + by);
}

/** `list` with the item at `from` moved to `to`. */
function reorder<T>(list: readonly T[], from: number, to: number): T[] {
  const order = list.slice();
  const [taken] = order.splice(from, 1);
  order.splice(to, 0, taken!);
  return order;
}

/**
 * Moves the item at `from` in the list at `listPointer` to `to`, as a drag does, its own comments
 * with it: in a block list step by step, crossing each divider on the way, so it lands beside the
 * item it was dropped by, in that item's group. A flow list swaps its items' source text, its
 * separators staying (refused when a comment sits between its items); JSON sets the list.
 */
export function moveItem(
  document: SourceDocument,
  listPointer: string,
  from: number,
  to: number,
): ListEdit {
  if (from === to)
    return { ok: true, sourceText: document.sourceText, pointer: `${listPointer}/${to}` };
  const moved = `${listPointer}/${to}`;
  const meant = withList(document, pathOf(listPointer), (list) => reorder(list, from, to));
  if (document.format === 'yaml') {
    const seq = seqAt(document, listPointer);
    if (!seq) return { ok: false, message: `${listPointer} is no list.` };
    const count = seq.items.length;
    if (from < 0 || to < 0 || from >= count || to >= count)
      return { ok: false, message: `${listPointer} has no item ${Math.max(from, to)}.` };
    const text = document.sourceText;
    const items = seq.items as YamlNode[];
    if (seq.flow) {
      if (flowHasComment(text, seq)) return { ok: false, message: UNSAFE_LIST };
      // Each item's own source text, reordered, back into the same places: separators stay.
      const ranges = items.map((item) => item.range!);
      const own = reorder(
        ranges.map((range) => text.slice(range[0], range[1])),
        from,
        to,
      );
      let out = text;
      for (let index = ranges.length - 1; index >= 0; index -= 1) {
        const [start, end] = ranges[index]!;
        out = out.slice(0, start) + own[index] + out.slice(end);
      }
      return checked({ ok: true, sourceText: out, pointer: moved }, document, meant);
    }
    let out = text;
    let at = from;
    const by = to > from ? 1 : -1;
    // Each step crosses a divider or passes an item; a list holds fewer of each than this.
    for (let guard = 0; at !== to && guard < count * 2 + 2; guard += 1) {
      const now = seqAt({ ...document, sourceText: out }, listPointer);
      const layout = now && !now.flow ? blockLayout(out, now.items as YamlNode[]) : null;
      if (!layout) return { ok: false, message: UNSAFE_LIST };
      const step = blockStep(out, layout, at, by);
      if (!step) return { ok: false, message: UNSAFE_LIST };
      out = step.text;
      at = step.index;
    }
    if (at !== to) return { ok: false, message: UNSAFE_LIST };
    return checked({ ok: true, sourceText: out, pointer: moved }, document, meant);
  }
  // JSON: the list set in its new order.
  const parsed = JSON.parse(document.sourceText) as unknown;
  const list = valueAtPath(parsed, pathOf(listPointer));
  if (!Array.isArray(list)) return { ok: false, message: `${listPointer} is no list.` };
  return edit(
    document,
    [{ pointer: listPointer, op: 'set', value: reorder(list, from, to) }],
    moved,
  );
}

/**
 * Renames the id at `idPointer` to `next` and every reference to the old id with it, in one edit
 * (Task 7's ruling as the Phase 2 review turned it: Rename and update N references is the default,
 * so nothing is left dangling for the findings to flag).
 */
export function renameId(
  document: SourceDocument,
  idPointer: string,
  next: string,
  data: unknown,
): ListEdit {
  const old = valueAtPath(data, pathOf(idPointer));
  const edits: { pointer: string; op: 'set'; value: unknown }[] = [
    { pointer: idPointer, op: 'set', value: next },
  ];
  if (typeof old === 'string' && old !== '')
    for (const { pointer } of referrers(data, old)) edits.push({ pointer, op: 'set', value: next });
  return edit(document, edits, idPointer.slice(0, idPointer.lastIndexOf('/')));
}

/**
 * Whether a record in its own list (Evidence, Chronology) shows on no page (the Phase 2 review's
 * I3): private, or named by no list or section. A chronology section with no items of its own
 * shows every entry.
 */
export function offPage(data: unknown, listPointer: string, item: unknown): boolean {
  if (listPointer !== '/evidence' && listPointer !== '/chronology') return false;
  if (!isRecord(item) || typeof item.id !== 'string') return false;
  if (item.visibility === 'private') return true;
  const sections = isRecord(data) && Array.isArray(data.sections) ? data.sections : [];
  if (
    listPointer === '/chronology' &&
    sections.some(
      (section) =>
        isRecord(section) && section.kind === 'chronology' && section.items === undefined,
    )
  )
    return false;
  return referrers(data, item.id).length === 0;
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
export function rowSummary(item: unknown): string {
  if (typeof item === 'string') return oneLine(item);
  if (!isRecord(item)) return '';
  for (const key of SUMMARY_KEYS) {
    const value = item[key];
    if (typeof value === 'string' && value.trim() !== '') return oneLine(value);
  }
  return '';
}
