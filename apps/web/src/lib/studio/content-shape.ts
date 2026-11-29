// The content schema as Studio reads it (Studio v1.1, §5.4.5): a plain description of every
// object, list and field the portfolio document holds, which the server walks once from the
// PortfolioSchema the store validates with (server/content-shape.ts) and hands each Studio page,
// as it does the appearance catalog. Studio's chunks never load zod. One list editor draws any
// list at any depth from it.

export type RefTarget = 'work' | 'evidence' | 'chronology';

export type Shape =
  /** `suggest`: the values the schema names, such as a work's media, any other text accepted too. */
  | { readonly kind: 'text'; readonly long: boolean; readonly suggest?: readonly string[] }
  | { readonly kind: 'choice'; readonly options: readonly string[] }
  | { readonly kind: 'number' }
  | { readonly kind: 'switch' }
  /** An item's own `id`. */
  | { readonly kind: 'id' }
  | { readonly kind: 'ref'; readonly to: RefTarget }
  | { readonly kind: 'object'; readonly fields: readonly ShapeField[] }
  | { readonly kind: 'list'; readonly of: Shape }
  /** Edit as file's: images, placements, media assets, and what the walker can't read. */
  | { readonly kind: 'file' };

export interface ShapeField {
  readonly key: string;
  readonly label: string;
  readonly required: boolean;
  readonly shape: Shape;
}

export interface ContentShape {
  readonly portfolio: Extract<Shape, { kind: 'object' }>;
  /** Each core section kind's own object; an extension's kind is absent, so it's Edit as file's. */
  readonly sections: Readonly<Record<string, Extract<Shape, { kind: 'object' }>>>;
}

/** A place in the document that names another item, and what that item is. */
export interface ReferencePlace {
  /** Its path: '*' any index, 'kind=works' a section of that kind. */
  readonly path: readonly string[];
  readonly to: RefTarget;
  /** How a line says what points at an item: a list's name, or the kind of item it's in. */
  readonly name: string;
}

/**
 * Where references sit and what they name, as the validator's `references()` resolves them
 * (packages/schema/src/pair-checks.ts; content-shape.test.ts holds the two together). In
 * document order, so a removal's notice reads in that order.
 */
export const REFERENCE_PLACES: readonly ReferencePlace[] = Object.freeze([
  { path: ['signature'], to: 'work', name: 'Signature' },
  { path: ['featured', '*'], to: 'work', name: 'Featured' },
  { path: ['proof', '*'], to: 'evidence', name: 'Proof' },
  { path: ['archive', '*'], to: 'work', name: 'Archive' },
  { path: ['works', '*', 'evidence', '*'], to: 'evidence', name: 'work' },
  { path: ['chronology', '*', 'branchesFrom'], to: 'chronology', name: 'chronology entry' },
  { path: ['chronology', '*', 'mergesInto'], to: 'chronology', name: 'chronology entry' },
  { path: ['chronology', '*', 'works', '*'], to: 'work', name: 'chronology entry' },
  { path: ['sections', 'kind=works', 'items', '*'], to: 'work', name: 'section' },
  { path: ['sections', 'kind=evidence', 'items', '*'], to: 'evidence', name: 'section' },
  { path: ['sections', 'kind=chronology', 'items', '*'], to: 'chronology', name: 'section' },
  {
    path: ['sections', 'kind=custom', 'items', '*', 'evidence', '*'],
    to: 'evidence',
    name: 'section',
  },
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Whether `segment` of a concrete path matches a place's `pattern` segment, over `data`. */
function segmentMatches(pattern: string, segment: string | number, at: unknown): boolean {
  if (pattern === '*') return typeof segment === 'number' || /^\d+$/.test(String(segment));
  if (pattern.startsWith('kind=')) {
    const index = Number(segment);
    if (!Array.isArray(at) || !Number.isInteger(index)) return false;
    const item = at[index];
    return isRecord(item) && item.kind === pattern.slice('kind='.length);
  }
  return pattern === String(segment);
}

/** The place `path` is in `data`, or null when it's no reference. */
export function placeAt(data: unknown, path: readonly (string | number)[]): ReferencePlace | null {
  for (const place of REFERENCE_PLACES) {
    if (place.path.length !== path.length) continue;
    let at: unknown = data;
    let ok = true;
    for (let index = 0; index < path.length && ok; index += 1) {
      const segment = path[index]!;
      ok = segmentMatches(place.path[index]!, segment, at);
      at = Array.isArray(at) ? at[Number(segment)] : isRecord(at) ? at[String(segment)] : undefined;
    }
    if (ok) return place;
  }
  return null;
}

/** What the reference at `path` in `data` names, or null when it's no reference. */
export function referenceAt(data: unknown, path: readonly (string | number)[]): RefTarget | null {
  return placeAt(data, path)?.to ?? null;
}

/** Better words than a field's name, where its name reads poorly. */
export const LABELS: Readonly<Record<string, string>> = Object.freeze({
  url: 'Link',
  sourceUrl: 'Source link',
  pdfUrl: 'PDF link',
  slidesUrl: 'Slides link',
  videoUrl: 'Video link',
  audioUrl: 'Audio link',
  organizationUrl: 'Organization link',
  urlLabel: 'Link label',
  asOf: 'As of',
  doi: 'DOI',
  lang: 'Language',
  readingTimeMinutes: 'Reading time (minutes)',
  durationMinutes: 'Duration (minutes)',
  durationSeconds: 'Duration (seconds)',
  iconName: 'Icon',
  branchesFrom: 'Branches from',
  mergesInto: 'Merges into',
});

/** A field's label: its better words, else its name in words, "organizationUrl" → "Organization link". */
export function labelOf(key: string): string {
  if (LABELS[key]) return LABELS[key];
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/\burl\b/g, 'link');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A JSON pointer's segments. */
function segmentsOf(pointer: string): string[] {
  if (pointer === '') return [];
  return pointer
    .slice(1)
    .split('/')
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'));
}

/** The shape at `pointer` in `data`: a section's by its `kind`, a list's item by its list; or null. */
export function shapeAt(shape: ContentShape, data: unknown, pointer: string): Shape | null {
  const segments = segmentsOf(pointer);
  let at: Shape | null = shape.portfolio;
  let value: unknown = data;
  let index = 0;
  if (segments[0] === 'sections' && segments.length >= 2) {
    const section =
      isRecord(data) && Array.isArray(data.sections)
        ? data.sections[Number(segments[1])]
        : undefined;
    const kind = isRecord(section) && typeof section.kind === 'string' ? section.kind : null;
    at = kind ? (shape.sections[kind] ?? null) : null;
    value = section;
    index = 2;
  }
  for (; index < segments.length && at; index += 1) {
    const segment = segments[index]!;
    if (at.kind === 'list') {
      at = at.of;
      value = Array.isArray(value) ? value[Number(segment)] : undefined;
      continue;
    }
    if (at.kind !== 'object') return null;
    at = at.fields.find((field) => field.key === segment)?.shape ?? null;
    value = isRecord(value) ? value[segment] : undefined;
  }
  return at;
}
