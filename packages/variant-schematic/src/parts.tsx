import { Fragment, type ReactNode } from 'react';
import { derivedMark, fieldMark, itemMark, Mark, type MarkInput } from '@portfolio/kit';
import {
  DateText,
  formatFigure,
  PeriodText,
  renderContext,
  RichText,
} from '@portfolio/kit/sections';
import type { Link, Period } from '@portfolio/schema';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import { outbound, present } from './model';

/** Marks for Studio's click to edit, as fieldMark() and itemMark() give them: attributes in a preview render. */
export type Marks = Readonly<Record<string, string>>;

/** A field's marker, fieldMark()'s or derivedMark()'s, for an element that shows one field. */
export type FieldMarks = ReturnType<typeof derivedMark>;

/** One part of a joined line: its text, and its field. */
export type Part = readonly [text: string | undefined, at: readonly AddressSegment[] | undefined];

/**
 * Fields joined by a separator: one string in a public render, each field in its Mark in a preview
 * one. Blank parts are left out, as `filter(present)` does; `blanks` keeps them, as `join()` does.
 */
export function Fields({
  input,
  parts,
  separator = ', ',
  blanks = false,
}: {
  input: MarkInput;
  parts: readonly Part[];
  separator?: string;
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

/** A list field's items as Fields parts, each at its own index. */
export const listParts = (
  items: readonly (string | undefined)[] | undefined,
  at: readonly AddressSegment[],
): readonly Part[] => (items ?? []).map((item, index) => [item, [...at, index]]);

/** A link's marks as linkLabel() words it: its label's field where it has one, and its item. */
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
import { stringsFor, type Strings } from './strings';

// The small pieces every Schematic part is built from: its own words marked
// English inside a portfolio that isn't, ids under the render's prefix, the
// owner's Markdown through the kit's one renderer, and dates as <time>.

/** An id of Schematic's own, under the render's prefix: `sx-` and the name. */
export const ownId = (prefix: string, name: string) => `${prefix}sx-${name}`;

/** The chrome strings and their language for this render. */
export function words(input: VariantRenderInput): { t: Strings; lang?: 'en' } {
  return stringsFor(input.portfolio.locale);
}

/** Schematic's own words, marked English when the portfolio isn't. */
export function Ui({ lang, children }: { lang?: string; children: ReactNode }) {
  return lang ? <span lang={lang}>{children}</span> : <>{children}</>;
}

/**
 * A figure caption (SC-M5): the figure's number in the numeric role, and
 * the sentence after it in body-compact, never mono.
 */
export function Caption({
  id,
  n,
  lang,
  fig,
  children,
}: {
  id?: string;
  n: number;
  lang?: string;
  fig: string;
  children?: ReactNode;
}) {
  return (
    <figcaption id={id} className="sx-caption" data-type-role="body-compact">
      <span className="sx-caption__no" data-type-role="numeric">
        <Ui lang={lang}>
          {fig}&nbsp;{n}.
        </Ui>
      </span>
      {children ? (
        <>
          {' '}
          <Ui lang={lang}>{children}</Ui>
        </>
      ) : null}
    </figcaption>
  );
}

/** The owner's inline Markdown, in the language of the record it's from when that differs. */
export function Phrase({
  source,
  input,
  lang,
  field,
}: {
  source: string;
  input: VariantRenderInput;
  lang?: string;
  /** Its field's marker, in a preview render. */
  field?: FieldMarks;
}) {
  const text = <RichText source={source} inline input={input} field={field} />;
  return lang ? <span lang={lang}>{text}</span> : text;
}

/** The owner's Markdown, in paragraphs, in the body role (SC-M5: prose is never mono). */
export function Prose({
  source,
  input,
  className,
  lang,
  field,
}: {
  source: string;
  input: VariantRenderInput;
  className?: string;
  /** The record's own language, when it differs from the page's. */
  lang?: string;
  /** Its field's marker, in a preview render. */
  field?: FieldMarks;
}) {
  const text = (
    <RichText source={source} input={input} className={className} typeRole="body" field={field} />
  );
  return lang ? <div lang={lang}>{text}</div> : text;
}

/** A link that marks itself as leaving the site with a drawn arrow, never a typed one. */
export function Port({
  href,
  children,
  className,
  marks,
}: {
  href: string;
  children: ReactNode;
  className?: string;
  /** Its text's marks, in a preview render. */
  marks?: Marks;
}) {
  return (
    <a href={href} className={className} data-out={outbound(href) ? '' : undefined} {...marks}>
      {children}
    </a>
  );
}

/** A loose date as <time>. */
export function When({ raw, input }: { raw: string | undefined; input: VariantRenderInput }) {
  if (!raw) return null;
  return <DateText raw={raw} ctx={renderContext(input, { id: 'sx', title: undefined }, 3)} />;
}

/** A period as two <time>s. */
export function Span({ period, input }: { period: Period | undefined; input: VariantRenderInput }) {
  if (!period) return null;
  return (
    <PeriodText period={period} ctx={renderContext(input, { id: 'sx', title: undefined }, 3)} />
  );
}

/** A number as the portfolio's language writes it. */
export function figure(value: number | null | undefined, input: VariantRenderInput): string {
  if (typeof value !== 'number') return '';
  return formatFigure(value, renderContext(input, { id: 'figure' }, 2));
}
