import { Fragment, type CSSProperties, type ReactNode } from 'react';
import type { Link } from '@portfolio/schema';
import { fieldMark, itemMark, Mark, type MarkInput } from '@portfolio/kit';
import { hrefFor, present, type RenderContext } from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';

/** Marks for Studio's click to edit, as fieldMark() and itemMark() give them: attributes in a preview render. */
export type Marks = Readonly<Record<string, string>>;
import { longestToken } from './model';

/**
 * Display, tape and title words sized by their cell (the name's fit, .rg-name, the type lint's
 * one exception): at their own size wherever their longest word fits, a step smaller only where
 * it wouldn't, as under 200% text on a phone, so no word breaks inside itself (design r5 P0-2).
 */
export function Fit({
  text,
  children,
  marks,
}: {
  text: string;
  children?: ReactNode;
  /** Its field's marks, where its text is one field's. */
  marks?: Marks;
}) {
  return (
    <span
      className="rg-name rg-fit"
      style={{ '--layout-name-chars': longestToken(text) } as CSSProperties}
      {...marks}
    >
      {children ?? text}
    </span>
  );
}

// The small pieces every Raw Grid form is built from: the composition's own
// words (marked English in a portfolio in another language), an outbound
// link with its mark, the outline chips, and the checked list.

/** The composition's own words, in English, marked so where the content isn't. */
export function Words({ lang, children }: { lang: 'en' | undefined; children: ReactNode }) {
  return lang ? <span lang={lang}>{children}</span> : <>{children}</>;
}

/** Whether a link leaves the page: anything but a fragment or a path on this site. */
const outbound = (href: string) => /^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith('mailto:');

/** A link, with the outbound mark when it leaves the site, so the mark means something (smell 18). */
export function Out({
  href,
  children,
  className,
  lang,
  sentence,
  style,
  marks,
}: {
  href: string;
  children: ReactNode;
  className?: string;
  lang?: string;
  style?: CSSProperties;
  /** Set in its own case, out of the caps voice: an address. */
  sentence?: boolean;
  /** Its text's marks, in a preview render. */
  marks?: Marks;
}) {
  return (
    <a
      className={className}
      href={href}
      lang={lang}
      style={style}
      data-case={sentence ? 'sentence' : undefined}
      {...marks}
    >
      {children}
      {outbound(href) ? (
        <span className="rg-out" aria-hidden="true">
          ↗
        </span>
      ) : null}
    </a>
  );
}

/** The board's column lines, behind the fields of main or the foot: decoration, a box of its own. */
export function Lines() {
  return <div className="rg-lines" aria-hidden="true" />;
}

/**
 * An address as words that wrap where an address does: after the @ and
 * before each dot or slash, so a narrow cell never splits a word of it
 * ("anamika.example.com", never "anamika.exampl / e.com"). Anything with a
 * space is prose, and stays as it is.
 */
export function Breakable({ text }: { text: string }) {
  if (/\s/.test(text) || !/[@./]/.test(text)) return <>{text}</>;
  const parts = text.split(/(?<=@)|(?=[./])/);
  // One span, so a flex link holds it as one item and wraps only at the <wbr>s.
  return (
    <span>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? <wbr /> : null}
          {part}
        </Fragment>
      ))}
    </span>
  );
}

