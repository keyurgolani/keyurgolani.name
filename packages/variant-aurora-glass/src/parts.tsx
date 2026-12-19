import { Fragment, type ReactNode } from 'react';
import type { Placement, Work } from '@portfolio/schema';
import { derivedMark, fieldMark, itemMark, Mark, type MarkInput } from '@portfolio/kit';
import {
  hrefFor,
  MediaFigure,
  placedImage,
  renderContext,
  RichText,
  type PlacedImage,
} from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import { longDate, readyMedia } from './model';

/** Marks for Studio's click to edit, as fieldMark() and itemMark() give them: attributes in a preview render. */
export type Marks = Readonly<Record<string, string>>;

/** A field's marker, fieldMark()'s or derivedMark()'s, for an element that shows one field. */
export type FieldMarks = ReturnType<typeof derivedMark>;

/** The first of `keys` a record holds, as `a ?? b ?? c` picks it: the field its text comes from. */
export function firstKey<K extends string>(
  record: Partial<Record<K, unknown>>,
  ...keys: readonly K[]
): K | undefined {
  return keys.find((key) => record[key] !== undefined && record[key] !== null);
}

// The small pieces every Aurora Glass component shares: its own ids, the
// language of the words it adds, Markdown in one role, dates, outbound
// marks and the kit's picture inside the composition's own frames.

/**
 * The id of one of the composition's own elements. Two hyphens: no content
 * id has them, so no section or record can take one.
 */
export const ownId = (prefix: string, name: string) => `${prefix}ag--${name}`;

/** `en` when the portfolio isn't in English, for the words the composition adds. */
export function uiLang(locale: string): 'en' | undefined {
  return /^en(?:-|$)/i.test(locale) ? undefined : 'en';
}

/** A word or phrase the composition adds, marked English in a portfolio in another language. */
export function Words({ lang, children }: { lang: 'en' | undefined; children: ReactNode }) {
  return lang ? <span lang={lang}>{children}</span> : <>{children}</>;
}

/**
 * The sky's last child: an empty mark inside <noscript>. The parser makes it an element only when
 * it reads the page with scripting off; with scripting on it's the noscript's text. Rules for a page
 * with no script key on it, never on a scripting query: the quality runner's no-JavaScript rows
 * audit with script on for axe, which such a query would flip (Kinetic Cosmos's NoScriptMark).
 * In the sky, .ag's first child, the parser reaches it before the chrome, so a rule keyed on its
 * absence never holds for a first paint and then lets go (Pause's kept place). .ag's own parts keep
 * their places, the sky, the page box and the Index, as the quality records' paths name them. The
 * sky is a fixed block, so the empty inline is never a box: its line has no height.
 */
export function NoScriptMark() {
  return (
    <noscript>
      <i data-ag-nojs="" />
    </noscript>
  );
}

/** Text for assistive technology alone. */
export function Hidden({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <span className="ag-hidden" id={id}>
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
  field,
}: {
  source: string;
  input: VariantRenderInput;
  role?: string;
  className?: string;
  /** Its field's marker, in a preview render. */
  field?: FieldMarks;
}) {
  return (
    <RichText source={source} input={input} typeRole={role} className={className} field={field} />
  );
}

/**
 * A row's longer text, closed under a label: a description or an episode's
 * show notes, which have no page of their own, so home holds them without
 * their length (the code review's blocker 2). Print opens it (enhancements/sky.ts).
 */
export function More({
  label,
  of,
  source,
  input,
  field,
  ofField,
}: {
  label: string;
  /** What it's about, the work's or episode's title: it names the summary apart from its neighbours (delta check 2). */
  of: { title: string; lang?: string };
  source: string;
  input: VariantRenderInput;
  /** The text's field's marker, in a preview render. */
  field?: FieldMarks;
  /** The title's, in a preview render. */
  ofField?: FieldMarks;
}) {
  const lang = uiLang(input.portfolio.locale);
  return (
    <details className="ag-more" data-ag-more="">
      <summary className="ag-more__summary" data-type-role="label">
        <Words lang={lang}>{label}</Words>
        <Hidden>
          <Words lang={lang}>: </Words>
          <span lang={of.lang} {...ofField}>
            {of.title}
          </span>
        </Hidden>
      </summary>
      <Prose
        source={source}
        input={input}
        role="body-compact"
        className="ag-more__body"
        field={field}
      />
    </details>
  );
}

/** Owner Markdown as a phrase, inside a heading or a sentence. */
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
  return <RichText source={source} input={input} inline field={field} />;
}

/** Whether a link leaves the site, for the outbound mark. */
export const outbound = (href: string) => /^https?:\/\//i.test(href);

/** An outbound link's mark: the arrow is for outbound links alone (C3). */
export function Out({ href }: { href: string }) {
  return outbound(href) ? (
    <span className="ag-out" aria-hidden="true">
      {/* A no-break space: the arrow stays with the last word. */}
      {'\u00a0↗'}
    </span>
  ) : null;
}

/** A loose date in a `<time>`, `8 February 2026`; its month names are English. */
export function When({ raw, lang }: { raw: string | undefined; lang: 'en' | undefined }) {
  const date = longDate(raw);
  return date ? (
    <time
      className="ag-num"
      dateTime={date.iso}
      lang={/[A-Za-z]/.test(date.text) ? lang : undefined}
    >
      {date.text}
    </time>
  ) : null;
}

/** Where a work's placement is: its cover, or one of its media. */
export function placementAt(work: Work, placement: Placement): readonly AddressSegment[] {
  return placement === work.cover
    ? ['works', work.id, 'cover']
    : ['works', work.id, 'media', (work.media ?? []).indexOf(placement)];
}

