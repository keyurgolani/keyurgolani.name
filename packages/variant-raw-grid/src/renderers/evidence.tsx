import type { ReactNode } from 'react';
import type { Evidence } from '@portfolio/schema';
import { fieldMark, itemMark, Mark, MarkedList, type MarkInput } from '@portfolio/kit';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import {
  citesWhole,
  DateText,
  evidenceOf,
  formatFigure,
  formatNames,
  Heading,
  hrefFor,
  LabeledDate,
  MaybeLink,
  present,
  recordAnchor,
  renderContext,
  RichText,
  shownPlace,
  type RenderContext,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import {
  Breakable,
  Chips,
  Fit,
  Line,
  linkMarks,
  linkText,
  Links,
  marked,
  Out,
  Words,
  type Marks,
} from '../parts';
import { shapeOf } from '../shapes';
import { RuledTable } from './ruled-table';

// Evidence, by type: a run of figures is fact cells, a big figure over its
// statement folded in as the label (never the hero-metric tile: no icon,
// no accent, the label is the record's own words); testimonials are
// pasted notes on the bare board, staggered; talks are a ruled table; and
// anything else, papers, awards, patents, press, work elsewhere, is a cell
// of its own, set side by side.

type Props = SectionRendererProps<SectionOf<'evidence'>>;

const TALK_FORMATS: Readonly<Record<string, string>> = {
  keynote: 'Keynote',
  workshop: 'Workshop',
  panel: 'Panel',
  lightning: 'Lightning talk',
  session: 'Session',
  interview: 'Interview',
};
const PATENT_STATUSES: Readonly<Record<string, string>> = {
  granted: 'Granted',
  pending: 'Pending',
  expired: 'Expired',
};

/** When the record was true. */
function When({ record, ctx }: { record: Evidence; ctx: RenderContext }): ReactNode {
  const raw =
    record.publishedAt ??
    record.presentedAt ??
    record.receivedAt ??
    record.grantedAt ??
    record.filedAt;
  if (raw !== undefined) return <DateText raw={raw} ctx={ctx} />;
  if (record.asOf !== undefined) return <LabeledDate label="As of" raw={record.asOf} ctx={ctx} />;
  return null;
}

/** The record's own links: its address's action, its PDF, slides, video, and links. */
function recordLinks(record: Evidence, input: MarkInput) {
  const action = [record.buttonText, record.urlLabel].find(present);
  const actionKey = present(record.buttonText) ? 'buttonText' : 'urlLabel';
  return [
    record.url
      ? {
          url: record.url,
          text: action ?? 'Read',
          marks: action !== undefined ? fieldMark(input, 'evidence', record.id, actionKey) : {},
        }
      : null,
    record.pdfUrl ? { url: record.pdfUrl, text: 'PDF' } : null,
    record.slidesUrl ? { url: record.slidesUrl, text: 'Slides' } : null,
    record.videoUrl ? { url: record.videoUrl, text: 'Video' } : null,
    ...(record.links ?? []).map((link, index) => ({
      url: link.url,
      text: linkText(link),
      marks: linkMarks(input, link, ['evidence', record.id, 'links', index]),
    })),
  ].filter((link): link is { url: string; text: string; marks?: Marks } => link !== null);
}

/**
 * Names as formatNames joins them, a part of a Line: each its own field's in a preview render, where
 * the line holds a space (as two names or more do), so Breakable leaves it whole either way.
 */
function names(
  input: MarkInput,
  ctx: RenderContext,
  list: readonly string[],
  at: readonly AddressSegment[],
): ReactNode {
  const text = formatNames(list, ctx);
  return input.marks && /\s/.test(text) ? (
    <MarkedList
      key={String(at.at(-1))}
      input={input}
      ctx={ctx}
      names={list.map((name, index) => ({ text: name, at: [...at, index] }))}
    />
  ) : (
    text
  );
}

/** A DOI as written, less a `doi:` or resolver prefix, and its doi.org address, each part encoded. */
export function doiLink(raw: string | undefined): { text: string; url: string } | undefined {
  const text = (raw ?? '').trim().replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, '');
  if (!present(text)) return undefined;
  return { text, url: `https://doi.org/${text.split('/').map(encodeURIComponent).join('/')}` };
}

