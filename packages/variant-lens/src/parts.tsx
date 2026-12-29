import { Fragment, type ReactNode } from 'react';
import { fieldMark, itemMark, Mark } from '@portfolio/kit';
import { languageDirection, type Link, type Placement, type Section } from '@portfolio/schema';
import {
  distinctHostLabels,
  Heading,
  hostLabelled,
  hrefFor,
  MaybeLink,
  MediaFigure,
  placedMedia,
  present,
  renderContext,
  type HeadingLevel,
  type RenderContext,
} from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';

// The pieces every part of the page shares: its own English and the
// direction it's set in, a section's head, a record's title, its facts, its
// lists and its links. The kit's layout classes (pf-) set them; styles.css
// designs them.

/** A field's place in the owner's documents, step by step. */
export type Address = readonly (string | number)[];

/** Marks for Studio's click to edit: attributes in a preview render, nothing in a public one. */
export type Marks = Readonly<Record<string, string>>;

/**
 * `en` when the portfolio isn't in English, for the words the page's own
 * chrome adds. Inside a section or a record its context's `uiLang` says it.
 */
export const uiLangOf = (input: Pick<VariantRenderInput, 'portfolio'>): 'en' | undefined =>
  /^en(?:-|$)/i.test(input.portfolio.locale) ? undefined : 'en';

/**
 * The direction the composition's English is set in where it's marked so:
 * left to right, so a right-to-left page keeps an English line's words and
 * numbers in order and its full stop at the end. Nothing in an English page.
 */
export const uiDirOf = (uiLang: 'en' | undefined): 'ltr' | undefined =>
  uiLang ? 'ltr' : undefined;

/** The direction of words marked in a language, or none. */
export const dirOf = (lang: string | undefined) =>
  lang !== undefined ? languageDirection(lang) : undefined;

/**
 * A line's words as one inline run in a direction, inside an element that
 * keeps the page's alignment. The words alone with no direction.
 */
export function Directed({
  dir,
  children,
}: {
  readonly dir: 'ltr' | 'rtl' | undefined;
  readonly children: ReactNode;
}) {
  return dir ? <span dir={dir}>{children}</span> : <>{children}</>;
}

/** Why a card is lit whatever was chosen, on the head of its rim, as a record of the grid says it. */
export function Why({
  uiLang,
  children,
}: {
  readonly uiLang: 'en' | undefined;
  readonly children: ReactNode;
}) {
  return (
    <p className="lens-rec__why" data-type-role="label" lang={uiLang} dir={uiDirOf(uiLang)}>
      {children}
    </p>
  );
}

/** The language to write on a record shown in a section that isn't its own: its own, else the portfolio's where the section's is another. */
export const guestLang = (
  { input, locale }: RenderContext,
  { lang }: { readonly lang?: string | undefined },
): string | undefined =>
  lang ?? (locale === input.portfolio.locale ? undefined : input.portfolio.locale);

/** What a record's parts read, in its own language where it has one: the section's otherwise. */
export function recordContext(
  ctx: RenderContext,
  { id, lang }: { readonly id: string; readonly lang?: string | undefined },
): RenderContext {
  if (lang === undefined) return ctx;
  const own = renderContext(ctx.input, { id, lang, title: undefined }, ctx.level);
  return { ...own, itemLevel: ctx.itemLevel };
}

/** How short words are set: as they're written, or as a record's title is, each short hyphenated one whole. */
export type SetText = (text: string) => ReactNode;
export const asWritten: SetText = (text) => text;

/** The owner's words, and the field they're written in. */
export interface Words {
  readonly text: string | undefined;
  readonly at: Address;
}