/** A link record's words: its label, its platform, else its address. */
export const linkText = (link: Pick<Link, 'label' | 'platform' | 'url'>) =>
  [link.label, link.platform].find(present) ?? link.url.replace(/^[a-z]+:\/\//i, '');

/** A link's marks as linkText() words it: its label's field where it has one, and its item. */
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

/** A run of links, inline. */
export function Links({
  links,
  input,
}: {
  links: readonly { readonly url: string; readonly text: string; readonly marks?: Marks }[];
  input: VariantRenderInput;
}) {
  if (links.length === 0) return null;
  return (
    <ul className="rg-links" role="list">
      {links.map((link, index) => (
        <li key={index}>
          <Out href={hrefFor(link.url, input)} marks={link.marks}>
            {link.text}
          </Out>
        </li>
      ))}
    </ul>
  );
}

/** Outline chips: tools, tags, categories. At most one row of them, where they carry information. */
export function Chips({
  items,
  label,
  input,
  at,
}: {
  items: readonly string[] | undefined;
  label?: string;
  /** The list's address, for each item's field mark in a preview render (or each item's own). */
  input?: MarkInput;
  at?: readonly AddressSegment[] | ((index: number) => readonly AddressSegment[]);
}) {
  const shown = (items ?? []).flatMap((item, index) => (present(item) ? [{ item, index }] : []));
  if (shown.length === 0) return null;
  const address = (index: number) =>
    typeof at === 'function' ? at(index) : at ? [...at, index] : undefined;
  return (
    <ul className="rg-chips" role="list" aria-label={label}>
      {shown.map(({ item, index }, key) => (
        <li key={key} {...(input && address(index) ? fieldMark(input, ...address(index)!) : {})}>
          {item}
        </li>
      ))}
    </ul>
  );
}

/** A checked list: highlights and results, each a mark and its words. */
export function Checks({
  items,
  input,
  at,
}: {
  items: readonly string[] | undefined;
  /** The list's address, for each item's field mark in a preview render. */
  input?: MarkInput;
  at?: readonly AddressSegment[] | ((index: number) => readonly AddressSegment[]);
}) {
  const shown = (items ?? []).flatMap((item, index) => (present(item) ? [{ item, index }] : []));
  if (shown.length === 0) return null;
  const address = (index: number) =>
    typeof at === 'function' ? at(index) : at ? [...at, index] : undefined;
  return (
    <ul className="rg-checks" role="list">
      {shown.map(({ item, index }, key) => (
        <li key={key} {...(input && address(index) ? fieldMark(input, ...address(index)!) : {})}>
          {item}
        </li>
      ))}
    </ul>
  );
}

/** A part of a Line that is one field's text: its span carries the field's marks in a preview render. */
export interface Marked {
  readonly text: string;
  readonly marks: Marks;
}

/** A field's text as a part of a Line, its marks for its span; nothing where it's blank. */
export function marked(
  input: MarkInput,
  text: string | undefined,
  ...at: AddressSegment[]
): Marked | undefined {
  return typeof text === 'string' && text !== ''
    ? { text, marks: fieldMark(input, ...at) }
    : undefined;
}

const isMarked = (part: unknown): part is Marked =>
  part !== null &&
  typeof part === 'object' &&
  !('$$typeof' in part) &&
  'text' in part &&
  'marks' in part;

/** Parts of a line, plain-separated: never a middle dot. */
export function Line({
  parts,
  className,
}: {
  parts: readonly (ReactNode | Marked)[];
  className: string;
}) {
  const shown = parts.filter(
    (part) => part !== null && part !== undefined && part !== false && part !== '',
  );
  if (shown.length === 0) return null;
  return (
    <p className={className} data-parts="">
      {/* An address among them (a publication's host) wraps at its own points. */}
      {shown.map((part, index) =>
        isMarked(part) ? (
          <span key={index} {...part.marks}>
            <Breakable text={part.text} />
          </span>
        ) : (
          <span key={index}>
            {typeof part === 'string' ? <Breakable text={part} /> : (part as ReactNode)}
          </span>
        ),
      )}
    </p>
  );
}

/** Past this many characters a caps title reads as a wall: it falls back to sentence case (RG-S7). */
export const CAPS_LIMIT = 40;

/** The attribute that sets a long title in sentence case. */
export const caseOf = (title: string) =>
  [...title].length > CAPS_LIMIT ? ({ 'data-case': 'sentence' } as const) : {};

/** The heading level an item takes inside its section. */
export const itemLevel = (ctx: RenderContext) => ctx.itemLevel;
