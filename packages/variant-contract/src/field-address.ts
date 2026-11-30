// A field's address in a preview render (Studio v1.1, §5.4.2): where a composition's marker says
// its text comes from, in the content sweep's own path form. A record collection or the sections
// take the record's id in brackets (`works[atlas]`), since the public view keeps only the visible
// ones; every other list takes its index (`links[0]`), which the view never shifts. Plain text, so
// it survives a client island's props and a copied object alike. Imports nothing: Studio's chunks
// read it through the ./field-address subpath, with no zod.

/** One step of an address: a key, a list's index, or a record's id after its collection. */
export type AddressSegment = string | number;

/** The lists whose items the public view filters, so an address names them by id. */
export const RECORD_ROOTS = ['works', 'evidence', 'chronology', 'sections'] as const;

/** The attribute that marks an element whose visible text is one field's. */
export const FIELD_ATTRIBUTE = 'data-studio-field';

/** The attribute that marks a list item's root. */
export const ITEM_ATTRIBUTE = 'data-studio-item';

/**
 * The attribute a copy the page makes at runtime carries beside its field's (a running head that
 * names the section being read): Studio shows text there too, but never roves to it, tracks it or
 * focuses it, since it moves.
 */
export const COPY_ATTRIBUTE = 'data-studio-copy';

/**
 * The attribute a field marker carries when its text isn't the field's value word for word (a
 * sentence's full stop added, an initial lowered, a cut): Studio never shows a new value there
 * at once, since only the composition knows what it makes of it, and waits for the reload.
 */
export const DERIVED_ATTRIBUTE = 'data-studio-derived';

/**
 * The attribute an element of the page's own that works as a control carries (a palette's key,
 * a dock's tab), outside every marker: in Studio's Content a click or a key on it is the page's.
 * Native controls (a summary, a button, a link) need none.
 */
export const CONTROL_ATTRIBUTE = 'data-studio-control';

/** The longest an address runs. */
export const MAX_ADDRESS = 512;

/** The top-level lists of record ids the public view filters. */
const REFERENCES = new Set(['featured', 'proof', 'archive']);
/** The section kinds whose items are record ids. */
const LISTING = new Set(['works', 'evidence', 'chronology']);

const KEY = /^[A-Za-z][A-Za-z0-9]*$/;
const ROOT = /^[a-z][A-Za-z0-9]*$/;
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const INDEX = /^(?:0|[1-9][0-9]{0,8})$/;
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

const isRecordRoot = (root: string) => (RECORD_ROOTS as readonly string[]).includes(root);

/**
 * The address of the field at `at`: its root, the record's id after a record collection, then
 * each key (`.title`) or index (`[1]`). `fieldAddress('works', 'atlas', 'highlights', 1)` is
 * `works[atlas].highlights[1]`.
 */
export function fieldAddress(...at: readonly AddressSegment[]): string {
  const [root, ...rest] = at;
  let out = String(root ?? '');
  let index = 0;
  if (isRecordRoot(out) && rest.length > 0) {
    out += `[${String(rest[0])}]`;
    index = 1;
  }
  for (const segment of rest.slice(index))
    out += typeof segment === 'number' ? `[${segment}]` : `.${segment}`;
  return out;
}

/** The steps an address names, or null when it isn't one: a record's id as text, an index as a number. */
export function parseFieldAddress(address: string): readonly AddressSegment[] | null {
  if (address.length === 0 || address.length > MAX_ADDRESS) return null;
  const root = /^[^.[]+/.exec(address)?.[0];
  if (!root || !ROOT.test(root) || FORBIDDEN.has(root)) return null;
  const out: AddressSegment[] = [root];
  let rest = address.slice(root.length);
  if (isRecordRoot(root)) {
    const id = /^\[([^\]]*)\]/.exec(rest);
    if (!id || !ID.test(id[1]!)) return null;
    out.push(id[1]!);
    rest = rest.slice(id[0].length);
  }
  while (rest.length > 0) {
    const key = /^\.([^.[]+)/.exec(rest);
    if (key) {
      if (!KEY.test(key[1]!) || FORBIDDEN.has(key[1]!)) return null;
      out.push(key[1]!);
      rest = rest.slice(key[0].length);
      continue;
    }
    const index = /^\[([^\]]*)\]/.exec(rest);
    if (index && INDEX.test(index[1]!)) {
      out.push(Number(index[1]));
      rest = rest.slice(index[0].length);
      continue;
    }
    return null;
  }
  return out;
}

/**
 * The reference list `segments` index, or null: a list of record ids the public view filters,
 * leaving a hidden record out (`featured`, `proof`, `archive`, a works, evidence or chronology
 * section's `items`, a work's `evidence`, a chronology entry's `works`, a custom section item's
 * `evidence`). An index there names no
 * fixed place in the source, so a marker names the record by its id instead. `kindOf` gives a
 * section's kind by its id.
 */
export function referenceIndexed(
  segments: readonly AddressSegment[],
  kindOf: (sectionId: string) => string | undefined,
): string | null {
  const [root, id, list, index, inner, innerIndex] = segments;
  if (typeof root !== 'string') return null;
  if (REFERENCES.has(root) && typeof id === 'number') return root;
  if (
    root === 'sections' &&
    typeof id === 'string' &&
    list === 'items' &&
    typeof index === 'number' &&
    inner === 'evidence' &&
    typeof innerIndex === 'number'
  ) {
    return fieldAddress(root, id, list, index, inner);
  }
  if (typeof id !== 'string' || typeof index !== 'number') return null;
  const listed =
    (root === 'sections' && list === 'items' && LISTING.has(kindOf(id) ?? '')) ||
    (root === 'works' && list === 'evidence') ||
    (root === 'chronology' && list === 'works');
  return listed ? fieldAddress(root, id, list as string) : null;
}
