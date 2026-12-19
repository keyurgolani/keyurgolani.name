import { Fragment, type ReactNode } from 'react';
import { derivedMark, fieldMark, itemMark, Mark, type MarkInput } from '@portfolio/kit';
import { hrefFor, present, RichText, safeHref } from '@portfolio/kit/sections';
import { routeHref, type VariantRenderInput } from '@portfolio/variant-contract';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import { dateTimeOf, longDate, moment } from './model/dates';
import {
  ANCHORS,
  listed,
  normalOrganization,
  type Book,
  type Chapter,
  type Locator,
  type Part as ChapterPart,
  type SectionPlace,
} from './model/book';
import type { ChronologyEntry } from '@portfolio/schema';

/** Marks for Studio's click to edit, as fieldMark() and itemMark() give them: attributes in a preview render. */
export type Marks = Readonly<Record<string, string>>;

/** A field's marker, fieldMark()'s or derivedMark()'s, for an element that shows one field. */
export type FieldMarks = ReturnType<typeof derivedMark>;

/** An address, as a mark takes it. */
export type At = readonly AddressSegment[];

/** One part of a joined line: its text, its field, and the item it stands for. */
export type Part = readonly [
  text: string | undefined,
  at: At | undefined,
  item?: At,
  derived?: boolean,
];

/** One part in its Mark, in a preview render. */
function PartMark({ input, part }: { input: MarkInput; part: Part }) {
  const [text, at, item, derived = false] = part;
  return at || item ? (
    <Mark input={input} at={at} item={item} derived={derived}>
      {text}
    </Mark>
  ) : (
    <>{text}</>
  );
}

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
    (part) => typeof part[0] === 'string' && (blanks || part[0].trim() !== ''),
  );
  if (!input.marks) return shown.map(([text]) => text).join(separator);
  return shown.map((part, index) => (
    <Fragment key={index}>
      {index > 0 ? separator : null}
      <PartMark input={input} part={part} />
    </Fragment>
  ));
}

/** Names as listed() lists them, "A, B and C": its very string in a public render, each in its Mark in a preview one. */
export function Listed({ input, parts }: { input: MarkInput; parts: readonly Part[] }): ReactNode {
  const shown = parts.filter((part) => typeof part[0] === 'string');
  if (!input.marks) return listed(shown.map(([text]) => text!));
  return shown.map((part, index) => (
    <Fragment key={index}>
      {index === 0 ? null : index === shown.length - 1 ? ' and ' : ', '}
      <PartMark input={input} part={part} />
    </Fragment>
  ));
}

/** A field's text in its Mark, in a preview render; the text alone in a public one. */
export function mk(
  input: MarkInput,
  text: ReactNode,
  at: At | undefined,
  { item, derived = false }: { item?: At; derived?: boolean } = {},
): ReactNode {
  if (text === undefined || text === null || text === '' || (!at && !item)) return text;
  return (
    <Mark input={input} at={at} item={item} derived={derived}>
      {text}
    </Mark>
  );
}

/** Whether a shown text is its value as written, whitespace aside. */
const same = (shown: string, value: string | undefined) =>
  value !== undefined && shown === value.replace(/\s+/g, ' ').trim();

/** An organization as a chapter title names it, the text before its first comma: derived where cut. */
function Organization({
  input,
  chapter,
  name,
}: {
  input: MarkInput;
  chapter: Chapter;
  name: string;
}): ReactNode {
  const entry = chapter.entries.find((one) => normalOrganization(one.organization) === name);
  return entry
    ? mk(input, name, ['chronology', entry.id, 'organization'], {
        item: ['chronology', entry.id],
        derived: !same(name, entry.organization),
      })
    : name;
}

/**
 * A chapter's title in a preview render, by what it's made of: its era's organizations ("A",
 * "A and B", "A, B and n more"), else its principal entry's title, each in its Mark with the
 * entry's item. A year span or the owner's own title is no field. In a public render, the title.
 */
