import 'server-only';
import {
  composeSchemas,
  MarkdownSchema,
  RefSchema,
  WORK_MEDIA,
  WorkMediumSchema,
} from '@portfolio/schema';
import {
  labelOf,
  REFERENCE_PLACES,
  type ContentShape,
  type RefTarget,
  type Shape,
  type ShapeField,
} from '~/lib/studio/content-shape';

// The content schema as Studio reads it (Studio v1.1, §5.4.5): the PortfolioSchema the store
// validates with, and each core section kind's, walked once into plain data on the server, so
// Studio's chunks never load zod. An object's fields, a list's items, a field's kind of text,
// a choice's options, an item's id, and a reference's target (REFERENCE_PLACES, which the
// validator's references() holds it to); an image, a placement, media assets and anything the
// walker can't read are Edit as file's.

/** What zod 4 keeps of a schema, as far as the walk reads it. */
interface Definition {
  readonly type: string;
  readonly innerType?: Walkable;
  readonly element?: Walkable;
  readonly shape?: Readonly<Record<string, Walkable>>;
  readonly entries?: Readonly<Record<string, string | number>>;
}
interface Walkable {
  readonly _zod: { readonly def: Definition };
}

/** Never a field: what a document says of itself, and extensions' own data. A literal is never
 * one either, as a section's `kind` is. */
const SKIPPED = new Set(['schemaVersion', 'extensions']);

/** The reference place whose pattern is `path`, as the walk writes it. */
function refAt(path: readonly string[]): RefTarget | null {
  const key = path.join('/');
  return REFERENCE_PLACES.find((place) => place.path.join('/') === key)?.to ?? null;
}

function walker(files: ReadonlySet<Walkable>) {
  const unwrap = (schema: Walkable): { schema: Walkable; required: boolean } => {
    let at = schema;
    let required = true;
    for (;;) {
      const { type, innerType } = at._zod.def;
      if ((type === 'optional' || type === 'default' || type === 'nullable') && innerType) {
        required = false;
        at = innerType;
        continue;
      }
      return { schema: at, required };
    }
  };

  const walk = (given: Walkable, path: readonly string[], key: string): Shape => {
    const { schema } = unwrap(given);
    if (files.has(schema)) return { kind: 'file' };
    const def = schema._zod.def;
    switch (def.type) {
      case 'object': {
        const fields: ShapeField[] = [];
        for (const [name, child] of Object.entries(def.shape ?? {})) {
          if (SKIPPED.has(name) || unwrap(child).schema._zod.def.type === 'literal') continue;
          const shape = walk(child, [...path, name], name);
          fields.push({
            key: name,
            label: labelOf(name),
            required: unwrap(child).required,
            shape,
          });
        }
        return { kind: 'object', fields };
      }
      case 'array': {
        const of = def.element
          ? walk(def.element, [...path, '*'], key)
          : ({ kind: 'file' } as const);
        return of.kind === 'file' ? { kind: 'file' } : { kind: 'list', of };
      }
      case 'string': {
        if (schema === (RefSchema as unknown as Walkable)) {
          if (key === 'id') return { kind: 'id' };
          const to = refAt(path);
          return to ? { kind: 'ref', to } : { kind: 'text', long: false };
        }
        // A work's medium: one of the platform's, or an extension's own, so text with suggestions.
        if (schema === (WorkMediumSchema as unknown as Walkable))
          return { kind: 'text', long: false, suggest: [...WORK_MEDIA] };
        return { kind: 'text', long: schema === (MarkdownSchema as unknown as Walkable) };
      }
      case 'enum':
        return { kind: 'choice', options: Object.values(def.entries ?? {}).map(String) };
      case 'number':
        return { kind: 'number' };
      case 'boolean':
        return { kind: 'switch' };
      default:
        return { kind: 'file' };
    }
  };
  return walk;
}

let made: ContentShape | null = null;

/** The PortfolioSchema the store validates with, walked once into a ContentShape. */
export function contentShape(): ContentShape {
  if (made) return made;
  const schemas = composeSchemas();
  const files = new Set<Walkable>([schemas.parts.Placement as unknown as Walkable]);
  const walk = walker(files);
  const portfolio = walk(schemas.PortfolioSchema as unknown as Walkable, [], '');
  if (portfolio.kind !== 'object') throw new Error('The portfolio schema is no object.');
  // Media assets need an upload flow Studio doesn't have: Edit as file's.
  const withoutMedia = {
    kind: 'object' as const,
    fields: portfolio.fields.map((field) =>
      field.key === 'media' ? { ...field, shape: { kind: 'file' as const } } : field,
    ),
  };
  const sections: Record<string, Extract<Shape, { kind: 'object' }>> = {};
  for (const section of schemas.coreSections as unknown as Walkable[]) {
    const kind = section._zod.def.shape?.kind?._zod.def as
      { values?: readonly string[] } | undefined;
    const name = kind?.values?.[0];
    if (!name) continue;
    const shape = walk(section, ['sections', `kind=${name}`], '');
    if (shape.kind === 'object') sections[name] = shape;
  }
  made = { portfolio: withoutMedia, sections };
  return made;
}
