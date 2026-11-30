import type { ReactNode } from 'react';
import {
  CONTROL_ATTRIBUTE,
  COPY_ATTRIBUTE,
  DERIVED_ATTRIBUTE,
  FIELD_ATTRIBUTE,
  fieldAddress,
  ITEM_ATTRIBUTE,
  type AddressSegment,
} from '@portfolio/variant-contract/field-address';
import type { VariantRenderInput } from '@portfolio/variant-contract';

// A composition's marks for Studio's click to edit (contract 2.2, Studio v1.1, §5.4.2). In a
// preview render (`input.marks`), each element whose visible text is one field's carries that
// field's address, and each list item's root its item's; in a public render every helper adds
// nothing, so public HTML is byte for byte what it was. An address is plain text: a client island
// takes it from its server parent (addressFor) and spreads markProps, never calls fieldMark itself.
// A marker's text is its field's value word for word, or the marker says it's derived (a full stop
// added, an initial lowered, a cut): Studio shows a new value at once only where it's word for word.
// A copy the page makes at runtime (a running head) carries COPY_ATTRIBUTE beside the field's, and
// an element of the page's own that works as a control, outside every marker, controlMark.

export { CONTROL_ATTRIBUTE, COPY_ATTRIBUTE, DERIVED_ATTRIBUTE };

/** What the helpers read of a render input. */
export type MarkInput = Pick<VariantRenderInput, 'marks'>;

/**
 * What tags a span the preview adds (Mark's, MarkedList's), so a paint check tells it from the
 * page's own spans, which a marker may sit on too.
 */
export const MARK_ATTRIBUTE = 'data-studio-mark';

type FieldMarkProps = { readonly 'data-studio-field'?: string };
type ItemMarkProps = { readonly 'data-studio-item'?: string };
type DerivedProps = { readonly 'data-studio-derived'?: '' };
type ControlProps = { readonly 'data-studio-control'?: '' };

/** The field mark for the element that shows the field at `at`: `{...fieldMark(input, 'identity', 'name')}`. */
export function fieldMark(input: MarkInput, ...at: AddressSegment[]): FieldMarkProps {
  return input.marks ? { [FIELD_ATTRIBUTE]: fieldAddress(...at) } : {};
}

/**
 * The field mark for an element whose text the composition makes from the field's value rather
 * than showing it word for word (`asSentence(value)`, a lowered initial, a first sentence): Studio
 * waits for the reload there. `{...derivedMark(input, 'evidence', id, 'organization')}`.
 */
export function derivedMark(
  input: MarkInput,
  ...at: AddressSegment[]
): FieldMarkProps & DerivedProps {
  return input.marks ? { [FIELD_ATTRIBUTE]: fieldAddress(...at), [DERIVED_ATTRIBUTE]: '' } : {};
}

/**
 * The mark for an element of the page's own that works as a control without being a native one
 * (a summary, a button, a link need none): in Studio's Content a click or a key on it is the
 * page's, outside every marker.
 */
export function controlMark(input: MarkInput): ControlProps {
  return input.marks ? { [CONTROL_ATTRIBUTE]: '' } : {};
}

/** The item mark for a list item's root: a work card, a link, an entry. */
export function itemMark(input: MarkInput, ...at: AddressSegment[]): ItemMarkProps {
  return input.marks ? { [ITEM_ATTRIBUTE]: fieldAddress(...at) } : {};
}

/** The address of `at` in a preview render, for a client island's props; null in a public one. */
export function addressFor(input: MarkInput, ...at: AddressSegment[]): string | null {
  return input.marks ? fieldAddress(...at) : null;
}

/**
 * A client island's address props, each one that's there: `{...addresses({ field, item })}`. A
 * public render's nulls are left out, so its hydration data holds no address prop at all (the
 * Phase 3 review's I4).
 */
export function addresses<K extends string>(
  props: Readonly<Record<K, string | null>>,
): Partial<Record<K, string>> {
  return Object.fromEntries(
    Object.entries(props).filter(([, address]) => address !== null),
  ) as Partial<Record<K, string>>;
}

/** The marks a client island spreads, from the addresses its server parent gave it; `derived` as derivedMark's. */
export function markProps(
  field: string | null,
  item: string | null = null,
  { derived = false }: { readonly derived?: boolean } = {},
): FieldMarkProps & ItemMarkProps & DerivedProps {
  return {
    ...(field === null ? {} : { [FIELD_ATTRIBUTE]: field }),
    ...(item === null ? {} : { [ITEM_ATTRIBUTE]: item }),
    ...(field !== null && derived ? { [DERIVED_ATTRIBUTE]: '' as const } : {}),
  };
}

/**
 * One field's text inside an element that holds more (`{now.title}, at {now.organization}`): a
 * span with the field's mark in a preview render, the text alone in a public one. Mark an existing
 * element with fieldMark wherever one element shows one field: a span is new markup to the page.
 * With `item`, the span is the item's too; with neither, it's a wrapper a preview render needs
 * around marked parts, as a joined line's, that the public render holds as one run of text. With
 * `derived`, its text is made from the value, as derivedMark's.
 */
export function Mark({
  input,
  at,
  item,
  derived = false,
  children,
}: {
  readonly input: MarkInput;
  readonly at?: readonly AddressSegment[];
  readonly item?: readonly AddressSegment[];
  readonly derived?: boolean;
  readonly children?: ReactNode;
}): ReactNode {
  // A public render gives back its children as they came: one child as itself, never in an
  // array of its own, so the page's hydration data keeps its shape (the Phase 3 review's I4).
  if (!input.marks)
    return Array.isArray(children) && children.length === 1 ? children[0] : children;
  return (
    <span
      {...{ [MARK_ATTRIBUTE]: '' }}
      {...(at ? (derived ? derivedMark(input, ...at) : fieldMark(input, ...at)) : {})}
      {...(item ? itemMark(input, ...item) : {})}
    >
      {children}
    </span>
  );
}

/** One name of a MarkedList: its text, and where it comes from. */
export interface MarkedName {
  readonly text: string;
  /** Its field; or none, with `node`, for a name made of several fields. */
  readonly at?: readonly AddressSegment[];
  /** In a preview render, what stands for the name: its fields, each in its own Mark. */
  readonly node?: ReactNode;
  /** The item the name stands for, where the list holds no element of its own for it. */
  readonly item?: readonly AddressSegment[];
}

const lists = new Map<string, Intl.ListFormat>();

/**
 * Names joined as formatNames joins them ("A, B, and C"), each from a field of its own: in a
 * public render the very string formatNames gives, in a preview one each name in its Mark, the
 * list's words between them as the language writes them.
 */
export function MarkedList({
  input,
  ctx,
  names,
}: {
  readonly input: MarkInput;
  readonly ctx: { readonly formatLocale: string };
  readonly names: readonly MarkedName[];
}): ReactNode {
  const shown = names.filter(({ text }) => text.trim() !== '');
  let format = lists.get(ctx.formatLocale);
  if (!format) {
    format = new Intl.ListFormat(ctx.formatLocale, { style: 'long', type: 'conjunction' });
    lists.set(ctx.formatLocale, format);
  }
  if (!input.marks) return format.format(shown.map(({ text }) => text));
  let next = 0;
  return format.formatToParts(shown.map(({ text }) => text)).map((part, index) => {
    if (part.type !== 'element') return part.value;
    const name = shown[next++]!;
    return (
      <Mark
        key={index}
        input={input}
        {...(name.at && name.node === undefined ? { at: name.at } : {})}
        {...(name.item ? { item: name.item } : {})}
      >
        {name.node ?? part.value}
      </Mark>
    );
  });
}
