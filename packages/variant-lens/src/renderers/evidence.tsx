import { derivedMark, fieldMark, itemMark } from '@portfolio/kit';
import type { Evidence } from '@portfolio/schema';
import {
  citesWhole,
  DateText,
  evidenceOf,
  formatFigure,
  hrefFor,
  LabeledDate,
  MaybeLink,
  MediaFigure,
  placedMedia,
  present,
  recordAnchor,
  renderContext,
  RichText,
  shownPlace,
  Ui,
  type RenderContext,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import { evidenceFits } from '../lens';
import { lengthy, longWorded } from '../long-words';
import {
  asWritten,
  Facts,
  ItemTitle,
  labelled,
  LinkRow,
  linksAt,
  Listed,
  Points,
  recordContext,
  said,
  SectionHead,
  shown,
  type SetText,
} from '../parts';
import { wholeWords } from '../whole';
import { Card, placesFor } from './card';

const TALK_FORMATS = {
  keynote: 'Keynote',
  workshop: 'Workshop',
  panel: 'Panel',
  lightning: 'Lightning talk',
  session: 'Session',
  interview: 'Interview',
} as const;

const PATENT_STATUSES = { granted: 'Granted', pending: 'Pending', expired: 'Expired' } as const;

/** A DOI without a `doi:` or resolver prefix, and its doi.org address, each part encoded. */
function doiOf(raw: string): { readonly text: string; readonly url: string } | undefined {
  const text = raw.trim().replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, '');
  if (!present(text)) return undefined;
  return { text, url: `https://doi.org/${text.split('/').map(encodeURIComponent).join('/')}` };
}

/** The source by the owner's name for it, then its role and organization, as facts. */
const sourceFacts = ({ id, source }: Evidence, ctx: RenderContext) => [
  source !== undefined && {
    node: (
      <MaybeLink url={source.url} ctx={ctx}>
        {source.name}
      </MaybeLink>
    ),
    marks: fieldMark(ctx.input, 'evidence', id, 'source', 'name'),
  },
  said(ctx.input, source?.role, 'evidence', id, 'source', 'role'),
  said(ctx.input, source?.organization, 'evidence', id, 'source', 'organization'),
];

const asOfFact = ({ asOf }: Evidence, ctx: RenderContext) =>
  asOf !== undefined && shown(<LabeledDate label="As of" raw={asOf} ctx={ctx} />);

/** A testimonial: the words, then who said them, with their role, organization, and portrait. */
function Testimonial({ entry, ctx }: { readonly entry: Evidence; readonly ctx: RenderContext }) {
  const { input } = ctx;
  const avatar = placedMedia(entry.source?.avatar, ctx);
  const url = entry.source?.url;
  return (
    <figure className="pf-quote">
      <blockquote cite={url !== undefined ? hrefFor(url, input) : undefined} data-type-role="quote">
        {present(entry.statement) ? (
          <RichText
            source={entry.statement}
            input={input}
            field={fieldMark(input, 'evidence', entry.id, 'statement')}
          />
        ) : null}
      </blockquote>
      <figcaption>
        {avatar ? (
          <MediaFigure placed={avatar} ctx={ctx} className="pf-avatar" sizes="3rem" inline />
        ) : null}
        <Facts facts={[...sourceFacts(entry, ctx), asOfFact(entry, ctx)]} />
      </figcaption>
    </figure>
  );
}

/** A figure on its own line: its number, and its unit with no break before it. */
function Figure({
  metric,
  ctx,
  set,
}: {
  readonly metric: Evidence['metric'];
  readonly ctx: RenderContext;
  readonly set: SetText;
}) {
  if (metric?.value === undefined) return null;
  return (
    <p className="pf-metric">
      <data className="pf-metric__value" value={metric.value}>
        {set(formatFigure(metric.value, ctx))}
      </data>
      {present(metric.unit) ? (
        <>
          {'\u00a0'}
          <span className="pf-metric__unit">{set(metric.unit)}</span>
        </>
      ) : null}
    </p>
  );
}