export function ChapterTitle({ input, chapter }: { input: Input; chapter: Chapter }): ReactNode {
  if (!input.marks) return chapter.title;
  const [a, b] = chapter.organizations;
  const n = chapter.organizations.length;
  const org = (name: string) => <Organization input={input} chapter={chapter} name={name} />;
  if (n === 1 && chapter.title === a) return org(a!);
  if (n === 2 && chapter.title === `${a} and ${b}`)
    return (
      <>
        {org(a!)}
        {' and '}
        {org(b!)}
      </>
    );
  if (n > 2 && chapter.title === `${a}, ${b} and ${n - 2} more`)
    return (
      <>
        {org(a!)}
        {', '}
        {org(b!)}
        {` and ${n - 2} more`}
      </>
    );
  const principal = chapter.entries.find((entry) => entry.title === chapter.title);
  if (principal)
    return mk(input, chapter.title, ['chronology', principal.id, 'title'], {
      item: ['chronology', principal.id],
    });
  // A book with no spine is one chapter, named by its first titled works or evidence section, or
  // by the owner.
  if (chapter.entries.length === 0) {
    const named = input.portfolio.sections.find(
      (section) =>
        (section.kind === 'works' || section.kind === 'evidence') && section.title !== undefined,
    );
    if (named?.title === chapter.title)
      return mk(input, chapter.title, ['sections', named.id, 'title'], {
        item: ['sections', named.id],
      });
    if (chapter.title === input.portfolio.identity.name)
      return mk(input, chapter.title, ['identity', 'name']);
  }
  return chapter.title;
}

/**
 * A spine entry's role line as the book writes it, `title, field, sub-unit`, each in its Mark
 * under the entry's item (the sub-unit derived from the organization); the line in a public render.
 */
export function RoleLine({
  input,
  entry,
  text,
}: {
  input: MarkInput;
  entry: ChronologyEntry;
  text: string;
}): ReactNode {
  if (!input.marks) return text;
  const head = normalOrganization(entry.organization);
  const sub =
    entry.organization && head !== entry.organization.trim()
      ? entry.organization.split(',').slice(1).join(',').trim()
      : undefined;
  const at = (key: string): At => ['chronology', entry.id, key];
  return (
    <Mark input={input} item={['chronology', entry.id]}>
      {joined([
        mk(input, entry.title || undefined, at('title')),
        mk(input, entry.field || undefined, at('field')),
        // The sub-unit, cut from the organization: its field's, derived (the review's I5).
        mk(input, sub || undefined, at('organization'), { derived: true }),
      ])}
    </Mark>
  );
}

/** A chapter part's title as the book names it: in a preview render, each title in its Mark. */
export function partTitle(input: Input, part: ChapterPart): ReactNode {
  if (!input.marks) return part.title;
  switch (part.type) {
    case 'plate':
    case 'series':
      return part.title === part.work.title
        ? mk(input, part.title, ['works', part.work.id, 'title'], {
            item: ['works', part.work.id],
          })
        : mk(input, part.title, ['sections', part.section.id, 'title'], {
            item: ['sections', part.section.id],
          });
    case 'groups':
    case 'flow':
      return joined(
        (part.type === 'groups' ? [...part.verso, ...part.recto] : [part.group])
          .filter(({ section }) => Boolean(section.title))
          .map(({ section }) =>
            mk(input, section.title, ['sections', section.id, 'title'], {
              item: ['sections', section.id],
            }),
          ),
      );
    default:
      return part.title;
  }
}

/** A list field's items as parts, each at its own index. */
export const listParts = (items: readonly (string | undefined)[] | undefined, at: At): Part[] =>
  (items ?? []).map((item, index) => [item, [...at, index]]);

// The small pieces every page is set from: dates, links, Markdown, and the
// book's own routes. Dates go in a <time> the stylesheet keeps on one line,
// so "18 September 2025" and "14-minute read" never break (C2).

export type Input = VariantRenderInput;

