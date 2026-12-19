import { Fragment, type ReactNode } from 'react';
import { derivedMark, fieldMark, itemMark, Mark, type MarkInput } from '@portfolio/kit';
import { DateText, hrefFor, PeriodText, renderContext, RichText } from '@portfolio/kit/sections';
import type { Link, Period } from '@portfolio/schema';
import { routeHref, type VariantRenderInput } from '@portfolio/variant-contract';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import { listAnd, outbound, present, squash, type Target } from './model';

/** Marks for Studio's click to edit, as fieldMark() and itemMark() give them: attributes in a preview render. */
export type Marks = Readonly<Record<string, string>>;

/** A field's marker, fieldMark()'s or derivedMark()'s, for an element that shows one field. */
export type FieldMarks = ReturnType<typeof derivedMark>;

/** The field mark for text made from `value`: plain where it shows the value squashed, else derived. */
export function textMarks(
  input: MarkInput,
  shown: string,
  value: string | undefined,
  ...at: AddressSegment[]
): FieldMarks {
  if (value === undefined) return {};
  return shown === squash(value) ? fieldMark(input, ...at) : derivedMark(input, ...at);
}

/** The first of `keys` a record holds a present value for, as `[a, b].find(present)` picks it. */
export function presentKey<K extends string>(
  record: Partial<Record<K, unknown>>,
  ...keys: readonly K[]
): K | undefined {
  return keys.find((key) => present(record[key] as string | undefined));
}

/** A field's text in its Mark in a preview render, as text made from it is: derived where it isn't the value squashed. */
export function MarkedText({
  input,
  text,
  value,
  at,
  item,
}: {
  input: MarkInput;
  text: string;
  value?: string;
  at: readonly AddressSegment[];
  item?: readonly AddressSegment[];
}): ReactNode {
  return (
    <Mark input={input} at={at} item={item} derived={value !== undefined && text !== squash(value)}>
      {text}
    </Mark>
  );
}

/** One part of a joined line: its text, its field, and the item it stands for. */
export type Part = readonly [
  text: string | undefined,
  at: readonly AddressSegment[] | undefined,
  item?: readonly AddressSegment[],
];

/** A part with something to show. */
type Shown = readonly [
  text: string,
  at: readonly AddressSegment[] | undefined,
  item?: readonly AddressSegment[],
];

/** The parts a line shows: those with text, or with `blanks` every one, as a plain join keeps them. */
const shownParts = (parts: readonly Part[], blanks = false): readonly Shown[] =>
  parts.filter(
    (part): part is Shown => typeof part[0] === 'string' && (blanks || part[0].trim() !== ''),
  );

/** One part in its Mark, in a preview render. */
function PartMark({ input, part }: { input: MarkInput; part: Part }) {
  const [text, at, item] = part;
  return at || item ? (
    <Mark input={input} at={at} item={item}>
      {text}
    </Mark>
  ) : (
    <>{text}</>
  );
}

/**
 * Fields joined by a separator: one string in a public render, each field in its Mark in a preview
 * one. Blank parts are left out, as `filter(present)` does.
 */
export function Fields({
  input,
  parts,
  separator = ', ',
}: {
  input: MarkInput;
  parts: readonly Part[];
  separator?: string;
}): ReactNode {
  const shown = shownParts(parts);
  if (!input.marks) return shown.map(([text]) => text).join(separator);
  return shown.map((part, index) => (
    <Fragment key={index}>
      {index > 0 ? separator : null}
      <PartMark input={input} part={part} />
    </Fragment>
  ));
}

/**
 * Names joined as listAnd() joins them, "a, b and c": its very string in a public render, each in
 * its Mark in a preview one. `blanks` keeps blank names, as listAnd() over an unfiltered list does.
 */
export function AndList({
  input,
  parts,
  blanks = false,
}: {
  input: MarkInput;
  parts: readonly Part[];
  blanks?: boolean;
}): ReactNode {
  const shown = shownParts(parts, blanks);
  if (!input.marks) return listAnd(shown.map(([text]) => text));
  return shown.map((part, index) => (
    <Fragment key={index}>
      {index === 0 ? null : index === shown.length - 1 ? ' and ' : ', '}
      <PartMark input={input} part={part} />
    </Fragment>
  ));
}

