// A JSON document as an ordered tree, read without yaml (#9), so Demo
// Studio's first load needn't carry yaml to edit or locate in its JSON
// sample. Until #9, a JSON document's tree was yaml's composition of its text;
// this tree is built to be that one: the same key order, the same scalar
// values, read the way yaml's core schema reads them, and the same offsets,
// where each value, and each key, starts. Text yaml reads differently from
// JSON keeps going through yaml (yamlReadsAsJson() in yaml-needs.ts), so every JSON document
// edits and locates exactly as it did. The differential test
// (json-tree.test.ts) holds the two together, with yaml's path as its oracle.

/** 1-based line and column in the text: source.ts's SourcePosition (source.ts imports this module). */
interface Position {
  readonly line: number;
  readonly column: number;
}

/** What parseSource()'s locate() is: source.ts's Locate. */
type Locate = (path: readonly PropertyKey[], at?: 'value' | 'key') => Position | undefined;

export type JsonScalarValue = string | number | boolean | null;

export type JsonNode = JsonObject | JsonArray | JsonScalar;

/** A JSON object: its entries in the text's order. */
export interface JsonObject {
  readonly kind: 'object';
  /** Where its `{` is, or -1 for one an edit made. */
  readonly start: number;
  readonly entries: JsonEntry[];
}

export interface JsonEntry {
  readonly key: string;
  /** Where the key's opening quote is, or -1 for one an edit made. */
  readonly keyStart: number;
  value: JsonNode;
}

export interface JsonArray {
  readonly kind: 'array';
  /** Where its `[` is, or -1 for one an edit made. */
  readonly start: number;
  readonly items: JsonNode[];
}

export interface JsonScalar {
  readonly kind: 'scalar';
  /** Where its first character is, or -1 for one an edit made. */
  readonly start: number;
  readonly value: JsonScalarValue;
}

const SPACE = new Set([0x20, 0x09, 0x0a, 0x0d]);
const NUMBER = new Set([...'+-.0123456789eE'].map((char) => char.charCodeAt(0)));
const OPEN_OBJECT = 0x7b;
const CLOSE_OBJECT = 0x7d;
const OPEN_ARRAY = 0x5b;
const CLOSE_ARRAY = 0x5d;
const COMMA = 0x2c;
const QUOTE = 0x22;
const BACKSLASH = 0x5c;
/** What yaml's core schema reads as an integer, by parseInt; any other number is a float, by parseFloat. */
const INTEGER = /^[-+]?[0-9]+$/;

/**
 * The tree of text that is one JSON value: text parseSource() has accepted,
 * without a byte order mark. It keeps its own stack, so no nesting can make it
 * recurse.
 */
export function readJsonTree(text: string): JsonNode {
  let i = 0;
  const skipSpace = () => {
    while (i < text.length && SPACE.has(text.charCodeAt(i))) i++;
  };
  /** Moves past the string starting at i, and gives its value. */
  const string = (): string => {
    const start = i;
    let at = i + 1;
    for (let code = text.charCodeAt(at); code !== QUOTE; code = text.charCodeAt(at)) {
      at += code === BACKSLASH ? 2 : 1;
    }
    i = at + 1;
    return JSON.parse(text.slice(start, i)) as string;
  };
  const scalar = (): JsonScalar => {
    const start = i;
    const code = text.charCodeAt(i);
    if (code === QUOTE) return { kind: 'scalar', start, value: string() };
    const literal = (word: string, value: boolean | null): JsonScalar => {
      i += word.length;
      return { kind: 'scalar', start, value };
    };
    if (code === 0x74) return literal('true', true);
    if (code === 0x66) return literal('false', false);
    if (code === 0x6e) return literal('null', null);
    while (i < text.length && NUMBER.has(text.charCodeAt(i))) i++;
    const source = text.slice(start, i);
    return {
      kind: 'scalar',
      start,
      value: INTEGER.test(source) ? parseInt(source, 10) : parseFloat(source),
    };
  };

  const open: Array<JsonObject | JsonArray> = [];
  let root: JsonNode | undefined;
  let key: { readonly key: string; readonly keyStart: number } | undefined;
  /** Reads an object member's key and colon, at i. */
  const readKey = () => {
    const keyStart = i;
    key = { key: string(), keyStart };
    skipSpace();
    i++; // the colon
    skipSpace();
  };
  const place = (node: JsonNode) => {
    const parent = open.at(-1);
    if (!parent) root = node;
    else if (parent.kind === 'array') parent.items.push(node);
    else parent.entries.push({ key: key!.key, keyStart: key!.keyStart, value: node });
  };

  skipSpace();
  let expectValue = true;
  for (;;) {
    if (expectValue) {
      const code = text.charCodeAt(i);
      if (code === OPEN_OBJECT || code === OPEN_ARRAY) {
        const node: JsonObject | JsonArray =
          code === OPEN_OBJECT
            ? { kind: 'object', start: i, entries: [] }
            : { kind: 'array', start: i, items: [] };
        place(node);
        i++;
        skipSpace();
        if (text.charCodeAt(i) === (code === OPEN_OBJECT ? CLOSE_OBJECT : CLOSE_ARRAY)) {
          i++;
          skipSpace();
          expectValue = false;
          continue;
        }
        open.push(node);
        if (node.kind === 'object') readKey();
        continue;
      }
      place(scalar());
      skipSpace();
      expectValue = false;
      continue;
    }
    const container = open.at(-1);
    if (!container) return root!;
    if (text.charCodeAt(i) === COMMA) {
      i++;
      skipSpace();
      if (container.kind === 'object') readKey();
      expectValue = true;
      continue;
    }
    // The container's closing bracket.
    i++;
    skipSpace();
    open.pop();
  }
}