/** The chapter view, as the manifest declares it. */
export const CHAPTER_VIEW = {
  id: 'chapter',
  under: 'home',
  type: 'path',
  segment: 'chapters/{chapter}',
} as const;
/** The back matter view, as the manifest declares it. */
export const BACK_VIEW = {
  id: 'back-matter',
  under: 'home',
  type: 'path',
  segment: 'back-matter',
} as const;

/** An id on the page: the render's prefix and the anchor. */
export const idOf = (input: Input, key: string) => `${input.ids.prefix}${key}`;

export const homeHref = (input: Input, key?: string) =>
  `${routeHref(input, { route: 'home' })}${key ? `#${idOf(input, key)}` : ''}`;

export const chapterHref = (input: Input, chapter: Chapter, key?: string) =>
  `${routeHref(input, { route: 'view', view: CHAPTER_VIEW, params: { chapter: chapter.slug } })}${
    key ? `#${idOf(input, key)}` : ''
  }`;

export const backHref = (input: Input, key?: string) =>
  `${routeHref(input, { route: 'view', view: BACK_VIEW, params: {} })}${key ? `#${idOf(input, key)}` : ''}`;

/** Where a locator points: its chapter's page, or the back matter's. */
export const locatorHref = (input: Input, at: Locator) =>
  at.chapter ? chapterHref(input, at.chapter, at.key) : backHref(input, at.key);

/** Whether a place in the book is the page this render is. */
function isThisPage(input: Input, place: SectionPlace): boolean {
  const { route } = input;
  if (place === 'colophon') return true;
  if (place === 'home') return route.route === 'home';
  if (place === 'back') return route.route === 'view' && route.view.id === BACK_VIEW.id;
  return (
    route.route === 'view' &&
    route.view.id === CHAPTER_VIEW.id &&
    route.params.chapter === place.slug
  );
}

/**
 * Where a link the owner wrote lands in the book. A fragment that names a
 * section or a record goes to the page that holds it, since the book spreads
 * them over its views; anything else is the kit's hrefFor().
 */
export function bookHref(input: Input, book: Book, url: string): string {
  const fragment = /^\/?#(.+)$/.exec(url)?.[1];
  if (fragment === undefined) return hrefFor(url, input);
  const id = fragment.startsWith(input.ids.prefix)
    ? fragment.slice(input.ids.prefix.length)
    : fragment;
  const place = book.sectionAt.get(id);
  if (place !== undefined) {
    if (isThisPage(input, place)) return `#${idOf(input, id)}`;
    if (place === 'home' || place === 'colophon') return homeHref(input, id);
    if (place === 'back') return backHref(input, id);
    return chapterHref(input, place, id);
  }
  const at = book.printed.get(id);
  if (at) {
    const here = at.chapter ? isThisPage(input, at.chapter) : isThisPage(input, 'back');
    return here
      ? `#${idOf(input, id)}`
      : at.chapter
        ? chapterHref(input, at.chapter, id)
        : backHref(input, id);
  }
  return hrefFor(url, input);
}

/** A resolved href of the kit's (footerOutline's), through bookHref when it's a fragment on this page. */
export function bookLink(input: Input, book: Book, href: string): string {
  const base = routeHref(input, { route: 'home' }).split('?')[0]!;
  const match = new RegExp(
    `^(?:${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})?(?:\\?[^#]*)?#(.+)$`,
  ).exec(href);
  return match ? bookHref(input, book, `#${match[1]}`) : href;
}

/** The page a view is: home, a chapter, the back matter, or a case study. */
export type Here =
  | { readonly view: 'home' }
  | { readonly view: 'chapter'; readonly chapter: Chapter }
  | { readonly view: 'back' }
  | { readonly view: 'work'; readonly chapter: Chapter | undefined };

/** A loose date in a <time>, as the book prints it. */
export function When({ raw, input }: { raw: string | undefined; input: Input }) {
  const at = moment(raw, 'start', input.env.now);
  if (!at) return null;
  return (
    <time className="ch-date" dateTime={dateTimeOf(at)}>
      {longDate(at)}
    </time>
  );
}