/** A heading and the line under it, each only where the owner wrote one. */
export function Head({
  input,
  level,
  title,
  subtitle,
}: {
  readonly input: VariantRenderInput;
  readonly level: HeadingLevel;
  readonly title: Words;
  readonly subtitle: Words;
}) {
  if (!present(title.text) && !present(subtitle.text)) return null;
  return (
    <header className="pf-section__header">
      {present(title.text) ? (
        <Heading level={level} className="pf-section__title" field={fieldMark(input, ...title.at)}>
          {title.text}
        </Heading>
      ) : null}
      {present(subtitle.text) ? (
        <p className="pf-section__subtitle" {...fieldMark(input, ...subtitle.at)}>
          {subtitle.text}
        </p>
      ) : null}
    </header>
  );
}

/** A section's title and subtitle. */
export function SectionHead({
  section,
  ctx,
}: {
  readonly section: Pick<Section, 'id' | 'title' | 'subtitle'>;
  readonly ctx: RenderContext;
}) {
  const at = ['sections', section.id] as const;
  return (
    <Head
      input={ctx.input}
      level={ctx.level}
      title={{ text: section.title, at: [...at, 'title'] }}
      subtitle={{ text: section.subtitle, at: [...at, 'subtitle'] }}
    />
  );
}

/** An item's heading, a link where it has an address. */
export function ItemTitle({
  text,
  at,
  url,
  ctx,
  className = 'pf-item__title',
  set = asWritten,
}: Words & {
  readonly url?: string | undefined;
  readonly ctx: RenderContext;
  readonly className?: string;
  readonly set?: SetText;
}) {
  if (!present(text)) return null;
  return (
    <Heading level={ctx.itemLevel} className={className} field={fieldMark(ctx.input, ...at)}>
      <MaybeLink url={url} ctx={ctx}>
        {set(text)}
      </MaybeLink>
    </Heading>
  );
}

/** One fact of a line, and its field's marks. */
export interface Fact {
  readonly node: ReactNode;
  readonly marks?: Marks;
}

/** The owner's words as a fact, or none where there are none. */
export const said = (
  input: VariantRenderInput,
  text: string | undefined,
  ...at: Address
): Fact | null => (present(text) ? { node: text, marks: fieldMark(input, ...at) } : null);

/** What the page writes as a fact, such as a date. */
export const shown = (node: ReactNode): Fact => ({ node });

/** Short facts on one line, each its own box: the layout sets them apart, and a space does in plain text. */
export function Facts({ facts }: { readonly facts: readonly (Fact | null | false | undefined)[] }) {
  const held = facts.filter((fact) => fact !== null && fact !== false && fact !== undefined);
  if (held.length === 0) return null;
  return (
    <p className="pf-meta">
      {held.map(({ node, marks }, index) => (
        <Fragment key={index}>
          {index > 0 ? ' ' : null}
          <span className="pf-meta__part" {...marks}>
            {node}
          </span>
        </Fragment>
      ))}
    </p>
  );
}

const formats = new Map<string, Intl.ListFormat>();

/**
 * Names or labels as the content's language lists them: "A, B, and C" in
 * English, and at its narrowest "A, B, C". A preview render marks each.
 */