/**
 * Where a path starts in the text the tree was read from, as parseSource()'s
 * locate() gives it: a value's first character, or with `key` the key naming
 * it, or for a path the document lacks the nearest ancestor it has. Lines
 * start after each `\n`, and columns count UTF-16 units, both from 1, as
 * yaml's LineCounter counts them.
 */
export function jsonLocate(text: string, root: JsonNode): Locate {
  let lines: number[] | undefined;
  const position = (offset: number): Position => {
    if (!lines) {
      lines = [0];
      for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) {
        lines.push(at + 1);
      }
    }
    // The last line starting at or before the offset.
    let low = 0;
    let high = lines.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (lines[middle]! <= offset) low = middle;
      else high = middle - 1;
    }
    return { line: low + 1, column: offset - lines[low]! + 1 };
  };
  // Each object's keys, indexed the first time a path goes through it.
  const indexes = new WeakMap<JsonObject, Map<string, JsonEntry>>();
  const entryIn = (object: JsonObject, name: string): JsonEntry | undefined => {
    let index = indexes.get(object);
    if (!index) {
      index = new Map();
      for (const entry of object.entries) if (!index.has(entry.key)) index.set(entry.key, entry);
      indexes.set(object, index);
    }
    return index.get(name);
  };
  const childOf = (node: JsonNode, segment: PropertyKey): JsonNode | undefined => {
    if (node.kind === 'object') return entryIn(node, String(segment))?.value;
    if (node.kind === 'array') {
      const index = Number(segment);
      return Number.isInteger(index) && index >= 0 ? node.items[index] : undefined;
    }
    return undefined;
  };
  return (path, at = 'value') => {
    let node: JsonNode | undefined = root;
    let start = root.start;
    for (const [depth, segment] of path.entries()) {
      if (at === 'key' && depth === path.length - 1 && node.kind === 'object') {
        const entry = entryIn(node, String(segment));
        if (entry) return position(entry.keyStart);
      }
      node = childOf(node, segment);
      if (node === undefined) break;
      start = node.start;
    }
    return position(start);
  };
}

/** A plain JSON value as a tree, its objects' keys in Object.keys() order, as yaml's createNode() makes one. */
export function jsonNode(value: unknown): JsonNode {
  if (Array.isArray(value)) return { kind: 'array', start: -1, items: value.map(jsonNode) };
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return {
      kind: 'object',
      start: -1,
      entries: Object.keys(record).map((key) => ({
        key,
        keyStart: -1,
        value: jsonNode(record[key]),
      })),
    };
  }
  return { kind: 'scalar', start: -1, value: value as JsonScalarValue };
}

/** The tree's data, as yaml's toJS() gives a document's: every key an own property. */
export function jsonData(node: JsonNode): unknown {
  if (node.kind === 'array') return node.items.map(jsonData);
  if (node.kind === 'object') {
    const record: Record<string, unknown> = {};
    for (const { key, value } of node.entries) {
      Object.defineProperty(record, key, {
        value: jsonData(value),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return record;
  }
  return node.value;
}
