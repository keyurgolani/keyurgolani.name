import type { ReactNode } from 'react';
import {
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

/** What the helpers read of a render input. */
export type MarkInput = Pick<VariantRenderInput, 'marks'>;

/**
 * What tags a span the preview adds (Mark's, MarkedList's), so a paint check tells it from the
 * page's own spans, which a marker may sit on too.
 */
export const MARK_ATTRIBUTE = 'data-studio-mark';

type FieldMarkProps = { readonly 'data-studio-field'?: string };
type ItemMarkProps = { readonly 'data-studio-item'?: string };

/** The field mark for the element that shows the field at `at`: `{...fieldMark(input, 'identity', 'name')}`. */
export function fieldMark(input: MarkInput, ...at: AddressSegment[]): FieldMarkProps {
  return input.marks ? { [FIELD_ATTRIBUTE]: fieldAddress(...at) } : {};
}

/** The item mark for a list item's root: a work card, a link, an entry. */
export function itemMark(input: MarkInput, ...at: AddressSegment[]): ItemMarkProps {
  return input.marks ? { [ITEM_ATTRIBUTE]: fieldAddress(...at) } : {};
}

/** The address of `at` in a preview render, for a client island's props; null in a public one. */
export function addressFor(input: MarkInput, ...at: AddressSegment[]): string | null {
  return input.marks ? fieldAddress(...at) : null;
}

/** The marks a client island spreads, from the addresses its server parent gave it. */
export function markProps(
  field: string | null,
  item: string | null = null,
): FieldMarkProps & ItemMarkProps {
  return {
    ...(field === null ? {} : { [FIELD_ATTRIBUTE]: field }),
    ...(item === null ? {} : { [ITEM_ATTRIBUTE]: item }),
  };
}

/**
 * One field's text inside an element that holds more (`{now.title}, at {now.organization}`): a
 * span with the field's mark in a preview render, the text alone in a public one. Mark an existing
 * element with fieldMark wherever one element shows one field: a span is new markup to the page.
 * With `item`, the span is the item's too; with neither, it's a wrapper a preview render needs
 * around marked parts, as a joined line's, that the public render holds as one run of text.
 */
export function Mark({
  input,
  at,
  item,
  children,
}: {
  readonly input: MarkInput;
  readonly at?: readonly AddressSegment[];
  readonly item?: readonly AddressSegment[];
  readonly children?: ReactNode;
}): ReactNode {
  if (!input.marks) return children;
  return (
    <span
      {...{ [MARK_ATTRIBUTE]: '' }}
      {...(at ? fieldMark(input, ...at) : {})}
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