export function Listed({
  ctx,
  items,
  at,
  style = 'long',
  set = asWritten,
}: {
  readonly ctx: RenderContext;
  readonly items: readonly string[];
  readonly at: Address;
  readonly style?: 'long' | 'narrow';
  readonly set?: SetText;
}): ReactNode {
  const key = `${style} ${ctx.formatLocale}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.ListFormat(ctx.formatLocale, { style, type: 'conjunction' });
    formats.set(key, format);
  }
  const held = items.flatMap((text, index) => (present(text) ? [{ text, index }] : []));
  const texts = held.map(({ text }) => text);
  if (!ctx.input.marks) return set(format.format(texts));
  const parts = format.formatToParts(texts);
  // The comma after a name with a word kept whole is in that word's box, so it's in the name's mark.
  const comma = (index: number): string =>
    typeof set(parts[index]?.value ?? '') === 'string'
      ? ''
      : /^\S*/.exec(parts[index + 1]?.value ?? '')![0];
  let next = 0;
  return parts.map((part, index) =>
    part.type === 'element' ? (
      <Mark
        key={index}
        input={ctx.input}
        at={[...at, held[next++]!.index]}
        derived={comma(index) !== ''}
      >
        {set(part.value + comma(index))}
      </Mark>
    ) : (
      part.value.slice(comma(index - 1).length)
    ),
  );
}

/** Short labels, such as a work's tags, as one fact of its line. */
export const labelled = (
  ctx: RenderContext,
  items: readonly string[] | undefined,
  field: string,
  ...at: Address
): Fact | null =>
  items?.some(present)
    ? {
        node: (
          <span data-field={field}>
            <Listed ctx={ctx} items={items} at={[...at, field]} style="narrow" />
          </span>
        ),
      }
    : null;

/** The owner's points as a bulleted list. */
export function Points({
  input,
  items,
  at,
  className = 'pf-highlights',
}: {
  readonly input: VariantRenderInput;
  readonly items: readonly string[] | undefined;
  readonly at: Address;
  readonly className?: string;
}) {
  if (!items?.some(present)) return null;
  return (
    <ul className={className}>
      {items.map((item, index) =>
        present(item) ? (
          <li key={index} {...fieldMark(input, ...at, index)}>
            {item}
          </li>
        ) : null,
      )}
    </ul>
  );
}

/** Placed pictures, each with its caption. */
export function Gallery({
  placements,
  ctx,
}: {
  readonly placements: readonly Placement[] | undefined;
  readonly ctx: RenderContext;
}) {
  const placed = (placements ?? []).flatMap((placement) => placedMedia(placement, ctx) ?? []);
  if (placed.length === 0) return null;
  return (
    <ul className="pf-gallery" role="list">
      {placed.map((image, index) => (
        <li key={`${image.asset}-${index}`}>
          <MediaFigure placed={image} ctx={ctx} />
        </li>
      ))}
    </ul>
  );
}

/** A link of the owner's in a row, with its own marks and its words'. */
export interface RowLink {
  readonly link: Link;
  readonly item?: Marks;
  readonly marks?: Marks;
}

/** A list of the owner's links, each marked where it's written. */
export const linksAt = (
  input: VariantRenderInput,
  links: readonly Link[] | undefined,
  ...at: Address
): readonly RowLink[] =>
  (links ?? []).map((link, index) => ({
    link,
    item: itemMark(input, ...at, index),
    marks: labelMark(input, link, ...at, index),
  }));

/** The marks of a link's words, where they're its label: its platform or its address is no field of words. */
export const labelMark = (input: VariantRenderInput, link: Link, ...at: Address): Marks =>
  present(link.label) ? fieldMark(input, ...at, 'label') : {};

/**
 * Links as one row: the addresses a record's own fields hold, such as a
 * talk's slides, then the owner's links. One with no label or platform shows
 * its host, with the part of its address that tells it from another there.
 */
export function LinkRow({
  fields = [],
  links,
  ctx,
}: {
  readonly fields?: ReadonlyArray<readonly [field: string, url: string | undefined]>;
  readonly links: readonly RowLink[];
  readonly ctx: RenderContext;
}) {
  const { input } = ctx;
  const held = fields.filter((entry): entry is readonly [string, string] => present(entry[1]));
  if (held.length === 0 && links.length === 0) return null;
  const hosts = distinctHostLabels(
    hostLabelled(
      held.map(([, url]) => url),
      links.map(({ link }) => link),
    ),
  );
  return (
    <ul className="pf-links" role="list">
      {held.map(([field, url]) => (
        <li key={field}>
          <a href={hrefFor(url, input)} data-field={field}>
            {hosts.get(url)}
          </a>
        </li>
      ))}
      {links.map(({ link, item, marks }, index) => (
        <li key={index} {...item}>
          <a href={hrefFor(link.url, input)} data-platform={link.platform} {...marks}>
            {[link.label, link.platform].find(present) ?? hosts.get(link.url)}
          </a>
        </li>
      ))}
    </ul>
  );
}
