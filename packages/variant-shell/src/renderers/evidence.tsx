import type { Evidence } from '@portfolio/schema';
import { Fragment, type ReactNode } from 'react';
import { derivedMark, fieldMark, itemMark, Mark, MarkedList } from '@portfolio/kit';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import {
  evidenceOf,
  formatFigure,
  formatNames,
  renderContext,
  RichText,
  type RenderContext,
  type SectionOf,
  type SectionRenderer,
} from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { bibtexOf, evidenceForm, present } from '../model';
import { Link, uiLangOf, When, Words } from '../parts';
import { More, type MorePart } from './more';

// Evidence (brief §5.6), by its majority type: `cat <id>.txt` prints
// metrics as key ........ value lines; `cat <id>.bib` prints publications
// as BibTeX; `mail -f <id>` prints testimonials and press as quoted
// messages; `cat <id>/*` prints patents as key and value blocks; `ls -l`
// prints everything else as a dated table, with external work as symlinks.

type Input = VariantRenderInput;

/** The words an entry is known by: its title, else its statement's. */
function nameOf(entry: Evidence): string | undefined {
  return present(entry.title) ? entry.title : undefined;
}

/**
 * A figure's note, on its line as a `#` comment: what it covers, and who counted it (linked
 * where the source has an address). Nothing when it has neither.
 */
function MetricNote({ entry, input }: { entry: Evidence; input: Input }) {
  const source = present(entry.source?.name) ? entry.source : undefined;
  if (!present(entry.description) && !source) return null;
  return (
    <span className="sh-faint">
      {' # '}
      {present(entry.description) ? (
        <RichText
          source={entry.description}
          inline
          input={input}
          field={fieldMark(input, 'evidence', entry.id, 'description')}
        />
      ) : null}
      {source ? (
        <>
          {present(entry.description) ? ', ' : ''}
          {source.url ? (
            <Link
              url={source.url}
              input={input}
              marks={fieldMark(input, 'evidence', entry.id, 'source', 'name')}
            >
              {source.name}
            </Link>
          ) : (
            <Mark input={input} at={['evidence', entry.id, 'source', 'name']}>
              {source.name}
            </Mark>
          )}
        </>
      ) : null}
    </span>
  );
}

/**
 * What a record cited on its own is called, where it stands with no listing round it (the
 * case page, cat): its title, else what a metric counts, else who it's from as Mail names them
 * (the source, the author, the publication), else where it ran or who gave it.
 */
export function recordNameOf(entry: Evidence): string | undefined {
  return [
    entry.title,
    entry.type === 'metric' ? entry.metric?.key : undefined,
    entry.source?.name,
    entry.author,
    entry.publication,
    entry.venue,
    entry.organization,
  ].find(present);
}

/** recordNameOf()'s field, or none for a metric's key (no authored words). */
export function recordNameAt(entry: Evidence): readonly AddressSegment[] | undefined {
  const options: [string | undefined, readonly AddressSegment[] | undefined][] = [
    [entry.title, ['title']],
    [entry.type === 'metric' ? entry.metric?.key : undefined, undefined],
    [entry.source?.name, ['source', 'name']],
    [entry.author, ['author']],
    [entry.publication, ['publication']],
    [entry.venue, ['venue']],
    [entry.organization, ['organization']],
  ];
  return options.find(([value]) => present(value))?.[1];
}

/** A record's own links, as the dated table lists them: its address, its slides, its video. */
export function recordLinksOf(entry: Evidence): { url: string; text: string }[] {
  return [
    entry.url && entry.type !== 'external-work' ? { url: entry.url, text: 'Open' } : undefined,
    entry.slidesUrl ? { url: entry.slidesUrl, text: 'Slides' } : undefined,
    entry.videoUrl ? { url: entry.videoUrl, text: 'Video' } : undefined,
  ].filter((link): link is { url: string; text: string } => link !== undefined);
}

/** A DOI as written, less a `doi:` or resolver prefix, and its doi.org address (the kit's form). */
function doiOf(raw: string): { url: string; text: string } | undefined {
  const text = raw.trim().replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, '');
  if (!text) return undefined;
  return { text, url: `https://doi.org/${text.split('/').map(encodeURIComponent).join('/')}` };
}