/** A list field's items as AndList parts, squashed, each at its own index. */
export const listParts = (
  items: readonly (string | undefined)[] | undefined,
  at: readonly AddressSegment[],
): readonly Part[] =>
  (items ?? []).map((item, index) => [present(item) ? squash(item) : undefined, [...at, index]]);

/** A link's marks: its label's field where its text is the label, and its item. */
export function linkMarks(
  input: MarkInput,
  link: Pick<Link, 'label'>,
  at: readonly AddressSegment[],
): Marks {
  return {
    ...(present(link.label) ? fieldMark(input, ...at, 'label') : {}),
    ...itemMark(input, ...at),
  };
}

// The small pieces every Singular part is built from: ids under the render's
// prefix, the composition's own words marked English inside a portfolio
// that isn't, the owner's Markdown through the kit's one renderer, dates as
// <time>, and the drawn arrows (never a typed "→", C3).

/** An id of Singular's own, under the render's prefix. */
export const ownId = (prefix: string, name: string) => `${prefix}${name}`;

/** `en` when the portfolio isn't English, for the words the composition adds. */
export function uiLang(locale: string): 'en' | undefined {
  return /^en(?:-|$)/i.test(locale) ? undefined : 'en';
}

/** The composition's own words, marked English when the portfolio isn't. */
export function Words({ lang, children }: { lang?: string; children: ReactNode }) {
  return lang ? <span lang={lang}>{children}</span> : <>{children}</>;
}

/** The owner's inline Markdown. */
export function Phrase({
  source,
  input,
  field,
}: {
  source: string;
  input: VariantRenderInput;
  /** Its field's marker, in a preview render. */
  field?: FieldMarks;
}) {
  return <RichText source={source} inline input={input} field={field} />;
}

/** The owner's Markdown, in paragraphs, in the body role. */
export function Prose({
  source,
  input,
  className,
  field,
}: {
  source: string;
  input: VariantRenderInput;
  className?: string;
  /** Its field's marker, in a preview render. */
  field?: FieldMarks;
}) {
  return (
    <RichText source={source} input={input} className={className} typeRole="body" field={field} />
  );
}

/** A loose date as <time>. */
export function When({ raw, input }: { raw: string | undefined; input: VariantRenderInput }) {
  if (!raw) return null;
  return <DateText raw={raw} ctx={renderContext(input, { id: 'sg', title: undefined }, 3)} />;
}

/** A period as two <time>s, an en dash between. */
export function Span({ period, input }: { period: Period | undefined; input: VariantRenderInput }) {
  if (!period) return null;
  return (
    <PeriodText period={period} ctx={renderContext(input, { id: 'sg', title: undefined }, 3)} />
  );
}

/** An owner's URL as an href: a `#id` or `/#id` keeps this render's id prefix and query (hrefFor). */
export const urlHref = (url: string, input: VariantRenderInput) => hrefFor(url.trim(), input);

/** Where a panel action goes, as an href for this render. */
export function hrefOf(target: Target, input: VariantRenderInput): string {
  switch (target.kind) {
    case 'anchor':
      return `#${input.ids.prefix}${target.anchor}`;
    case 'case':
      return routeHref(input, { route: 'work', slug: target.slug });
    case 'url':
      return urlHref(target.url, input);
  }
}

/** The arrow an action ends on: down the page, or out of it. Drawn, so no text reads it. */
export function Arrow({ dir }: { dir: 'down' | 'out' }) {
  return (
    <svg
      className="sg-arrow"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      data-dir={dir}
    >
      {dir === 'down' ? (
        <path d="M12 4v15M5.5 12.5 12 19l6.5-6.5" />
      ) : (
        <path d="M4 12h15M12.5 5.5 19 12l-6.5 6.5" />
      )}
    </svg>
  );
}

/** A link that marks itself as leaving the site with a small drawn arrow. */
export function Out({
  href,
  children,
  className,
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <a href={href} className={className} data-out={outbound(href) ? '' : undefined}>
      {children}
    </a>
  );
}

/** Visually hidden text, read by assistive technology. */
export function Hidden({ children, lang }: { children: ReactNode; lang?: string }) {
  return (
    <span className="sg-hidden" lang={lang}>
      {children}
    </span>
  );
}