/** A placement's image when it's ready to show. */
export function readyImage(
  placement: Placement | undefined,
  input: VariantRenderInput,
): PlacedImage | undefined {
  if (!readyMedia(placement, input)) return undefined;
  return placedImage(placement, input);
}

/** The kit's picture (renditions, srcset) inside the composition's frame. */
export function Img({
  placed,
  input,
  className,
  sizes,
  eager = false,
  decorative = false,
  inline = true,
}: {
  placed: PlacedImage;
  input: VariantRenderInput;
  className?: string;
  sizes: string;
  eager?: boolean;
  decorative?: boolean;
  /** No figure: a picture beside a title that names it. A stage keeps its caption: false. */
  inline?: boolean;
}) {
  const ctx = renderContext(input, { id: placed.asset, title: undefined }, 3);
  const shown: PlacedImage = decorative
    ? {
        ...placed,
        decorative: true,
        alt: undefined,
        caption: undefined,
        credit: undefined,
        rights: undefined,
      }
    : placed;
  return (
    <MediaFigure
      placed={shown}
      ctx={ctx}
      className={className}
      sizes={sizes}
      eager={eager}
      inline={inline}
    />
  );
}

/** A link's words: the owner's label, else its platform, else its address. */
export const linkWords = (link: { url: string; label?: string; platform?: string }) =>
  link.label ?? link.platform ?? link.url.replace(/^https?:\/\//i, '').replace(/\/$/, '');

/**
 * A record's or a work's own links, each by the owner's label, on one quiet
 * line (the content sweep: a label the owner wrote is shown, never dropped
 * for the title's link alone).
 */
export function LinkLine({
  links,
  input,
  className = 'ag-row__links',
  at,
}: {
  links: readonly { url: string; label?: string; platform?: string }[] | undefined;
  input: VariantRenderInput;
  className?: string;
  /** Where the links are, `works[x].links`: each link's marks, in a preview render. */
  at?: readonly AddressSegment[];
}) {
  const shown = (links ?? [])
    .map((link, index) => ({ link, index }))
    .filter(({ link }) => link.url?.trim());
  if (shown.length === 0) return null;
  return (
    <p className={className} data-type-role="label">
      {shown.map(({ link, index }) => (
        <a
          key={link.url}
          href={hrefFor(link.url, input)}
          {...(at ? linkMarks(input, link, [...at, index]) : {})}
        >
          {linkWords(link)}
          <Out href={link.url} />
        </a>
      ))}
    </p>
  );
}

/** A link's marks as linkWords() words it: its label's field where it has one, and its item. */
export function linkMarks(
  input: MarkInput,
  link: { label?: string },
  at: readonly AddressSegment[],
): Marks {
  return {
    ...(link.label !== undefined ? fieldMark(input, ...at, 'label') : {}),
    ...itemMark(input, ...at),
  };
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
  parts: ReadonlyArray<
    readonly [text: string | undefined, at: readonly AddressSegment[] | undefined]
  >;
  separator?: string;
}): ReactNode {
  const shown = parts.filter(
    (part): part is readonly [string, readonly AddressSegment[] | undefined] =>
      typeof part[0] === 'string' && part[0].trim() !== '',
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

/** A list field's items joined by commas, each in its Mark in a preview render: `tools.filter(present).join(', ')`. */
export function Listed({
  input,
  items,
  at,
}: {
  input: MarkInput;
  items: readonly (string | undefined)[] | undefined;
  at: readonly AddressSegment[];
}): ReactNode {
  return (
    <Fields input={input} parts={(items ?? []).map((item, index) => [item, [...at, index]])} />
  );
}

/**
 * A band's word's marks: the contact section's item and its title's field where the word is that
 * title; none for the composition's own word.
 */
export function bandMarks(
  input: VariantRenderInput,
  band: { own: boolean; sections: readonly { id: string; kind: string; title?: string }[] },
): { readonly item: Marks; readonly text: Marks } {
  const contact = band.own ? undefined : band.sections.find((one) => one.kind === 'contact');
  return contact ? entryMarks(input, contact, false) : { item: {}, text: {} };
}

/**
 * An index entry's marks, outside its section's frame: the section's item on the entry, and its
 * title's field on the link where the entry shows the title as written.
 */
export function entryMarks(
  input: VariantRenderInput,
  section: { id: string; title?: string },
  own: boolean,
): { readonly item: Marks; readonly text: Marks } {
  return {
    item: itemMark(input, 'sections', section.id),
    text: own ? {} : fieldMark(input, 'sections', section.id, 'title'),
  };
}

const minutesSeconds = (seconds: number) => {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/** A release's tracks, in order, each linked where it has its own URL, with its length. */
export function Tracks({
  tracks,
  input,
  className = 'ag-tracks',
  at,
}: {
  tracks: NonNullable<Work['tracks']>;
  input: VariantRenderInput;
  className?: string;
  /** Where the tracks are, `works[x].tracks`: each track's marks, in a preview render. */
  at?: readonly AddressSegment[];
}) {
  if (tracks.length === 0) return null;
  return (
    <ol className={className} data-type-role="body-compact" aria-label="Tracks">
      {tracks.map((track, index) => (
        <li
          key={`${track.title}-${index}`}
          className="ag-tracks__row"
          {...(at ? itemMark(input, ...at, index) : {})}
        >
          {track.url ? (
            <a
              href={hrefFor(track.url, input)}
              {...(at ? fieldMark(input, ...at, index, 'title') : {})}
            >
              {track.title}
            </a>
          ) : (
            <span {...(at ? fieldMark(input, ...at, index, 'title') : {})}>{track.title}</span>
          )}
          {track.durationSeconds ? (
            <span className="ag-num">{minutesSeconds(track.durationSeconds)}</span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
