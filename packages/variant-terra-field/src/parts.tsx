import { Fragment, type ReactNode } from 'react';
import type { Link } from '@portfolio/schema';
import { fieldMark, itemMark, Mark, type MarkInput } from '@portfolio/kit';
import { hrefFor, present } from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';

/** Marks for Studio's click to edit, as fieldMark() and itemMark() give them: attributes in a preview render. */
export type Marks = Readonly<Record<string, string>>;

// The small pieces every Terra Field form is built from: the composition's
// own words (marked English in a portfolio in another language), an
// outbound link whose mark never wraps alone, an address that wraps only
// where an address does, and plain-separated lines.

/** The composition's own words, in English, marked so where the content isn't. */
export function Words({ lang, children }: { lang: 'en' | undefined; children: ReactNode }) {
  return lang ? <span lang={lang}>{children}</span> : <>{children}</>;
}

/**
 * The root's first child: an empty mark inside <noscript>. The parser makes it an element only
 * when it reads the page with scripting off; with scripting on it's the noscript's text. The
 * stylesheet plays the opening's entrances only where the mark isn't, so a page read with no
 * script shows its opening at once, and a visitor with JavaScript has them from the first paint,
 * whatever the enhancement does. Never a scripting query: the quality runner's no-JavaScript
 * rows audit with script on for axe, which such a query would flip (Shell's NoScriptMark).
 */
export function NoScriptMark() {
  return (
    <noscript>
      <i data-tf-nojs="" hidden />
    </noscript>
  );
}

/** Whether a link leaves the site: anything with a scheme but mail. */
export const outbound = (href: string) =>
  /^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith('mailto:');

/**
 * A link's text with the outbound mark joined to its last word by a word
 * joiner (U+2060), so the mark never starts a line by itself, while a long
 * last word (an address, a username) can still break where it must, which
 * a nowrap run would stop (code review low 3).
 */
function Joined({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <span className="tf-out" aria-hidden="true">
        {'⁠↗'}
      </span>
    </>
  );
}

/** A link, with the outbound mark when it leaves the site, so the mark means something. */
export function Out({
  href,
  children,
  className,
  lang,
  marks,
}: {
  href: string;
  children: ReactNode;
  className?: string;
  lang?: string;
  /** Its text's marks, in a preview render. */
  marks?: Marks;
}) {
  return (
    <a className={className} href={href} lang={lang} {...marks}>
      {outbound(href) ? <Joined>{children}</Joined> : children}
    </a>
  );
}

/**
 * An address as words that wrap where an address does: after the @ and
 * before each dot or slash, so a narrow line never splits a word of it.
 * Anything with a space is prose, and stays as it is.
 */
export function Breakable({ text }: { text: string }) {
  if (/\s/.test(text) || !/[@./]/.test(text)) return <>{text}</>;
  const parts = text.split(/(?<=@)|(?=[./])/);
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

/**
 * An index entry's marks, outside its section's frame: the section's item on the entry, and its
 * title's field on the link where the entry shows the title as written.
 */
export function entryMarks(
  input: VariantRenderInput,
  id: string,
  title: string | undefined,
): { readonly item: Marks; readonly text: Marks } {
  const section = input.portfolio.sections.find((one) => one.id === id);
  if (!section) return { item: {}, text: {} };
  return {
    item: itemMark(input, 'sections', id),
    text:
      'title' in section && section.title === title
        ? fieldMark(input, 'sections', id, 'title')
        : {},
  };
}

/**
 * Fields joined by a separator: one string in a public render, each field in its Mark in a preview
 * one. `blanks` keeps blank parts, as a plain `join()` does; else they're left out, as
 * `filter(present)` does.
 */
export function Fields({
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

/** A field's text as a Line part, in its Mark in a preview render; nothing where it's blank. */
export function marked(
  input: MarkInput,
  text: string | undefined,
  ...at: AddressSegment[]
): ReactNode {
  return text === undefined || text === '' ? (
    text
  ) : (
    <Mark input={input} at={at}>
      {text}
    </Mark>
  );
}

/** A run of links, inline. */
export function Links({
  links,
  input,
  className = 'tf-links',
}: {
  links: readonly { readonly url: string; readonly text: string; readonly marks?: Marks }[];
  input: VariantRenderInput;
  className?: string;
}) {
  if (links.length === 0) return null;
  return (
    <ul className={className} role="list">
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

/** Parts of a line, comma-separated in the source and spaced on screen: never a middle dot. */
export function Line({ parts, className }: { parts: readonly ReactNode[]; className: string }) {
  const shown = parts.filter(
    (part) => part !== null && part !== undefined && part !== false && part !== '',
  );
  if (shown.length === 0) return null;
  return (
    <p className={className}>
      {shown.map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? ', ' : null}
          <span>{part}</span>
        </Fragment>
      ))}
    </p>
  );
}

/** A visually hidden span, for words a sighted reader gets from the layout. */
export function Hidden({ children, lang }: { children: ReactNode; lang?: string }) {
  return (
    <span className="tf-sr" lang={lang}>
      {children}
    </span>
  );
}