/** Markdown from the content, inline or as paragraphs. */
export function Md({
  source,
  input,
  inline = false,
  className,
  role,
  field,
}: {
  source: string | undefined;
  input: Input;
  inline?: boolean;
  className?: string;
  role?: string;
  /** Its field's marker, in a preview render. */
  field?: FieldMarks;
}) {
  if (!present(source)) return null;
  return (
    <RichText
      source={source}
      inline={inline}
      className={className}
      typeRole={role}
      input={input}
      field={field}
    />
  );
}

/** A link to an address the owner wrote, or the text alone when it isn't a safe one. */
export function Out({
  url,
  input,
  children,
  className,
  at,
  item,
}: {
  url: string | undefined;
  input: Input;
  children: ReactNode;
  className?: string;
  /** Its words' field and the item they stand for, in a preview render. */
  at?: At;
  item?: At;
}) {
  const href =
    url === undefined ? undefined : url.startsWith('#') ? hrefFor(url, input) : safeHref(url);
  return href === undefined ? (
    at || item ? (
      <Mark input={input} at={at} item={item}>
        {children}
      </Mark>
    ) : (
      <>{children}</>
    )
  ) : (
    <a
      className={className}
      href={href}
      {...(at ? fieldMark(input, ...at) : {})}
      {...(item ? itemMark(input, ...item) : {})}
    >
      {children}
    </a>
  );
}

/**
 * A quantity ("14 min", "3.2k") or a hyphenated name ("postmortem-template-kit"): the runs
 * Unbroken keeps on one line (C2), when they're short enough to fit any page's line.
 */
export const UNBROKEN =
  /(\d[\d.,]*\s?(?:min|ms|s|h|hrs?|days?|weeks?|years?|%|k|KB|MB|GB)(?![\w-])|[\w.]+(?:-[\w.]+)+)/;

/** The longest run kept whole: about a phone line at the compact size. A longer one breaks. */
export const UNBROKEN_MAX = 28;