/** People, as the content's language lists them. */
function People({
  names,
  field,
  entry,
  ctx,
  set,
}: {
  readonly names: readonly string[] | undefined;
  readonly field: 'authors' | 'inventors';
  readonly entry: Evidence;
  readonly ctx: RenderContext;
  readonly set: SetText;
}) {
  if (!names?.length) return null;
  return (
    <p className="pf-authors" data-field={field === 'inventors' ? field : undefined}>
      <Listed ctx={ctx} items={names} at={['evidence', entry.id, field]} set={set} />
    </p>
  );
}

/** Any other evidence: its title, figure, words, and every fact the owner gave about it. */
function Details({
  entry,
  ctx,
  set,
}: {
  readonly entry: Evidence;
  readonly ctx: RenderContext;
  readonly set: SetText;
}) {
  const { input } = ctx;
  const at = ['evidence', entry.id] as const;
  const own = (key: keyof Evidence) => fieldMark(input, ...at, key);
  const fact = (key: keyof Evidence, text: string | undefined) => said(input, text, ...at, key);
  const dated = (field: 'publishedAt' | 'presentedAt' | 'receivedAt' | 'filedAt' | 'grantedAt') => {
    const raw = entry[field];
    return raw !== undefined && shown(<DateText raw={raw} ctx={ctx} field={field} />);
  };
  const doi = entry.doi !== undefined ? doiOf(entry.doi) : undefined;
  const action = (['buttonText', 'urlLabel'] as const).find((key) => present(entry[key]));
  const titled = present(entry.title);
  // A citation written whole stands for the authors, venue, and date.
  const whole = citesWhole(entry);
  return (
    <>
      <ItemTitle text={entry.title} at={[...at, 'title']} url={entry.url} ctx={ctx} set={set} />
      <Figure metric={entry.metric} ctx={ctx} set={set} />
      {present(entry.statement) ? (
        <RichText
          source={entry.statement}
          className="pf-statement"
          input={input}
          field={own('statement')}
        />
      ) : null}
      {whole ? null : (
        <People names={entry.authors} field="authors" entry={entry} ctx={ctx} set={set} />
      )}
      <People names={entry.inventors} field="inventors" entry={entry} ctx={ctx} set={set} />
      <Facts
        facts={[
          entry.format !== undefined && shown(<Ui ctx={ctx}>{TALK_FORMATS[entry.format]}</Ui>),
          ...sourceFacts(entry, ctx),
          !whole && fact('venue', entry.venue),
          fact('publication', entry.publication),
          fact('author', entry.author),
          fact('organization', entry.organization),
          fact('assignee', entry.assignee),
          fact('location', shownPlace(entry.location)),
          fact('locationLabel', shownPlace(entry.locationLabel)),
          fact('number', entry.number),
          entry.status !== undefined && shown(<Ui ctx={ctx}>{PATENT_STATUSES[entry.status]}</Ui>),
          !whole && dated('publishedAt'),
          dated('presentedAt'),
          dated('receivedAt'),
          dated('filedAt'),
          dated('grantedAt'),
          asOfFact(entry, ctx),
          labelled(ctx, entry.categories, 'categories', ...at),
        ]}
      />
      {present(entry.abstract) ? (
        <RichText
          source={entry.abstract}
          className="pf-abstract"
          input={input}
          field={own('abstract')}
        />
      ) : null}
      {present(entry.excerpt) ? (
        <blockquote className="pf-excerpt">
          <RichText source={entry.excerpt} input={input} field={own('excerpt')} />
        </blockquote>
      ) : null}
      {present(entry.description) ? (
        <RichText source={entry.description} input={input} field={own('description')} />
      ) : null}
      {present(entry.citation) ? (
        <p className="pf-citation" {...own('citation')}>
          {set(entry.citation)}
        </p>
      ) : null}
      <Points input={input} items={entry.awards} at={[...at, 'awards']} />
      {entry.highlights?.length ? (
        <dl className="pf-stats pf-facts" data-count={entry.highlights.length}>
          {entry.highlights.map(({ sub, label }, index) => (
            <div key={index} className="pf-stat" {...itemMark(input, ...at, 'highlights', index)}>
              <dt {...fieldMark(input, ...at, 'highlights', index, 'sub')}>{set(sub)}</dt>
              <dd
                className="pf-stat__value"
                {...fieldMark(input, ...at, 'highlights', index, 'label')}
              >
                {set(label)}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {doi ? (
        <p className="pf-doi">
          <a href={doi.url} {...derivedMark(input, ...at, 'doi')}>
            {set(doi.text)}
          </a>
        </p>
      ) : null}
      {action !== undefined && entry.url !== undefined ? (
        <p className="pf-external-link">
          <a className="pf-action" href={hrefFor(entry.url, input)} {...own(action)}>
            {set(entry[action]!)}
          </a>
          {action === 'buttonText' && present(entry.urlLabel) ? (
            <>
              {' '}
              <span className="pf-url" {...own('urlLabel')}>
                {set(entry.urlLabel)}
              </span>
            </>
          ) : null}
        </p>
      ) : null}
      <LinkRow
        fields={[
          ['pdfUrl', entry.pdfUrl],
          ['slidesUrl', entry.slidesUrl],
          ['videoUrl', entry.videoUrl],
          // With no title and no action to link, the record's address joins its links.
          ['url', titled || action !== undefined ? undefined : entry.url],
        ]}
        links={linksAt(input, entry.links, ...at, 'links')}
        ctx={ctx}
      />
    </>
  );
}

/** One piece of evidence, as a list item: in a card of the grid, or under what cites it. */
export function EvidenceItem({
  entry,
  ctx: around,
  anchor,
  whole = true,
}: {
  readonly entry: Evidence;
  readonly ctx: RenderContext;
  readonly anchor?: string | undefined;
  /** Whether its short hyphenated words keep to one line. */
  readonly whole?: boolean;
}) {
  const ctx = recordContext(around, entry);
  const set = whole && entry.type !== 'metric' ? wholeWords : asWritten;
  return (
    <li
      id={anchor}
      className="pf-item"
      data-evidence-type={entry.type}
      data-metric={entry.metric?.key}
      data-icon={entry.iconName}
      lang={entry.lang}
      {...itemMark(ctx.input, 'evidence', entry.id)}
    >
      {entry.type === 'testimonial' ? (
        <Testimonial entry={entry} ctx={ctx} />
      ) : (
        <Details entry={entry} ctx={ctx} set={set} />
      )}
    </li>
  );
}

/** The evidence a work or an item cites, under its heading. */
export function Cited({
  entries,
  ctx,
  whole,
}: {
  readonly entries: readonly Evidence[];
  readonly ctx: RenderContext;
  readonly whole?: boolean;
}) {
  return entries.length > 0 ? (
    <ul className="pf-evidence" role="list">
      {entries.map((entry) => (
        <EvidenceItem key={entry.id} entry={entry} ctx={ctx} whole={whole} />
      ))}
    </ul>
  ) : null;
}

/** The letters of the longest figure given as words that is set as the numbers are, such as "1 trillion+". */
const SHORT_FIGURE = 11;

/** Whether an entry is such a figure. */
const inWords = (entry: Evidence): boolean =>
  entry.type === 'metric' && present(entry.title) && entry.title.length <= SHORT_FIGURE;

/** The most figures a wide window sets in one row. */
const FIGURES = 4;

/** A run of the grid: each piece of evidence a card. */
export function EvidenceRun({
  section,
  input,
  level,
}: SectionRendererProps<SectionOf<'evidence'>>) {
  const ctx = renderContext(input, section, level);
  const entries = evidenceOf(section, input);
  // With a figure given as a word or two among them, a run's figures share one size.
  const worded = entries.some(inWords);
  const places = placesFor(
    entries,
    (index) => entries[index],
    (index) => longWorded(entries[index]!) || inWords(entries[index]!),
  );
  const row = worded && entries.length <= FIGURES && entries.every(({ type }) => type === 'metric');
  return (
    <>
      <SectionHead section={section} ctx={ctx} />
      <ol className="lens-set__list" role="list" data-figures={row ? 'row' : undefined}>
        {entries.map((entry, index) => (
          <Card
            key={entry.id}
            fits={evidenceFits(entry)}
            wide={entry.type === 'testimonial' || lengthy(entry) || (longWorded(entry) && 'word')}
            place={places[index]}
            figure={
              worded && entry.type === 'metric' ? (inWords(entry) ? 'words' : 'number') : undefined
            }
            uiLang={ctx.uiLang}
          >
            <EvidenceItem entry={entry} ctx={ctx} anchor={recordAnchor(section, entry, input)} />
          </Card>
        ))}
      </ol>
    </>
  );
}