/**
 * Every link a cited record has, each target once: the table's (less its address when the
 * name already links it), then its PDF, its DOI and the links the owner gave it. `words` is
 * whether the text is the composition's own word, which takes the interface language.
 */
export function citedLinksOf(
  entry: Evidence,
  { named = false }: { named?: boolean } = {},
): { url: string; text: string; words: boolean; at?: readonly AddressSegment[] }[] {
  const doi = entry.doi !== undefined ? doiOf(entry.doi) : undefined;
  const all: { url: string; text: string; words: boolean; at?: readonly AddressSegment[] }[] = [
    ...recordLinksOf(entry)
      .filter((link) => !(named && link.url === entry.url))
      .map((link) => ({ ...link, words: true })),
    ...(entry.pdfUrl ? [{ url: entry.pdfUrl, text: 'PDF', words: true }] : []),
    ...(doi ? [{ ...doi, words: false, at: ['doi'] }] : []),
    ...(entry.links ?? [])
      .map((link, index) => ({ link, index }))
      .filter(({ link }) => !(named && link.url === entry.url))
      .map(({ link, index }) => ({
        url: link.url,
        text: link.label ?? link.platform ?? link.url,
        words: false,
        ...(link.label !== undefined ? { at: ['links', index, 'label'] } : {}),
      })),
  ];
  return all.filter((link, i) => all.findIndex((each) => each.url === link.url) === i);
}