/** A record's DOI, a label line linking to doi.org, the address wrapping at its own points. */
export function Doi({
  raw,
  uiLang,
  input,
  at,
}: {
  raw: string | undefined;
  uiLang: 'en' | undefined;
  /** The DOI's field, for its Mark in a preview render: derived where a prefix was dropped. */
  input?: MarkInput;
  at?: readonly AddressSegment[];
}) {
  const doi = doiLink(raw);
  return doi ? (
    <p className="rg-meta">
      <Out href={doi.url}>
        <Words lang={uiLang}>DOI</Words>{' '}
        {input && at ? (
          <Mark input={input} at={at} derived={doi.text !== raw}>
            <Breakable text={doi.text} />
          </Mark>
        ) : (
          <Breakable text={doi.text} />
        )}
      </Out>
    </p>
  ) : null;
}

/** Fact cells: the figure at display size, its statement as the label. */
function Facts({
  section,
  records,
  ctx,
}: {
  section: SectionOf<'evidence'>;
  records: readonly Evidence[];
  ctx: RenderContext;
}) {
  const { input } = ctx;
  return (
    <>
      {records.map((record) => (
        <figure
          key={record.id}
          className="rg-cell rg-fact"
          id={recordAnchor(section, record, input)}
          lang={record.lang}
          {...itemMark(input, 'evidence', record.id)}
        >
          <p className="rg-fact__n">
            {formatFigure(record.metric!.value!, ctx)}
            {present(record.metric?.unit) &&
            !record.statement?.toLowerCase().startsWith(record.metric!.unit!.toLowerCase()) ? (
              <span className="rg-fact__unit"> {record.metric!.unit}</span>
            ) : null}
          </p>
          <figcaption>
            {present(record.statement) ? (
              <RichText
                source={record.statement}
                inline
                input={input}
                field={fieldMark(input, 'evidence', record.id, 'statement')}
              />
            ) : null}
            {present(record.description) ? (
              <span className="rg-meta" {...fieldMark(input, 'evidence', record.id, 'description')}>
                {record.description}
              </span>
            ) : null}
            {record.asOf !== undefined ? (
              <span className="rg-meta">
                <LabeledDate label="As of" raw={record.asOf} ctx={ctx} />
              </span>
            ) : null}
            {record.source ? (
              <span className="rg-meta" data-parts="">
                {present(record.source.name) ? (
                  <span {...fieldMark(input, 'evidence', record.id, 'source', 'name')}>
                    <MaybeLink url={record.source.url} ctx={ctx}>
                      {record.source.name}
                    </MaybeLink>
                  </span>
                ) : null}
                {present(record.source.organization) ? (
                  <span {...fieldMark(input, 'evidence', record.id, 'source', 'organization')}>
                    {record.source.organization}
                  </span>
                ) : null}
              </span>
            ) : null}
          </figcaption>
        </figure>
      ))}
    </>
  );
}

