import { shapeAt, type ContentShape, type Shape, type ShapeField } from './content-shape';
import { RECORD_HOMES, type DrawerEntry, type ItemField } from './drawer';
import { rowSummary } from './list-edits';

// An item list's rows (Studio v1.1, §5.4.5): what an open row shows first, and every field
// inside a list's items, for Find a field. An open row shows its most-used fields and the ones
// it can't do without, then the rest, its id among them, under More fields; images are Edit as
// file's. A section's reference row opens the record it names, in place. Framework-free.

type ObjectShape = Extract<Shape, { kind: 'object' }>;

/** What names an item, by preference: only the first an item's shape has is shown first. */
const NAMING = ['title', 'name', 'label'] as const;

/** What an item says, shown first when its shape has it. */
const SAYING = new Set(['tagline', 'statement', 'summary', 'body', 'text', 'message']);

/**
 * An open row's fields: first what names it (its title, else its name, else its label), what it
 * says, and what it can't do without (never its id), in the schema's order; under More fields
 * the rest, the id among them, so a music work's record label waits there. An image, a placement
 * or a media list is in neither: Edit as file holds them.
 */
export function splitShape(shape: ObjectShape): {
  readonly first: readonly ShapeField[];
  readonly more: readonly ShapeField[];
} {
  const shown = shape.fields.filter((field) => field.shape.kind !== 'file');
  const naming = NAMING.find((key) => shown.some((field) => field.key === key));
  const isFirst = (field: ShapeField) =>
    field.shape.kind !== 'id' && (field.key === naming || SAYING.has(field.key) || field.required);
  return { first: shown.filter(isFirst), more: shown.filter((field) => !isFirst(field)) };
}

/**
 * The fields the schema groups under one medium or one type, as its comments do ("// Writing.",
 * "// Music.", "// Talk."…), by the list the items are in and the key that tells them apart. A
 * field here applies only to those; every other field applies to every item. An extension's
 * medium (`<package>/<name>`) gets every field. list-rows.test.ts holds each key to the schema.
 */
export const ONLY_FOR: Readonly<
  Record<
    string,
    { readonly by: string; readonly fields: Readonly<Record<string, readonly string[]>> }
  >
> = {
  '/works': {
    by: 'medium',
    fields: {
      excerpt: ['writing'],
      publication: ['writing'],
      publishedAt: ['writing'],
      readingTimeMinutes: ['writing'],
      tags: ['writing'],
      artist: ['music'],
      releasedAt: ['music'],
      label: ['music'],
      tracks: ['music'],
      series: ['audio-video'],
      number: ['audio-video'],
      durationMinutes: ['audio-video'],
      showNotes: ['audio-video'],
      guests: ['audio-video'],
      audioUrl: ['audio-video'],
      videoUrl: ['audio-video'],
    },
  },
  '/evidence': {
    by: 'type',
    fields: {
      authors: ['publication'],
      venue: ['publication'],
      publishedAt: ['publication'],
      abstract: ['publication'],
      citation: ['publication'],
      doi: ['publication'],
      pdfUrl: ['publication'],
      awards: ['publication'],
      location: ['talk'],
      presentedAt: ['talk'],
      format: ['talk'],
      slidesUrl: ['talk'],
      videoUrl: ['talk'],
      organization: ['award'],
      receivedAt: ['award'],
      number: ['patent'],
      status: ['patent'],
      filedAt: ['patent'],
      grantedAt: ['patent'],
      inventors: ['patent'],
      assignee: ['patent'],
      publication: ['press'],
      excerpt: ['press'],
      author: ['press'],
      locationLabel: ['external-work'],
      categories: ['external-work'],
      highlights: ['external-work'],
      urlLabel: ['external-work'],
      buttonText: ['external-work'],
      iconName: ['external-work'],
    },
  },
};

/** Whether `field` applies to `item` in the list at `listPointer`: its medium's or type's, or every item's. */
export function applies(listPointer: string, field: string, item: unknown): boolean {
  const rule = ONLY_FOR[listPointer];
  const only = rule?.fields[field];
  if (!rule || !only) return true;
  const kind = isRecord(item) ? item[rule.by] : undefined;
  if (typeof kind !== 'string' || kind.includes('/')) return true;
  return only.includes(kind);
}

/** Whether `value` holds something: text that isn't blank, a list with items, any number or switch. */
const holds = (value: unknown): boolean =>
  value !== undefined &&
  value !== null &&
  !(typeof value === 'string' && value.trim() === '') &&
  !(Array.isArray(value) && value.length === 0) &&
  !(isRecord(value) && Object.keys(value).length === 0);

/**
 * An open row's fields (the Phase 2 review's I9): what names it and says it, first, as
 * splitShape has them; then every other field it holds; then the empty ones that apply to its
 * medium or type, behind one Add a field; its id under More fields. A software work never offers
 * Artist, Tracks, Label or Duration.
 */
