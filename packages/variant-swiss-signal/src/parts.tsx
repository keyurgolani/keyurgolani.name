import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { derivedMark, fieldMark, itemMark, Mark, MarkedList, type MarkInput } from '@portfolio/kit';
import { RichText } from '@portfolio/kit/sections';
import type { Section } from '@portfolio/schema';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import { shortDate, splitAside } from './model';

// The small pieces every Swiss Signal component shares: its own ids, the
// language of the words it adds, the parenthetical, and Markdown in one
// role. Server-safe, so the enhancement reads the same ids the page writes.

/**
 * The id of one of the composition's own elements. Two hyphens: no content
 * id has them, so no section or record can take one.
 */
export const ownId = (prefix: string, name: string) => `${prefix}ss--${name}`;

/** `en` when the portfolio isn't in English, for the words the composition adds. */
export function uiLang(locale: string): 'en' | undefined {
  return /^en(?:-|$)/i.test(locale) ? undefined : 'en';
}

/** A word or phrase the composition adds, marked English in a portfolio in another language. */
export function Words({ lang, children }: { lang: 'en' | undefined; children: ReactNode }) {
  return lang ? <span lang={lang}>{children}</span> : <>{children}</>;
}

/**
 * The parenthetical, the composition's one voice device: the aside in the
 * quote role, set italic by the composition so it stays italic under every
 * typography pack (SS-M1, N9). `signal` marks the signal, for sizes of
 * 24 px and up (S5). Both take the accent's text role, which every scheme
 * solves to the text target: the bare accent reads under 3:1 on a pale one.
 */
export function Paren({
  children,
  signal = false,
  className,
  style,
}: {
  children: ReactNode;
  signal?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      style={style}
      className={['ss-paren', signal ? 'ss-paren--signal' : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
      data-type-role="quote"
    >
      ({children})
    </span>
  );
}

/** Text for assistive technology alone. */
export function Hidden({
  children,
  id,
  marks,
}: {
  children: ReactNode;
  id?: string;
  /** Its field's marks, in a preview render. */
  marks?: Readonly<Record<string, string>>;
}) {
  return (
    <span className="ss-hidden" id={id} {...marks}>
      {children}
    </span>
  );
}

/** Owner Markdown as a block in one role. */
export function Prose({
  source,
  input,
  role = 'body',
  className,
  at,
}: {
  source: string;
  input: VariantRenderInput;
  role?: string;
  className?: string;
  /** The field it is, for its mark in a preview render (Studio's click to edit). */
  at?: readonly AddressSegment[];
}) {
  return (
    <RichText
      source={source}
      input={input}
      typeRole={role}
      className={className}
      field={at ? fieldMark(input, ...at) : undefined}
    />
  );
}

/** Owner Markdown as a phrase, inside a heading or a sentence. */
export function Phrase({
  source,
  input,
  at,
  derived = false,
}: {
  source: string;
  input: VariantRenderInput;
  /** The field it is, for its mark in a preview render. */
  at?: readonly AddressSegment[];
  /** Its words are made from the field's, not the field word for word. */
  derived?: boolean;
}) {
  return (
    <RichText
      source={source}
      input={input}
      inline
      field={at ? (derived ? derivedMark(input, ...at) : fieldMark(input, ...at)) : undefined}
    />
  );
}

/** Fields joined by a separator: one string in a public render, each field in its Mark in a preview one. */
export function Joined({
  input,
  parts,
  separator = ', ',
  blanks = false,
}: {
  input: MarkInput;
  parts: ReadonlyArray<
    readonly [text: string | undefined, at: readonly AddressSegment[] | undefined]
  >;
  separator?: string;
  /** Keep blank parts, as a plain `join()` does; else they're left out, as `filter(present)` does. */
  blanks?: boolean;
}): ReactNode {
  const shown = parts.filter(
    (part): part is readonly [string, readonly AddressSegment[] | undefined] =>
      typeof part[0] === 'string' && (blanks || part[0].trim() !== ''),
  );
  if (!input.marks) return shown.map(([text]) => text).join(separator);
  return shown.map(([text, at], index) => (
    <Fragment key={index}>
      {index > 0 ? separator : null}
      {at ? (
        <Mark input={input} at={at}>
          {text}
        </Mark>
      ) : (
        text
      )}
    </Fragment>
  ));
}

/** Names as `listed()` joins them, each its own field's in a preview render. */
export function Listed({
  input,
  names,
}: {
  input: VariantRenderInput;
  names: ReadonlyArray<readonly [text: string, at: readonly AddressSegment[]]>;
}): ReactNode {
  return (
    <MarkedList
      input={input}
      ctx={{ formatLocale: input.portfolio.locale }}
      names={names.map(([text, at]) => ({ text, at }))}
    />
  );
}

/**
 * A section title's marks, by how the composition sets it: the title word for word (its field, on
 * `text`), its text before an aside the head sets as the parenthetical (the field derived, on the
 * element that holds both, `whole`), or none for an untitled section's kind word. `item` is the
 * section's, where the title shows outside its frame.
 */
export function titleMarks(
  input: MarkInput,
  section: Pick<Section, 'id' | 'title'>,
  { item = false }: { readonly item?: boolean } = {},
): {
  readonly text: Readonly<Record<string, string>>;
  readonly whole: Readonly<Record<string, string>>;
} {
  const title = section.title;
  const items = item ? itemMark(input, 'sections', section.id) : {};
  if (typeof title !== 'string' || title.trim() === '') return { text: items, whole: {} };
  const split = splitAside(title);
  if (split.aside) {
    return {
      text: {},
      whole: { ...derivedMark(input, 'sections', section.id, 'title'), ...items },
    };
  }
  return { text: { ...fieldMark(input, 'sections', section.id, 'title'), ...items }, whole: {} };
}

/** Whether a link leaves the site, for the outbound mark. */
export const outbound = (href: string) => /^https?:\/\//i.test(href);

/**
 * An address as paper sets it: a break opportunity after each separator
 * (/ . - ? & = # _ ~), so a long one wraps at its joints and never inside a
 * word, and a table's column never has to grow past the page to hold it.
 */
export function breakable(address: string): ReactNode[] {
  return address
    .split(/(?<=[/.\-?&=#_~])/)
    .flatMap((piece, index) => (index === 0 ? [piece] : [<wbr key={index} />, piece]));
}

/**
 * An outbound link's mark: the arrow is for outbound links alone (C3). On
 * paper the link prints its address after it (styles.css shows .ss-addr in
 * print alone), breakable at its separators.
 */
export function Out({ href }: { href: string }) {
  return outbound(href) ? (
    <>
      <span className="ss-out" aria-hidden="true">
        {' ↗'}
      </span>
      <span className="ss-addr" aria-hidden="true">
        {' ('}
        {breakable(href)}
        {')'}
      </span>
    </>
  ) : null;
}

/** A loose date as a table sets it, `8 Feb 2026`, in a `<time>`; its month names are English. */
export function When({ raw, lang }: { raw: string | undefined; lang: 'en' | undefined }) {
  const date = shortDate(raw);
  return date ? (
    <time
      className="ss-num"
      dateTime={date.iso}
      lang={/[A-Za-z]/.test(date.text) ? lang : undefined}
    >
      {date.text}
    </time>
  ) : null;
}
