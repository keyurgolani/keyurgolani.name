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
 */
export function Mark({
  input,
  at,
  children,
}: {
  readonly input: MarkInput;
  readonly at: readonly AddressSegment[];
  readonly children?: ReactNode;
}): ReactNode {
  return input.marks ? <span {...fieldMark(input, ...at)}>{children}</span> : children;
}
