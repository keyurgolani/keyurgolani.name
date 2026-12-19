import {
  fieldAddress,
  RECORD_ROOTS,
  type AddressSegment,
} from '@portfolio/variant-contract/field-address';
import { shapeAt, type ContentShape } from './content-shape';

// Committed text shows at once (the owner's decision, 2026-11-29; Studio v1.1, §5.4.2 and
// §5.4.4): a committed text step that changes exactly one plain-text field, and nothing else,
// is one the frame can show before its reload, at that field's address. A Markdown field, a key
// added or taken out, a list's add, remove or move, or two fields at once wait for the reload.
// `was` is what the frame shows there now: the text last shown, else the rendered version's.
// Framework-free.

/** One field's change the frame can show at once. */
export interface ShownChange {
  readonly field: string;
  readonly was: string;
  readonly text: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * The one leaf where `before` and `after` differ, as a path, when it's the only difference and a
 * string on both sides; null when there's none, more than one, or anything else changed (a list's
 * length, a key added or taken out, a value of another kind).
 */
function oneTextLeaf(before: unknown, after: unknown): (string | number)[] | null {
  const found: (string | number)[][] = [];
  let other = false;
  const walk = (a: unknown, b: unknown, path: (string | number)[]) => {
    if (other || found.length > 1) return;
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
        other = true;
        return;
      }
      a.forEach((item, index) => walk(item, b[index], [...path, index]));
      return;
    }
    if (isRecord(a) || isRecord(b)) {
      if (!isRecord(a) || !isRecord(b)) {
        other = true;
        return;
      }
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const key of keys) {
        if (!Object.hasOwn(a, key) || !Object.hasOwn(b, key)) {
          other = true;
          return;
        }
        walk(a[key], b[key], [...path, key]);
      }
      return;
    }
    if (a === b) return;
    if (typeof a === 'string' && typeof b === 'string') found.push(path);
    else other = true;
  };
  walk(before, after, []);
  return !other && found.length === 1 ? found[0]! : null;
}

/** A path's address: a record collection's or the sections' item by its id, any other list by index. */
function addressOf(path: readonly (string | number)[], data: unknown): string | null {
  const [root, index, ...rest] = path;
  if (typeof root !== 'string') return null;
  if ((RECORD_ROOTS as readonly string[]).includes(root) && typeof index === 'number') {
    const list = isRecord(data) ? data[root] : undefined;
    const record = Array.isArray(list) ? (list[index] as unknown) : undefined;
    const id = isRecord(record) ? record.id : undefined;
    if (typeof id !== 'string') return null;
    return fieldAddress(root, id, ...(rest as AddressSegment[]));
  }
  return fieldAddress(...(path as AddressSegment[]));
}

/** The change a committed text step makes that the frame can show at once, or null. */
export function shownChange(args: {
  readonly before: unknown;
  readonly after: unknown;
  readonly shape: ContentShape;
  /** What the frame shows at an address: the text last shown there, else the rendered version's value. */
  readonly showing: (address: string) => string | null;
}): ShownChange | null {
  const { before, after, shape, showing } = args;
  const path = oneTextLeaf(before, after);
  if (!path) return null;
  const pointer = `/${path.join('/')}`;
  const at = shapeAt(shape, after, pointer);
  // Plain text alone: Markdown waits for the reload, rendered by the composition's renderer.
  if (at?.kind !== 'text' || at.long) return null;
  const field = addressOf(path, after);
  if (field === null) return null;
  const was = showing(field);
  if (was === null) return null;
  let text: unknown = after;
  for (const segment of path) text = (text as Record<string | number, unknown>)[segment];
  return typeof text === 'string' ? { field, was, text } : null;
}