export function rowFields(
  shape: ObjectShape,
  item: unknown,
  listPointer: string,
): {
  readonly first: readonly ShapeField[];
  readonly filled: readonly ShapeField[];
  readonly addable: readonly ShapeField[];
  readonly more: readonly ShapeField[];
} {
  const { first, more } = splitShape(shape);
  const own = isRecord(item) ? item : {};
  const rest = more.filter((field) => field.shape.kind !== 'id');
  return {
    first,
    filled: rest.filter((field) => holds(own[field.key])),
    addable: rest.filter(
      (field) => !holds(own[field.key]) && applies(listPointer, field.key, item),
    ),
    more: more.filter((field) => field.shape.kind === 'id'),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The value at a JSON pointer in `data`, or undefined. */
export function valueAt(data: unknown, pointer: string): unknown {
  if (pointer === '') return data;
  let at = data;
  for (const raw of pointer.slice(1).split('/')) {
    const segment = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (Array.isArray(at)) at = at[Number(segment)];
    else if (isRecord(at)) at = at[segment];
    else return undefined;
  }
  return at;
}

/** The list that holds each kind of record a section names. */
const RECORDS: Readonly<Record<string, string>> = {
  works: 'works',
  evidence: 'evidence',
  chronology: 'chronology',
};

/**
 * The record a section's reference row names, as the row opens it: its place in the document,
 * or null when the list isn't a section's records or the id names nothing.
 */
export function recordAt(data: unknown, listPointer: string, id: unknown): string | null {
  const match = /^\/sections\/(\d+)\/items$/.exec(listPointer);
  if (!match || typeof id !== 'string' || !isRecord(data) || !Array.isArray(data.sections))
    return null;
  const section = data.sections[Number(match[1])];
  const kind = isRecord(section) ? RECORDS[String(section.kind)] : undefined;
  const records = kind ? data[kind] : undefined;
  if (!kind || !Array.isArray(records)) return null;
  const index = records.findIndex((record) => isRecord(record) && record.id === id);
  return index < 0 ? null : `/${kind}/${index}`;
}

/** Every field inside the items of the open entries' lists, for Find a field. */
export function itemFields(
  entries: readonly DrawerEntry[],
  content: ContentShape,
  data: unknown,
): readonly ItemField[] {
  const found: ItemField[] = [];

  const inObject = (
    entry: string,
    shape: ObjectShape,
    pointer: string,
    value: unknown,
    rows: readonly string[],
    place: string,
  ) => {
    const own = isRecord(value) ? value : {};
    for (const field of shape.fields) {
      const at = `${pointer}/${field.key}`;
      const held = own[field.key];
      if (field.shape.kind === 'text' || field.shape.kind === 'choice') {
        found.push({
          entry,
          pointer: at,
          label: field.label,
          value: typeof held === 'string' ? held : '',
          place,
          rows,
        });
      } else if (field.shape.kind === 'object') {
        inObject(entry, field.shape, at, held, rows, place);
      } else if (field.shape.kind === 'list') {
        inList(entry, field.shape, at, held, rows, place, field.label);
      }
    }
  };

  const inList = (
    entry: string,
    shape: Extract<Shape, { kind: 'list' }>,
    pointer: string,
    value: unknown,
    rows: readonly string[],
    place: string,
    label: string,
  ) => {
    if (!Array.isArray(value)) return;
    value.forEach((item, index) => {
      const at = `${pointer}/${index}`;
      if (shape.of.kind === 'text') {
        found.push({
          entry,
          pointer: at,
          label,
          value: typeof item === 'string' ? item : '',
          place,
          rows,
        });
      } else if (shape.of.kind === 'object') {
        inObject(
          entry,
          shape.of,
          at,
          item,
          [...rows, at],
          rowSummary(item) || `${label} ${index + 1}`,
        );
      } else if (shape.of.kind === 'ref') {
        // A section's row opens the record it names: its fields are found there.
        const record = recordAt(data, pointer, item);
        const recordShape = record ? shapeAt(content, data, record) : null;
        if (record && recordShape?.kind === 'object') {
          const held = valueAt(data, record);
          inObject(
            entry,
            recordShape,
            record,
            held,
            [...rows, at],
            rowSummary(held) || String(item),
          );
        }
      }
    });
  };

  // A record a section names is found in that section's row; its own entry (Evidence,
  // Chronology) finds the rest, so each field is found once (the Phase 2 review's I3).
  const ordered = [
    ...entries.filter(({ key }) => !RECORD_HOMES.has(key)),
    ...entries.filter(({ key }) => RECORD_HOMES.has(key)),
  ];
  for (const entry of ordered) {
    for (const list of entry.lists) {
      const shape = shapeAt(content, data, list.pointer);
      if (shape?.kind !== 'list') continue;
      inList(
        entry.key,
        shape,
        list.pointer,
        valueAt(data, list.pointer),
        [],
        entry.name,
        list.label,
      );
    }
  }
  const seen = new Set<string>();
  return found.filter(({ pointer }) => !seen.has(pointer) && seen.add(pointer));
}