/** Text whose quantities and hyphenated names never break across lines. */
export function Unbroken({ text }: { text: string }) {
  const parts = text.split(new RegExp(UNBROKEN.source, 'g'));
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 && part.length <= UNBROKEN_MAX ? (
          <span key={i} className="ch-nobreak">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/**
 * The code points in the longest word of `texts`, a word ending at a space or after its hyphen,
 * where a line may break: what a list of titles sets to fit where its column is narrow.
 */
export function longestWord(texts: readonly string[]): number {
  return Math.max(
    0,
    ...texts.flatMap((text) => (text.match(/[^\s-]+-*|-+/g) ?? []).map((word) => [...word].length)),
  );
}

/** Parts of a line joined by ", ", each its own node (keyed, for a part that's an element). */
export function joined(parts: readonly ReactNode[], separator = ', '): ReactNode[] {
  const shown = parts.filter(
    (part) => part !== null && part !== undefined && part !== false && part !== '',
  );
  return shown.map((part, i) => (
    <Fragment key={i}>
      {i === 0 ? null : separator}
      {part}
    </Fragment>
  ));
}

/**
 * A locator as the book cites it: "page 14", or with folios off (the `folios` control),
 * "chapter 3", and the back matter by name.
 */
export function cite(book: Book, at: Locator): string {
  if (book.options.folios) return `page ${at.page}`;
  return at.chapter ? `chapter ${at.chapter.n}` : 'the back matter';
}

/** The author's first name, for "Write to Anamika". */
export const firstName = (input: Input) =>
  input.portfolio.identity.name.trim().split(/\s+/)[0] ?? '';

/** The fore-edge's segments: the front matter, each chapter, the back matter. */
export interface Segment {
  readonly key: string;
  readonly n: string;
  readonly label: string;
  readonly sub: string;
  readonly href: string;
  readonly pages: number;
  readonly ink: number;
}

export function segments(book: Book, input: Input): Segment[] {
  return [
    {
      key: 'front',
      n: 'i',
      label: 'Front matter',
      sub: `Title page, contents and preface${book.options.folios ? '. Pages i to iv' : ''}`,
      href: homeHref(input),
      pages: 4,
      ink: 0,
    },
    ...book.chapters.map((chapter) => ({
      key: chapter.slug,
      n: String(chapter.n),
      label: `Chapter ${chapter.n}: ${chapter.title}`,
      sub: [
        chapter.years,
        book.options.folios ? `Pages ${chapter.firstPage} to ${chapter.lastPage}` : '',
      ]
        .filter(Boolean)
        .join('. '),
      href: chapterHref(input, chapter),
      pages: chapter.lastPage - chapter.firstPage + 1,
      ink: chapter.ink,
    })),
    {
      key: 'back',
      n: 'B',
      label: 'Back matter',
      sub: `About the author and the index${book.options.folios ? `. From page ${book.backStart}` : ''}`,
      href: backHref(input),
      pages: book.totalPages - book.backStart + 1,
      ink: 0,
    },
  ];
}

export { ANCHORS };

/** A section's own subtitle, where the book sets the section as one of its parts. */
export function Sub({
  section,
  input,
  className = 'gp__sub',
  item = false,
}: {
  section: { readonly id: string; readonly subtitle?: string } | undefined;
  input: MarkInput;
  className?: string;
  /** Whether it carries its section's item: where it's set outside the section's frame. */
  item?: boolean;
}) {
  const subtitle = section?.subtitle;
  return present(subtitle) ? (
    <p
      className={className}
      data-type-role="body-compact"
      {...(item ? itemMark(input, 'sections', section!.id) : {})}
      {...fieldMark(input, 'sections', section!.id, 'subtitle')}
    >
      {subtitle}
    </p>
  ) : null;
}

/**
 * Markdown as the words a reader sees, for a place that sets plain text (a link's own text, a
 * figure's sentence): a link is its label, and emphasis, code and heading marks go.
 */
export function plain(markdown: string | undefined): string {
  return (markdown ?? '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|\*|_|`)(\S(?:.*?\S)?)\1/g, '$2')
    .replace(/^\s*#+\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * An owner's words where the book sets a short line (the imprint's proof): plain words keep
 * their quantities and hyphenated names whole (Unbroken, C2); words with Markdown render as
 * Markdown, never as the marks typed.
 */
export function Words({ source, input, at }: { source: string; input: Input; at?: At }) {
  return plain(source) === source.replace(/\s+/g, ' ').trim() ? (
    at ? (
      <Mark input={input} at={at}>
        <Unbroken text={source} />
      </Mark>
    ) : (
      <Unbroken text={source} />
    )
  ) : (
    <Md source={source} input={input} inline field={at ? fieldMark(input, ...at) : undefined} />
  );
}

/** The id of the colophon's note on where the title came from, which names the thesis's article. */
export const TITLE_FROM = 'ch--title-from';

/** Where the book's title came from: the thesis's section title, when the title is the thesis. */
export function titleFrom(input: Input, book: Book): string | undefined {
  const thesis = book.front.thesisSection;
  return thesis && present(thesis.title) && present(input.portfolio.practice?.thesis)
    ? thesis.title
    : undefined;
}

/**
 * An entry's compact prose (P2-11): one paragraph of plain words keeps its quantities and
 * hyphenated names whole, in the same rich-text block Md sets; anything with Markdown, or more
 * than one paragraph, is Md's.
 */
export function Prose({
  source,
  input,
  className,
  role,
  field,
}: {
  source: string | undefined;
  input: Input;
  className?: string;
  role?: string;
  /** Its field's marker, in a preview render. */
  field?: FieldMarks;
}) {
  if (!present(source)) return null;
  const flat = source.replace(/\s+/g, ' ').trim();
  if (/\n\s*\n/.test(source) || plain(source) !== flat) {
    return <Md source={source} input={input} className={className} role={role} field={field} />;
  }
  return (
    <div
      className={className ? `pf-rich-text ${className}` : 'pf-rich-text'}
      data-type-role={role}
      {...field}
    >
      <p>
        <Unbroken text={flat} />
      </p>
    </div>
  );
}