/** A cited record's links as a list, `ls`'s: nothing when it has none. */
export function CitedLinks({
  entry,
  input,
  named,
}: {
  entry: Evidence;
  input: Input;
  named?: boolean;
}) {
  const links = citedLinksOf(entry, { named });
  if (links.length === 0) return null;
  const uiLang = uiLangOf(input);
  return (
    <ul className="sh-kv__list">
      {links.map((link) => (
        <li key={link.url}>
          <Link
            url={link.url}
            input={input}
            marks={{
              ...(link.at
                ? (link.at[0] === 'doi' && link.text !== entry.doi ? derivedMark : fieldMark)(
                    input,
                    'evidence',
                    entry.id,
                    ...link.at,
                  )
                : {}),
              ...(link.at?.[0] === 'links'
                ? itemMark(input, 'evidence', entry.id, 'links', link.at[1]!)
                : {}),
            }}
          >
            {link.words ? <Words lang={uiLang}>{link.text}</Words> : link.text}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** A cited record's type, in the composition's words: what leads its line, or names it. */
export const RECORD_WORDS: Readonly<Record<string, string>> = {
  award: 'award',
  press: 'written up in',
  publication: 'published in',
  metric: 'figure',
  testimonial: 'in their words',
  talk: 'talk',
  patent: 'patent',
  exhibition: 'shown at',
  client: 'client',
  recording: 'recording',
  repository: 'repository',
  'external-work': 'elsewhere',
};

/** A talk's format and a patent's status, in words, never the schema's value. */
const TALK_FORMATS: Readonly<Record<string, string>> = {
  keynote: 'keynote',
  workshop: 'workshop',
  panel: 'panel',
  lightning: 'lightning talk',
  session: 'session',
  interview: 'interview',
};
const PATENT_STATUSES: Readonly<Record<string, string>> = {
  granted: 'granted',
  pending: 'pending',
  expired: 'expired',
};

/** The date a record is from. */
export const dateOfRecord = (record: Evidence) =>
  record.publishedAt ??
  record.presentedAt ??
  record.receivedAt ??
  record.grantedAt ??
  record.filedAt ??
  record.asOf;

/** What a cited record is called: its own name, else the composition's word for its type. */
export function RecordName({ record, ctx }: { record: Evidence; ctx: RenderContext }) {
  const name = recordNameOf(record);
  const at = recordNameAt(record);
  return name !== undefined ? (
    at ? (
      <Mark input={ctx.input} at={['evidence', record.id, ...at]}>
        {name}
      </Mark>
    ) : (
      <>{name}</>
    )
  ) : (
    <Words lang={ctx.uiLang}>{RECORD_WORDS[record.type] ?? record.type}</Words>
  );
}

/**
 * A cited record's name, linked to its address (or its source's, when the source names it), or
 * to `href` when that's given (its place on home).
 */
export function RecordTerm({
  record,
  ctx,
  href,
}: {
  record: Evidence;
  ctx: RenderContext;
  href?: string;
}) {
  const name = <RecordName record={record} ctx={ctx} />;
  if (href !== undefined) return <a href={href}>{name}</a>;
  // Named by its source, it links where the source does when it has no address of its own.
  const url =
    record.url ??
    (record.source?.url && recordNameOf(record) === record.source.name
      ? record.source.url
      : undefined);
  return url ? (
    <Link url={url} input={ctx.input}>
      {name}
    </Link>
  ) : (
    <b>{name}</b>
  );
}

/**
 * What a cited record says of itself past its name, each part once and never the name again:
 * where it ran, who it's from (the source linked to its address), its people, what it is, and
 * where it was.
 */
export function metaOf(record: Evidence, ctx: RenderContext): { text: string; node: ReactNode }[] {
  const name = recordNameOf(record);
  const words = (text: string) => <Words lang={ctx.uiLang}>{text}</Words>;
  const source = record.source;
  const { input } = ctx;
  // A field's text in its Mark: a preview render's marks, the very text in a public one.
  const own = (text: string | undefined, ...at: AddressSegment[]) =>
    text === undefined ? undefined : (
      <Mark input={input} at={['evidence', record.id, ...at]}>
        {text}
      </Mark>
    );
  const names = (list: readonly string[], key: string) => (
    <MarkedList
      input={input}
      ctx={ctx}
      names={list.map((text, index) => ({ text, at: ['evidence', record.id, key, index] }))}
    />
  );
  const parts: { text: string | undefined; node?: ReactNode }[] = [
    {
      text: record.venue ?? record.publication,
      node: own(
        record.venue ?? record.publication,
        record.venue !== undefined ? 'venue' : 'publication',
      ),
    },
    {
      text: source?.name,
      node:
        source?.url && present(source.name) ? (
          <Link
            url={source.url}
            input={ctx.input}
            marks={fieldMark(input, 'evidence', record.id, 'source', 'name')}
          >
            {source.name}
          </Link>
        ) : (
          own(source?.name, 'source', 'name')
        ),
    },
    { text: source?.role, node: own(source?.role, 'source', 'role') },
    { text: source?.organization, node: own(source?.organization, 'source', 'organization') },
    { text: record.author, node: own(record.author, 'author') },
    {
      text: record.authors?.length ? formatNames(record.authors, ctx) : undefined,
      node: record.authors?.length ? names(record.authors, 'authors') : undefined,
    },
    {
      text: record.inventors?.length ? formatNames(record.inventors, ctx) : undefined,
      node: record.inventors?.length ? names(record.inventors, 'inventors') : undefined,
    },
    { text: record.assignee, node: own(record.assignee, 'assignee') },
    {
      text: record.type === 'award' ? undefined : record.organization,
      node: record.type === 'award' ? undefined : own(record.organization, 'organization'),
    },
    {
      text: record.format,
      node: record.format ? words(TALK_FORMATS[record.format] ?? record.format) : undefined,
    },
    { text: record.location, node: own(record.location, 'location') },
    { text: record.number, node: own(record.number, 'number') },
    {
      text: record.status,
      node: record.status ? words(PATENT_STATUSES[record.status] ?? record.status) : undefined,
    },
  ];
  const seen = new Set<string>();
  return parts.flatMap(({ text, node }) => {
    if (!present(text) || text === name || seen.has(text)) return [];
    seen.add(text);
    return [{ text, node: node ?? text }];
  });
}

/**
 * A record cited on its own, where no listing holds it (the case page's SEE ALSO, `cat <id>`):
 * its name as the term, then its type's word and what it says of itself, its date, its figure,
 * its words, its description and every link it has. `id` is its anchor, when it has one here.
 */
export function CitedRecord({
  record,
  ctx,
  id,
}: {
  record: Evidence;
  ctx: RenderContext;
  id?: string;
}) {
  const { input } = ctx;
  const date = dateOfRecord(record);
  const words = RECORD_WORDS[record.type];
  const name = recordNameOf(record);
  const quote = record.excerpt ?? record.statement;
  const metric = record.type === 'metric' ? record.metric : undefined;
  // The type's word leads the line, unless the name is already that word.
  const lead = words !== undefined && name !== undefined;
  return (
    <div id={id} lang={record.lang} {...itemMark(input, 'evidence', record.id)}>
      <dt>
        <RecordTerm record={record} ctx={ctx} />
      </dt>
      <dd>
        <span className="sh-faint">
          {lead ? <Words lang={ctx.uiLang}>{words}</Words> : null}
          {metaOf(record, ctx).map((part, i) => (
            <span key={part.text}>
              {i > 0 ? ', ' : lead ? ' ' : ''}
              {part.node}
            </span>
          ))}
          {date !== undefined ? (
            <>
              {', '}
              <When raw={date} />
            </>
          ) : null}
        </span>
        {metric && (metric.value !== undefined || present(metric.key)) ? (
          <span className="sh-fig">
            {present(metric.key) && metric.key !== name ? ` ${metric.key}` : ''}
            {metric.value !== undefined ? ` ${formatFigure(metric.value, ctx)}` : ''}
            {metric.value !== undefined && present(metric.unit) ? ` ${metric.unit}` : ''}
          </span>
        ) : null}
        {present(quote) ? (
          <RichText
            source={quote}
            input={input}
            className="sh-prose sh-dim"
            field={fieldMark(
              input,
              'evidence',
              record.id,
              record.excerpt !== undefined ? 'excerpt' : 'statement',
            )}
          />
        ) : null}
        {present(record.description) ? (
          <RichText
            source={record.description}
            input={input}
            className="sh-prose sh-dim"
            field={fieldMark(input, 'evidence', record.id, 'description')}
          />
        ) : null}
        <CitedLinks entry={record} input={input} named />
      </dd>
    </div>
  );
}

function Metrics({ entries, input }: { entries: readonly Evidence[]; input: Input }) {
  const ctx = renderContext(input, { id: 'metrics', lang: undefined, title: undefined }, 2);
  return (
    <dl className="sh-lead">
      {entries.map((entry) => {
        const metric = entry.metric;
        const figure =
          metric?.value !== undefined
            ? [formatFigure(metric.value, ctx), metric.unit].filter(Boolean).join(' ')
            : undefined;
        return (
          <div key={entry.id} lang={entry.lang} {...itemMark(input, 'evidence', entry.id)}>
            <dt
              {...(metric?.key === undefined && nameOf(entry) !== undefined
                ? fieldMark(input, 'evidence', entry.id, 'title')
                : {})}
            >
              {metric?.key ?? nameOf(entry) ?? entry.id}
            </dt>
            <dd className="sh-lead__v">{figure ?? ''}</dd>
            <dd className="sh-lead__s">
              {entry.statement ? (
                <RichText
                  source={entry.statement}
                  inline
                  input={input}
                  field={fieldMark(input, 'evidence', entry.id, 'statement')}
                />
              ) : nameOf(entry) !== undefined ? (
                <Mark input={input} at={['evidence', entry.id, 'title']}>
                  {nameOf(entry)}
                </Mark>
              ) : (
                nameOf(entry)
              )}
              <MetricNote entry={entry} input={input} />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** A BibTeX field's marks: its record's field, derived where squashed. */
function bibMarks(entry: Evidence, input: Input, key: 'title' | 'venue' | 'doi', value: string) {
  return value === entry[key]
    ? fieldMark(input, 'evidence', entry.id, key)
    : derivedMark(input, 'evidence', entry.id, key);
}

/**
 * A BibTeX field's value, in a preview render its fields' Marks: the venue and the DOI, each
 * author joined by "and", each award by "; ". The year and anything else as written.
 */
function BibValue({
  entry,
  input,
  name,
  value,
}: {
  entry: Evidence;
  input: Input;
  name: string;
  value: string;
}): ReactNode {
  if (!input.marks) return value;
  if (name === 'journal' || name === 'booktitle' || name === 'doi') {
    const key = name === 'doi' ? 'doi' : 'venue';
    return (
      <span {...bibMarks(entry, input, key, value)} {...{ 'data-studio-mark': '' }}>
        {value}
      </span>
    );
  }
  const list =
    name === 'author'
      ? { items: entry.authors ?? [], key: 'authors', separator: ' and ' }
      : name === 'note'
        ? { items: entry.awards ?? [], key: 'awards', separator: '; ' }
        : undefined;
  if (!list) return value;
  return list.items
    .map((text, index) => ({ text, index }))
    .filter(({ text }) => name !== 'note' || present(text))
    .map(({ text, index }, shown) => (
      <Fragment key={index}>
        {shown > 0 ? list.separator : null}
        <Mark input={input} at={['evidence', entry.id, list.key, index]}>
          {text}
        </Mark>
      </Fragment>
    ));
}

function Bibtex({ entries, input }: { entries: readonly Evidence[]; input: Input }) {
  return (
    <>
      {entries.map((entry) => {
        const bib = bibtexOf(entry);
        return (
          <article
            className="sh-bib"
            key={entry.id}
            lang={entry.lang}
            {...itemMark(input, 'evidence', entry.id)}
          >
            {bib.comment ? (
              <p className="sh-faint">
                {'% '}
                <Mark
                  input={input}
                  at={['evidence', entry.id, 'citation']}
                  derived={bib.comment !== entry.citation}
                >
                  {bib.comment}
                </Mark>
              </p>
            ) : null}
            <p>
              <span className="sh-bib__at">@{bib.type}</span>
              {'{'}
              <span className="sh-bib__key">{bib.key}</span>,
            </p>
            <dl>
              {bib.fields.map(({ name, value }) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    <span className="sh-faint" aria-hidden="true">
                      = {'{'}
                    </span>
                    {name === 'title' && entry.url ? (
                      <cite {...bibMarks(entry, input, 'title', value)}>
                        <Link url={entry.url} input={input}>
                          {value}
                        </Link>
                      </cite>
                    ) : name === 'title' ? (
                      <cite {...bibMarks(entry, input, 'title', value)}>{value}</cite>
                    ) : name === 'abstract' && present(entry.abstract) ? (
                      <RichText
                        source={entry.abstract}
                        inline
                        input={input}
                        field={fieldMark(input, 'evidence', entry.id, 'abstract')}
                      />
                    ) : name === 'url' ? (
                      <Link url={value} input={input}>
                        {value}
                      </Link>
                    ) : (
                      <BibValue entry={entry} input={input} name={name} value={value} />
                    )}
                    <span className="sh-faint" aria-hidden="true">
                      {'},'}
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
            <p aria-hidden="true">{'}'}</p>
          </article>
        );
      })}
    </>
  );
}

function Mail({ entries, input }: { entries: readonly Evidence[]; input: Input }) {
  const uiLang = uiLangOf(input);
  return (
    <div className="sh-mails">
      {entries.map((entry) => {
        const from = entry.source?.name ?? entry.author ?? entry.publication;
        const role = [entry.source?.role, entry.source?.organization ?? entry.publication]
          .filter(Boolean)
          .join(', ');
        const words = entry.statement ?? entry.excerpt;
        return (
          <figure
            className="sh-mail"
            key={entry.id}
            lang={entry.lang}
            {...itemMark(input, 'evidence', entry.id)}
          >
            <figcaption className="sh-mail__hdr">
              {from ? (
                <span>
                  <span className="sh-mail__k">
                    <Words lang={uiLang}>From:</Words>
                  </span>{' '}
                  <b
                    {...fieldMark(
                      input,
                      'evidence',
                      entry.id,
                      ...((entry.source?.name !== undefined
                        ? ['source', 'name']
                        : entry.author !== undefined
                          ? ['author']
                          : ['publication']) as AddressSegment[]),
                    )}
                  >
                    {from}
                  </b>
                  {role && role !== from ? (
                    input.marks ? (
                      <>
                        {', '}
                        {[
                          [entry.source?.role, ['source', 'role']],
                          [
                            entry.source?.organization ?? entry.publication,
                            entry.source?.organization !== undefined
                              ? ['source', 'organization']
                              : ['publication'],
                          ],
                        ]
                          .filter(([text]) => Boolean(text))
                          .map(([text, at], index) => (
                            <Fragment key={index}>
                              {index > 0 ? ', ' : null}
                              <Mark
                                input={input}
                                at={['evidence', entry.id, ...(at as AddressSegment[])]}
                              >
                                {text as string}
                              </Mark>
                            </Fragment>
                          ))}
                      </>
                    ) : (
                      `, ${role}`
                    )
                  ) : (
                    ''
                  )}
                  {entry.publishedAt ? (
                    <>
                      , <When raw={entry.publishedAt} />
                    </>
                  ) : null}
                </span>
              ) : null}
              {entry.title ? (
                <span>
                  <span className="sh-mail__k">
                    <Words lang={uiLang}>Subject:</Words>
                  </span>{' '}
                  {entry.url ? (
                    <Link
                      url={entry.url}
                      input={input}
                      marks={fieldMark(input, 'evidence', entry.id, 'title')}
                    >
                      {entry.title}
                    </Link>
                  ) : (
                    <Mark input={input} at={['evidence', entry.id, 'title']}>
                      {entry.title}
                    </Mark>
                  )}
                </span>
              ) : null}
            </figcaption>
            {words ? (
              <blockquote className="sh-mail__q">
                <RichText
                  source={words}
                  input={input}
                  field={fieldMark(
                    input,
                    'evidence',
                    entry.id,
                    entry.statement !== undefined ? 'statement' : 'excerpt',
                  )}
                />
              </blockquote>
            ) : null}
          </figure>
        );
      })}
    </div>
  );
}

function Patents({ entries, input }: { entries: readonly Evidence[]; input: Input }) {
  const uiLang = uiLangOf(input);
  const row = (key: string, value: React.ReactNode) =>
    value ? (
      <div key={key}>
        <dt>
          <Words lang={uiLang}>{key}</Words>
        </dt>
        <dd>{value}</dd>
      </div>
    ) : null;
  return (
    <>
      {entries.map((entry) => (
        <div
          className="sh-patent"
          key={entry.id}
          lang={entry.lang}
          {...itemMark(input, 'evidence', entry.id)}
        >
          <p>
            <b
              {...fieldMark(
                input,
                'evidence',
                entry.id,
                entry.number !== undefined ? 'number' : 'title',
              )}
            >
              {entry.number ?? entry.title}
            </b>
            {entry.status ? <span className="sh-fig"> {entry.status}</span> : null}
          </p>
          <dl className="sh-kv">
            {row(
              'title',
              entry.title ? (
                entry.url ? (
                  <Link
                    url={entry.url}
                    input={input}
                    marks={fieldMark(input, 'evidence', entry.id, 'title')}
                  >
                    {entry.title}
                  </Link>
                ) : (
                  <Mark input={input} at={['evidence', entry.id, 'title']}>
                    {entry.title}
                  </Mark>
                )
              ) : null,
            )}
            {row('filed', entry.filedAt ? <When raw={entry.filedAt} /> : null)}
            {row('granted', entry.grantedAt ? <When raw={entry.grantedAt} /> : null)}
            {row(
              'inventors',
              entry.inventors?.length
                ? input.marks
                  ? entry.inventors.map((name, index) => (
                      <Fragment key={index}>
                        {index > 0 ? ', ' : null}
                        <Mark input={input} at={['evidence', entry.id, 'inventors', index]}>
                          {name}
                        </Mark>
                      </Fragment>
                    ))
                  : entry.inventors.join(', ')
                : entry.inventors?.join(', '),
            )}
            {row(
              'assignee',
              entry.assignee ? (
                <Mark input={input} at={['evidence', entry.id, 'assignee']}>
                  {entry.assignee}
                </Mark>
              ) : (
                entry.assignee
              ),
            )}
            {row(
              'description',
              present(entry.description) ? (
                <RichText
                  source={entry.description}
                  inline
                  input={input}
                  field={fieldMark(input, 'evidence', entry.id, 'description')}
                />
              ) : null,
            )}
          </dl>
        </div>
      ))}
    </>
  );
}

/**
 * Where an entry ran or stands, as the table's dim line: its venue (or who gave it, or where it
 * was published), its place in the owner's words, and its categories, each once.
 */
function placeOf(entry: Evidence): string[] {
  const parts = [
    entry.venue ?? entry.organization ?? entry.publication,
    entry.location,
    entry.locationLabel,
    ...(entry.categories ?? []),
  ].filter(present);
  return parts.filter((part, i) => parts.indexOf(part) === i);
}

/**
 * The links an entry carries in the owner's words, after the table's own: those the owner
 * listed, then an external work's call to visit, on its address, each address once.
 */
function ownLinksOf(
  entry: Evidence,
): { url: string; text: string; at?: readonly AddressSegment[] }[] {
  const all: { url: string; text: string; at?: readonly AddressSegment[] }[] = [
    ...(entry.links ?? []).map((link, index) => ({
      url: link.url,
      text: link.label ?? link.platform ?? link.url,
      ...(link.label !== undefined ? { at: ['links', index, 'label'] } : {}),
    })),
    ...(entry.url && present(entry.buttonText)
      ? [{ url: entry.url, text: entry.buttonText, at: ['buttonText'] }]
      : []),
  ];
  return all.filter((link, i) => all.findIndex((each) => each.url === link.url) === i);
}

/**
 * What a table entry says past its line, as its fold's parts (each a `cat` body): its words
 * when its title already names it, and its abstract.
 */
function recordParts(entry: Evidence, input: Input): MorePart[] {
  const parts: MorePart[] = [];
  if (nameOf(entry) !== undefined && present(entry.statement)) {
    parts.push({
      key: 'statement',
      label: 'statement',
      body: (
        <RichText
          source={entry.statement}
          input={input}
          className="sh-prose"
          field={fieldMark(input, 'evidence', entry.id, 'statement')}
        />
      ),
    });
  }
  if (present(entry.abstract)) {
    parts.push({
      key: 'abstract',
      label: 'abstract',
      body: (
        <RichText
          source={entry.abstract}
          input={input}
          className="sh-prose"
          field={fieldMark(input, 'evidence', entry.id, 'abstract')}
        />
      ),
    });
  }
  return parts;
}

/** When an entry happened, by its type's own date. */
const dateOf = (entry: Evidence) =>
  entry.presentedAt ?? entry.receivedAt ?? entry.publishedAt ?? entry.grantedAt ?? entry.asOf;

/** placeOf()'s line: the string in a public render, each part in its field's Mark in a preview one. */
function PlaceLine({ entry, input }: { entry: Evidence; input: Input }): ReactNode {
  const parts = placeOf(entry);
  if (!input.marks) return parts.join(', ');
  const first = entry.venue ?? entry.organization ?? entry.publication;
  const atOf = (part: string): AddressSegment[] | undefined => {
    if (part === first) {
      return [
        entry.venue !== undefined
          ? 'venue'
          : entry.organization !== undefined
            ? 'organization'
            : 'publication',
      ];
    }
    if (part === entry.location) return ['location'];
    if (part === entry.locationLabel) return ['locationLabel'];
    const category = (entry.categories ?? []).indexOf(part);
    return category >= 0 ? ['categories', category] : undefined;
  };
  return parts.map((part, index) => {
    const at = atOf(part);
    return (
      <Fragment key={index}>
        {index > 0 ? ', ' : null}
        {at ? (
          <Mark input={input} at={['evidence', entry.id, ...at]}>
            {part}
          </Mark>
        ) : (
          part
        )}
      </Fragment>
    );
  });
}

function Table({ entries, input }: { entries: readonly Evidence[]; input: Input }) {
  const uiLang = uiLangOf(input);
  const links = recordLinksOf;
  return (
    <>
      <p className="sh-total" lang={uiLang}>
        total {entries.length}
      </p>
      <table className="sh-tab">
        <thead>
          <tr lang={uiLang}>
            <th>Date</th>
            <th>Type</th>
            <th>Entry</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id} lang={entry.lang} {...itemMark(input, 'evidence', entry.id)}>
              <td className="sh-tab__d">
                <When raw={dateOf(entry)} />
              </td>
              <td className="sh-tab__k">{entry.format ?? entry.type}</td>
              <td className="sh-tab__wide">
                {entry.type === 'external-work' && entry.url ? (
                  <>
                    <span
                      className="sh-tab__ttl sh-dir"
                      {...(entry.title !== undefined
                        ? fieldMark(input, 'evidence', entry.id, 'title')
                        : entry.urlLabel !== undefined
                          ? fieldMark(input, 'evidence', entry.id, 'urlLabel')
                          : {})}
                    >
                      {entry.title ?? entry.urlLabel}
                    </span>
                    <span className="sh-faint" aria-hidden="true">
                      {' -> '}
                    </span>
                    <Link
                      url={entry.url}
                      input={input}
                      marks={
                        entry.urlLabel !== undefined
                          ? fieldMark(input, 'evidence', entry.id, 'urlLabel')
                          : {}
                      }
                    >
                      {entry.urlLabel ?? entry.url}
                    </Link>
                  </>
                ) : (
                  <span
                    className="sh-tab__ttl"
                    {...(nameOf(entry) !== undefined
                      ? fieldMark(input, 'evidence', entry.id, 'title')
                      : {})}
                  >
                    {nameOf(entry) ??
                      (entry.statement ? (
                        <RichText
                          source={entry.statement}
                          inline
                          input={input}
                          field={fieldMark(input, 'evidence', entry.id, 'statement')}
                        />
                      ) : null)}
                  </span>
                )}{' '}
                <span className="sh-dim">
                  <PlaceLine entry={entry} input={input} />
                </span>
                {entry.highlights?.length ? (
                  <ul className="sh-figs">
                    {entry.highlights.map((highlight, i) => (
                      <li key={i} {...itemMark(input, 'evidence', entry.id, 'highlights', i)}>
                        <Mark input={input} at={['evidence', entry.id, 'highlights', i, 'label']}>
                          {highlight.label}
                        </Mark>{' '}
                        <span
                          className="sh-figs__sub"
                          {...(highlight.sub !== undefined
                            ? fieldMark(input, 'evidence', entry.id, 'highlights', i, 'sub')
                            : {})}
                        >
                          {highlight.sub}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {entry.description ? (
                  <span className="sh-tab__desc">
                    <RichText
                      source={entry.description}
                      inline
                      input={input}
                      field={fieldMark(input, 'evidence', entry.id, 'description')}
                    />
                  </span>
                ) : null}
                {links(entry).length > 0 || ownLinksOf(entry).length > 0 ? (
                  <span className="sh-tab__links">
                    {links(entry).map((link) => (
                      <Link key={link.url} url={link.url} input={input}>
                        <Words lang={uiLang}>{link.text}</Words>
                      </Link>
                    ))}
                    {ownLinksOf(entry).map((link) => (
                      <Link
                        key={`own-${link.url}`}
                        url={link.url}
                        input={input}
                        marks={{
                          ...(link.at ? fieldMark(input, 'evidence', entry.id, ...link.at) : {}),
                          ...(link.at?.[0] === 'links'
                            ? itemMark(input, 'evidence', entry.id, 'links', link.at[1]!)
                            : {}),
                        }}
                      >
                        {link.text}
                      </Link>
                    ))}
                  </span>
                ) : null}
                <More
                  parts={recordParts(entry, input)}
                  uiLang={uiLang}
                  of={nameOf(entry) ?? entry.venue ?? entry.publication}
                  ofNode={
                    <Mark
                      input={input}
                      at={[
                        'evidence',
                        entry.id,
                        nameOf(entry) !== undefined
                          ? 'title'
                          : entry.venue !== undefined
                            ? 'venue'
                            : 'publication',
                      ]}
                    >
                      {nameOf(entry) ?? entry.venue ?? entry.publication}
                    </Mark>
                  }
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export const Record: SectionRenderer<SectionOf<'evidence'>> = ({ section, input }) => {
  const entries = evidenceOf(section, input);
  switch (evidenceForm(entries)) {
    case 'kv':
      return <Metrics entries={entries} input={input} />;
    case 'bibtex':
      return <Bibtex entries={entries} input={input} />;
    case 'mail':
      return <Mail entries={entries} input={input} />;
    case 'patents':
      return <Patents entries={entries} input={input} />;
    default:
      return <Table entries={entries} input={input} />;
  }
};