/** Testimonials: notes pasted on the bare board, the first set larger. */
function Notes({
  section,
  records,
  ctx,
}: {
  section: SectionOf<'evidence'>;
  records: readonly Evidence[];
  ctx: RenderContext;
}) {
  const { input } = ctx;
  return (
    <div className="rg-bay">
      <ul className="rg-wall" role="list" data-count={Math.min(records.length, 3)}>
        {records.map((record) => (
          <li
            key={record.id}
            className="rg-slot"
            lang={record.lang}
            {...itemMark(input, 'evidence', record.id)}
          >
            <figure className="rg-note" id={recordAnchor(section, record, input)}>
              <blockquote>
                <RichText
                  source={record.statement ?? record.title ?? ''}
                  input={input}
                  field={
                    record.statement !== undefined
                      ? fieldMark(input, 'evidence', record.id, 'statement')
                      : record.title !== undefined
                        ? fieldMark(input, 'evidence', record.id, 'title')
                        : undefined
                  }
                />
              </blockquote>
              {record.source ? (
                <figcaption>
                  <span
                    className="rg-note__who"
                    {...fieldMark(input, 'evidence', record.id, 'source', 'name')}
                  >
                    <MaybeLink url={record.source.url} ctx={ctx}>
                      {record.source.name}
                    </MaybeLink>
                  </span>
                  <Line
                    className="rg-meta"
                    parts={[
                      marked(input, record.source.role, 'evidence', record.id, 'source', 'role'),
                      marked(
                        input,
                        record.source.organization,
                        'evidence',
                        record.id,
                        'source',
                        'organization',
                      ),
                    ]}
                  />
                </figcaption>
              ) : null}
            </figure>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Talks: the ruled table. */
function Talks({
  section,
  records,
  ctx,
}: {
  section: SectionOf<'evidence'>;
  records: readonly Evidence[];
  ctx: RenderContext;
}) {
  const { input } = ctx;
  return (
    <RuledTable
      rows={records}
      variant="talks"
      caption={section.title ?? 'Talks'}
      uiLang={ctx.uiLang}
      rowId={(record) => recordAnchor(section, record, input)}
      rowLang={(record) => record.lang}
      rowMarks={(record) => itemMark(input, 'evidence', record.id)}
      captionMarks={
        section.title !== undefined ? fieldMark(input, 'sections', section.id, 'title') : {}
      }
      columns={[
        {
          key: 'when',
          head: 'When',
          className: 'rg-t-date',
          cell: (record) => <When record={record} ctx={ctx} />,
        },
        {
          key: 'talk',
          head: 'Talk',
          cell: (record) => (
            <>
              <Heading
                level={ctx.itemLevel}
                className="rg-t-title"
                field={
                  record.title !== undefined
                    ? fieldMark(input, 'evidence', record.id, 'title')
                    : record.statement !== undefined
                      ? fieldMark(input, 'evidence', record.id, 'statement')
                      : undefined
                }
              >
                {record.title ?? record.statement}
              </Heading>
              {present(record.abstract) ? (
                <RichText
                  source={record.abstract}
                  className="rg-t-desc"
                  input={input}
                  field={fieldMark(input, 'evidence', record.id, 'abstract')}
                />
              ) : null}
              {present(record.description) ? (
                <RichText
                  source={record.description}
                  className="rg-t-desc"
                  input={input}
                  field={fieldMark(input, 'evidence', record.id, 'description')}
                />
              ) : null}
            </>
          ),
        },
        {
          key: 'where',
          head: 'Where',
          cell: (record) => (
            <Line
              className="rg-meta"
              parts={[
                marked(input, record.venue, 'evidence', record.id, 'venue'),
                marked(input, shownPlace(record.location), 'evidence', record.id, 'location'),
              ]}
            />
          ),
        },
        {
          key: 'format',
          head: 'Format',
          cell: (record) =>
            record.format !== undefined && TALK_FORMATS[record.format] ? (
              <Words lang={ctx.uiLang}>{TALK_FORMATS[record.format]}</Words>
            ) : null,
        },
        {
          key: 'links',
          head: 'Links',
          hiddenHead: true,
          cell: (record) => (
            <Links
              links={recordLinks(record, input).filter((link) => link.text !== 'Read')}
              input={input}
            />
          ),
        },
      ]}
    />
  );
}

/**
 * Who and where: the record's own facts. A citation written whole stands for
 * the authors (A4), and a location of "online" isn't shown.
 */
function factsOf(record: Evidence, ctx: RenderContext) {
  const { input } = ctx;
  const own = (text: string | undefined, key: string) =>
    marked(input, text, 'evidence', record.id, key);
  return [
    record.authors?.length && !citesWhole(record)
      ? names(input, ctx, record.authors, ['evidence', record.id, 'authors'])
      : null,
    record.inventors?.length
      ? names(input, ctx, record.inventors, ['evidence', record.id, 'inventors'])
      : null,
    own(record.publication, 'publication'),
    own(record.author, 'author'),
    own(record.organization, 'organization'),
    own(record.assignee, 'assignee'),
    shownPlace(record.locationLabel) !== undefined
      ? own(shownPlace(record.locationLabel), 'locationLabel')
      : own(shownPlace(record.location), 'location'),
    // Where the work is, in the owner's words, when the link says what to do there instead.
    present(record.buttonText) && record.url ? own(record.urlLabel, 'urlLabel') : undefined,
    own(record.number, 'number'),
    record.status !== undefined && PATENT_STATUSES[record.status] ? (
      <Words lang={ctx.uiLang}>{PATENT_STATUSES[record.status]}</Words>
    ) : null,
  ];
}

/** Anything else: each record a cell, side by side. */
function Stack({
  section,
  records,
  ctx,
}: {
  section: SectionOf<'evidence'>;
  records: readonly Evidence[];
  ctx: RenderContext;
}) {
  const { input } = ctx;
  return (
    <>
      {records.map((record) => {
        const title = record.title ?? undefined;
        const links = recordLinks(record, input);
        const quote =
          record.excerpt ?? (record.type === 'testimonial' ? record.statement : undefined);
        return (
          <article
            key={record.id}
            className="rg-cell rg-item"
            id={recordAnchor(section, record, input)}
            lang={record.lang}
            data-type={record.type}
            {...itemMark(input, 'evidence', record.id)}
          >
            <Line
              className="rg-meta rg-item__top"
              // A citation written whole stands for the venue and date (A4).
              parts={
                citesWhole(record)
                  ? []
                  : [
                      marked(input, record.venue, 'evidence', record.id, 'venue'),
                      <When key="w" record={record} ctx={ctx} />,
                    ]
              }
            />
            {title ? (
              <Heading level={ctx.itemLevel} className="rg-item__title">
                {/* By its longest word, the link's mark with the last. */}
                <Fit
                  text={record.url ? `${title}↗` : title}
                  marks={fieldMark(input, 'evidence', record.id, 'title')}
                >
                  {record.url ? <Out href={hrefFor(record.url, input)}>{title}</Out> : title}
                </Fit>
              </Heading>
            ) : null}
            {present(quote) ? (
              <blockquote className="rg-item__quote">
                <RichText
                  source={quote}
                  input={input}
                  field={fieldMark(
                    input,
                    'evidence',
                    record.id,
                    record.excerpt !== undefined ? 'excerpt' : 'statement',
                  )}
                />
              </blockquote>
            ) : null}
            {!present(quote) && present(record.statement) && title ? (
              <RichText
                source={record.statement}
                input={input}
                field={fieldMark(input, 'evidence', record.id, 'statement')}
              />
            ) : null}
            {!title && present(record.statement) ? (
              <RichText
                source={record.statement}
                className="rg-item__quote"
                input={input}
                field={fieldMark(input, 'evidence', record.id, 'statement')}
              />
            ) : null}
            {/* Whose words or figure it is, as a note's caption says. */}
            {record.source ? (
              <Line
                className="rg-meta"
                parts={[
                  present(record.source.name) ? (
                    <Mark key="n" input={input} at={['evidence', record.id, 'source', 'name']}>
                      <MaybeLink url={record.source.url} ctx={ctx}>
                        {record.source.name}
                      </MaybeLink>
                    </Mark>
                  ) : null,
                  marked(input, record.source.role, 'evidence', record.id, 'source', 'role'),
                  marked(
                    input,
                    record.source.organization,
                    'evidence',
                    record.id,
                    'source',
                    'organization',
                  ),
                ]}
              />
            ) : null}
            {present(record.abstract) ? (
              <RichText
                source={record.abstract}
                className="rg-item__desc"
                input={input}
                field={fieldMark(input, 'evidence', record.id, 'abstract')}
              />
            ) : null}
            {present(record.description) ? (
              <RichText
                source={record.description}
                className="rg-item__desc"
                input={input}
                field={fieldMark(input, 'evidence', record.id, 'description')}
              />
            ) : null}
            <Line className="rg-meta" parts={factsOf(record, ctx)} />
            {record.highlights?.length ? (
              <dl className="rg-item__figs">
                {record.highlights.map((highlight, index) => {
                  const at = ['evidence', record.id, 'highlights', index] as const;
                  return (
                    <div key={index} {...itemMark(input, ...at)}>
                      <dt {...(highlight.sub !== undefined ? fieldMark(input, ...at, 'sub') : {})}>
                        {highlight.sub}
                      </dt>
                      <dd className="rg-num" {...fieldMark(input, ...at, 'label')}>
                        {highlight.label}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            ) : null}
            <Chips
              items={[...(record.categories ?? []), ...(record.awards ?? [])]}
              input={input}
              at={(index) =>
                index < (record.categories?.length ?? 0)
                  ? ['evidence', record.id, 'categories', index]
                  : ['evidence', record.id, 'awards', index - (record.categories?.length ?? 0)]
              }
            />
            {present(record.citation) ? (
              <p className="rg-meta" {...fieldMark(input, 'evidence', record.id, 'citation')}>
                {record.citation}
              </p>
            ) : null}
            <Doi
              raw={record.doi}
              uiLang={ctx.uiLang}
              input={input}
              at={['evidence', record.id, 'doi']}
            />
            <Links links={links.filter((link) => !(title && link.text === 'Read'))} input={input} />
          </article>
        );
      })}
    </>
  );
}

export function EvidenceBody({ section, input, level }: Props) {
  const ctx = renderContext(input, section, level);
  const records = evidenceOf(section, input);
  switch (shapeOf(section, input)) {
    case 'facts':
      return <Facts section={section} records={records} ctx={ctx} />;
    case 'notes':
      return <Notes section={section} records={records} ctx={ctx} />;
    case 'table':
      return <Talks section={section} records={records} ctx={ctx} />;
    default:
      return <Stack section={section} records={records} ctx={ctx} />;
  }
}
