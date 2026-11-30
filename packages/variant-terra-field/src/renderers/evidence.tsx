import type { ReactNode } from 'react';
import type { Evidence } from '@portfolio/schema';
import {
  citesWhole,
  DateText,
  evidenceOf,
  formatFigure,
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
import { evidenceForm, said } from '../model';
import { fieldMark, itemMark, MarkedList, type MarkInput } from '@portfolio/kit';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import { Fields, Line, linkMarks, linkText, Links, marked, Out, Words, type Marks } from '../parts';

// Evidence, by type (brief §5.5): a run of figures is a ledger, each the
// record's own words with its figure at the end of the rule (never the
// hero-metric tile); testimonials are voices, the first set large;
// publications and patents are citation plates on paper; talks a ruled
// list; awards a row of field-coloured year seals; press pulled quotes;
// work elsewhere signposts; and a mix the ruled fallback.

type Props = SectionRendererProps<SectionOf<'evidence'>>;
type Part = {
  /** The section the records render in; none on a work's own page, where they take no anchor. */
  section?: SectionOf<'evidence'>;
  records: readonly Evidence[];
  ctx: RenderContext;
};

const anchorOf = (
  section: SectionOf<'evidence'> | undefined,
  record: Evidence,
  input: RenderContext['input'],
) => (section ? recordAnchor(section, record, input) : undefined);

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

/** Names as formatNames joins them, each its own field's in a preview render. */
function names(
  input: MarkInput,
  ctx: RenderContext,
  list: readonly string[],
  at: readonly AddressSegment[],
): ReactNode {
  return (
    <MarkedList
      key={String(at.at(-1))}
      input={input}
      ctx={ctx}
      names={list.map((name, index) => ({ text: name, at: [...at, index] }))}
    />
  );
}

/** A title, linked to the record's own address when it has one. */
function Title({
  record,
  ctx,
  className,
}: {
  record: Evidence;
  ctx: RenderContext;
  className: string;
}) {
  const title = record.title;
  if (!said(title)) return null;
  return (
    <Heading
      level={ctx.itemLevel}
      className={className}
      field={fieldMark(ctx.input, 'evidence', record.id, 'title')}
    >
      {record.url ? <Out href={hrefFor(record.url, ctx.input)}>{title}</Out> : title}
    </Heading>
  );
}

/** The figures: a ledger of ruled rows, the record's words, then its figure at the rule's end. */
function Ledger({ section, records, ctx }: Part) {
  const { input } = ctx;
  return (
    <dl className="tf-ledger">
      {records.map((record) => {
        const unit = record.metric?.unit;
        const leads =
          said(unit) &&
          said(record.statement) &&
          record.statement.toLowerCase().startsWith(unit.toLowerCase());
        return (
          <div
            key={record.id}
            id={anchorOf(section, record, input)}
            {...itemMark(input, 'evidence', record.id)}
            lang={record.lang}
          >
            <dt>
              {said(record.statement) ? (
                <RichText
                  source={record.statement}
                  field={fieldMark(input, 'evidence', record.id, 'statement')}
                  inline
                  input={input}
                />
              ) : (
                marked(input, record.title, 'evidence', record.id, 'title')
              )}
              {said(record.description) ? (
                <span
                  className="tf-ledger__note tf-compact tf-muted"
                  {...fieldMark(input, 'evidence', record.id, 'description')}
                >
                  {record.description}
                </span>
              ) : null}
            </dt>
            <dd className="tf-num">
              {formatFigure(record.metric!.value!, ctx)}
              {said(unit) && !leads ? <span className="tf-ledger__unit"> {unit}</span> : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Testimonials: voices, the first large, the others beside it. */
function Voices({ section, records, ctx }: Part) {
  const { input } = ctx;
  return (
    <div className="tf-voices" data-count={Math.min(records.length, 3)}>
      {records.map((record) => (
        <figure
          key={record.id}
          className="tf-voice"
          id={anchorOf(section, record, input)}
          {...itemMark(input, 'evidence', record.id)}
          lang={record.lang}
        >
          <blockquote>
            <RichText
              source={record.statement ?? record.title ?? ''}
              className="tf-quote"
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
            <figcaption className="tf-compact">
              <span
                className="tf-voice__who"
                {...fieldMark(input, 'evidence', record.id, 'source', 'name')}
              >
                <MaybeLink url={record.source.url} ctx={ctx}>
                  {record.source.name}
                </MaybeLink>
              </span>
              <Line
                className="tf-muted"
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
      ))}
    </div>
  );
}

/** Who and where: the record's own facts. A citation written whole stands for the authors. */
function factsOf(record: Evidence, ctx: RenderContext): ReactNode[] {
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
    own(record.number, 'number'),
    record.status !== undefined && PATENT_STATUSES[record.status] ? (
      <Words lang={ctx.uiLang}>{PATENT_STATUSES[record.status]}</Words>
    ) : null,
  ];
}

/** Publications and patents: citation plates on paper, each its venue and date, title, and reference. */
function Citations({ section, records, ctx }: Part) {
  const { input } = ctx;
  return (
    <div className="tf-cites" data-count={Math.min(records.length, 2)}>
      {records.map((record) => (
        <article
          key={record.id}
          className="tf-cite"
          id={anchorOf(section, record, input)}
          {...itemMark(input, 'evidence', record.id)}
          lang={record.lang}
        >
          <Line
            className="tf-label tf-kicker"
            parts={
              citesWhole(record)
                ? []
                : [
                    marked(input, record.venue, 'evidence', record.id, 'venue'),
                    <When key="w" record={record} ctx={ctx} />,
                  ]
            }
          />
          <Title record={record} ctx={ctx} className="tf-title tf-cite__title" />
          <Line className="tf-compact tf-second" parts={factsOf(record, ctx)} />
          {said(record.abstract) ? (
            <RichText
              source={record.abstract}
              field={fieldMark(input, 'evidence', record.id, 'abstract')}
              className="tf-compact"
              input={input}
            />
          ) : said(record.description) ? (
            <RichText
              source={record.description}
              field={fieldMark(input, 'evidence', record.id, 'description')}
              className="tf-compact"
              input={input}
            />
          ) : null}
          {said(record.citation) ? (
            <p
              className="tf-cite__ref tf-compact tf-muted"
              {...fieldMark(input, 'evidence', record.id, 'citation')}
            >
              {record.citation}
            </p>
          ) : null}
          {record.awards?.length ? (
            <p className="tf-compact tf-emph">
              <Fields
                input={input}
                blanks
                parts={record.awards.map((award, index) => [
                  award,
                  ['evidence', record.id, 'awards', index],
                ])}
              />
            </p>
          ) : null}
          <Links
            links={recordLinks(record, input).filter((link) => link.text !== 'Read')}
            input={input}
          />
        </article>
      ))}
    </div>
  );
}

/** Talks: a ruled list, each its date, title, where, and links. */
function Talks({ section, records, ctx }: Part) {
  const { input } = ctx;
  return (
    <ol className="tf-talks" role="list">
      {records.map((record) => (
        <li
          key={record.id}
          id={anchorOf(section, record, input)}
          {...itemMark(input, 'evidence', record.id)}
          lang={record.lang}
        >
          <p className="tf-talks__when tf-compact tf-num">
            <When record={record} ctx={ctx} />
          </p>
          <div className="tf-talks__main">
            <Heading
              level={ctx.itemLevel}
              className="tf-title"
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
            {said(record.description) ? (
              <RichText
                source={record.description}
                field={fieldMark(input, 'evidence', record.id, 'description')}
                className="tf-compact tf-second"
                input={input}
              />
            ) : null}
          </div>
          <Line
            className="tf-talks__where tf-compact"
            parts={[
              marked(input, record.venue, 'evidence', record.id, 'venue'),
              marked(input, shownPlace(record.location), 'evidence', record.id, 'location'),
              record.format !== undefined && TALK_FORMATS[record.format] ? (
                <Words lang={ctx.uiLang}>{TALK_FORMATS[record.format]}</Words>
              ) : null,
            ]}
          />
          <Links
            className="tf-links tf-talks__links"
            links={recordLinks(record, input)}
            input={input}
          />
        </li>
      ))}
    </ol>
  );
}

/** Awards: each a year seal on the field's ground beside its title and who gave it. */
function YearSeals({ section, records, ctx }: Part) {
  const { input } = ctx;
  return (
    <ul className="tf-awards" role="list">
      {records.map((record) => (
        <li
          key={record.id}
          className="tf-award"
          id={anchorOf(section, record, input)}
          {...itemMark(input, 'evidence', record.id)}
          lang={record.lang}
        >
          <p className="tf-award__seal tf-title tf-num" aria-hidden="true">
            {String(record.receivedAt).slice(0, 4)}
          </p>
          <div className="tf-award__text">
            <p className="tf-sr">
              <When record={record} ctx={ctx} />
            </p>
            <Title record={record} ctx={ctx} className="tf-title" />
            <Line
              className="tf-compact tf-second"
              parts={[marked(input, record.organization, 'evidence', record.id, 'organization')]}
            />
            {said(record.description) ? (
              <RichText
                source={record.description}
                field={fieldMark(input, 'evidence', record.id, 'description')}
                className="tf-compact"
                input={input}
              />
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Press: the excerpt pulled, captioned with where and when it ran. */
function PullQuotes({ section, records, ctx }: Part) {
  const { input } = ctx;
  return (
    <div className="tf-press" data-count={Math.min(records.length, 2)}>
      {records.map((record) => (
        <figure
          key={record.id}
          className="tf-pull"
          id={anchorOf(section, record, input)}
          {...itemMark(input, 'evidence', record.id)}
          lang={record.lang}
        >
          {said(record.excerpt) ? (
            <blockquote>
              <RichText
                source={record.excerpt}
                field={fieldMark(input, 'evidence', record.id, 'excerpt')}
                className="tf-quote"
                input={input}
              />
            </blockquote>
          ) : null}
          <figcaption className="tf-compact">
            <Title record={record} ctx={ctx} className="tf-title tf-pull__title" />
            <Line
              className="tf-muted"
              parts={[
                marked(input, record.publication, 'evidence', record.id, 'publication'),
                marked(input, record.author, 'evidence', record.id, 'author'),
                <When key="w" record={record} ctx={ctx} />,
              ]}
            />
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

/** Work elsewhere: signposts, each its place, what it holds, and the way there. */
function Signposts({ section, records, ctx }: Part) {
  const { input } = ctx;
  return (
    <ul className="tf-places" role="list">
      {records.map((record) => {
        const links = recordLinks(record, input);
        return (
          <li
            key={record.id}
            className="tf-place"
            id={anchorOf(section, record, input)}
            {...itemMark(input, 'evidence', record.id)}
            lang={record.lang}
          >
            <Line
              className="tf-label tf-kicker"
              parts={[
                marked(
                  input,
                  shownPlace(record.locationLabel),
                  'evidence',
                  record.id,
                  'locationLabel',
                ),
                ...(record.categories ?? []).map((category, index) =>
                  marked(input, category, 'evidence', record.id, 'categories', index),
                ),
              ]}
            />
            <Title record={record} ctx={ctx} className="tf-title" />
            {said(record.description) ? (
              <RichText
                source={record.description}
                field={fieldMark(input, 'evidence', record.id, 'description')}
                className="tf-compact tf-second"
                input={input}
              />
            ) : said(record.statement) ? (
              <RichText
                source={record.statement}
                field={fieldMark(input, 'evidence', record.id, 'statement')}
                className="tf-compact tf-second"
                input={input}
              />
            ) : null}
            {record.highlights?.length ? (
              <dl className="tf-place__figs tf-compact">
                {record.highlights.map((highlight, index) => {
                  const at = ['evidence', record.id, 'highlights', index] as const;
                  return (
                    <div key={index} {...itemMark(input, ...at)}>
                      <dt
                        className="tf-muted"
                        {...(highlight.sub !== undefined ? fieldMark(input, ...at, 'sub') : {})}
                      >
                        {highlight.sub}
                      </dt>
                      <dd className="tf-num" {...fieldMark(input, ...at, 'label')}>
                        {highlight.label}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            ) : null}
            <Links
              links={links.filter((link) => !(record.title && link.text === 'Read'))}
              input={input}
            />
          </li>
        );
      })}
    </ul>
  );
}

/** Anything else: one ruled list, every record its date, title, words, and links. */
function Ruled({ section, records, ctx }: Part) {
  const { input } = ctx;
  return (
    <ul className="tf-rows" role="list">
      {records.map((record) => {
        const quote =
          record.excerpt ?? (record.type === 'testimonial' ? record.statement : undefined);
        return (
          <li
            key={record.id}
            id={anchorOf(section, record, input)}
            {...itemMark(input, 'evidence', record.id)}
            lang={record.lang}
            data-type={record.type}
          >
            <p className="tf-rows__when tf-compact tf-num">
              <When record={record} ctx={ctx} />
            </p>
            <div className="tf-rows__main">
              <Title record={record} ctx={ctx} className="tf-title" />
              {record.type === 'metric' && record.metric?.value !== undefined ? (
                <p className="tf-title tf-num">
                  {formatFigure(record.metric.value, ctx)}
                  {said(record.metric.unit) ? ` ${record.metric.unit}` : null}
                </p>
              ) : null}
              {said(quote) ? (
                <blockquote>
                  <RichText
                    source={quote}
                    className="tf-quote"
                    input={input}
                    field={fieldMark(
                      input,
                      'evidence',
                      record.id,
                      record.excerpt !== undefined ? 'excerpt' : 'statement',
                    )}
                  />
                </blockquote>
              ) : said(record.statement) ? (
                <RichText
                  source={record.statement}
                  field={fieldMark(input, 'evidence', record.id, 'statement')}
                  input={input}
                />
              ) : null}
              {said(record.description) ? (
                <RichText
                  source={record.description}
                  field={fieldMark(input, 'evidence', record.id, 'description')}
                  className="tf-compact tf-second"
                  input={input}
                />
              ) : null}
              <Line
                className="tf-compact tf-muted"
                parts={[
                  ...factsOf(record, ctx),
                  marked(input, record.source?.name, 'evidence', record.id, 'source', 'name'),
                ]}
              />
              <Links
                links={recordLinks(record, input).filter(
                  (link) => !(record.title && link.text === 'Read'),
                )}
                input={input}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function EvidenceBody({ section, input, level }: Props) {
  const ctx = renderContext(input, section, level);
  return <Records part={{ section, records: evidenceOf(section, input), ctx }} />;
}

/**
 * A work's cited records on its own page, in the order it cites them: each
 * run of one type in that type's own form, as home sets them (the award's
 * year seal, a voice, a citation plate, a ledger row), none taking an
 * anchor, since their sections on home hold those.
 */
export function CitedRecords({
  records,
  ctx,
}: {
  records: readonly Evidence[];
  ctx: RenderContext;
}) {
  const runs: Evidence[][] = [];
  for (const record of records) {
    const last = runs.at(-1);
    if (last && evidenceForm([...last, record]) === evidenceForm([record])) last.push(record);
    else runs.push([record]);
  }
  return (
    <div className="tf-cited">
      {runs.map((run) => (
        <Records key={run[0]!.id} part={{ records: run, ctx }} />
      ))}
    </div>
  );
}

function Records({ part }: { part: Part }) {
  switch (evidenceForm(part.records)) {
    case 'ledger':
      return <Ledger {...part} />;
    case 'voices':
      return <Voices {...part} />;
    case 'citations':
      return <Citations {...part} />;
    case 'talks':
      return <Talks {...part} />;
    case 'year-seals':
      return <YearSeals {...part} />;
    case 'pull-quotes':
      return <PullQuotes {...part} />;
    case 'signposts':
      return <Signposts {...part} />;
    default:
      return <Ruled {...part} />;
  }
}
