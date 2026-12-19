import { Fragment, type ReactNode } from 'react';
import type { Evidence, Work } from '@portfolio/schema';
import { fieldMark, itemMark, Mark } from '@portfolio/kit';
import { formatFigure, frameAttributes, present, renderContext } from '@portfolio/kit/sections';
import type { BookRecord, Group } from './model/book';
import { listed } from './model/book';
import {
  Fields,
  idOf,
  joined,
  Listed,
  listParts,
  Md,
  Out,
  plain,
  Prose,
  When,
  type At,
  type Input,
} from './text';

/** A link as Links lists it: its address, its words, and where it's written. */
type LinkRow = readonly [url: string | undefined, label: ReactNode, at?: At, labelled?: boolean];

/** A work's or a record's own links, by the labels the owner gave them, each at its place. */
const ownLinks = (
  links: readonly { url: string; label?: string; platform?: string }[] | undefined,
  at: At,
): LinkRow[] =>
  (links ?? []).map(
    (link, index) =>
      [
        link.url,
        link.label ?? link.platform ?? 'Link',
        [...at, index],
        link.label !== undefined,
      ] as const,
  );

/** A field's text in its Mark, in a preview render: a Meta part. */
const marked = (input: Input, text: string | undefined, at: At, derived = false) =>
  present(text) ? (
    <Mark key={at.join('.')} input={input} at={at} derived={derived}>
      {text}
    </Mark>
  ) : null;

// One entry renderer for each kind of record a group page holds: an essay,
// an episode, any other work, a testimonial with hanging quotation marks, a
// metric as a figure inside its sentence, a talk, a paper, an award, a
// patent, press, and anything else by its title and words.

type Level = 2 | 3 | 4;
const H = ({
  level,
  children,
  className,
  id,
}: {
  level: Level;
  children: ReactNode;
  className: string;
  id?: string;
}) => {
  const Tag = `h${level}` as const;
  return (
    <Tag className={className} id={id} data-type-role="title">
      {children}
    </Tag>
  );
};

const cap = (text: string) => (text ? text[0]!.toUpperCase() + text.slice(1) : text);
const lower = (text: string) => (text ? text[0]!.toLowerCase() + text.slice(1) : text);

function Meta({ parts, separator }: { parts: readonly ReactNode[]; separator?: string }) {
  const line = joined(parts, separator);
  return line.length === 0 ? null : (
    <p className="it__meta" data-type-role="body-compact">
      {line}
    </p>
  );
}

const minutes = (n: number) => `${n} min`;

/** Whether a field repeats its group's own name: "Incident History" in Incident History, "essay" in Essays. */
const repeats = (field: string | undefined, group: string | undefined) => {
  const base = (text: string) => text.trim().toLowerCase().replace(/s$/, '');
  return field !== undefined && group !== undefined && base(field) === base(group);
};

function WorkEntry({
  work,
  input,
  level,
  group,
}: {
  work: Work;
  input: Input;
  level: Level;
  group?: string;
}) {
  const url = work.url ?? work.links?.[0]?.url ?? work.audioUrl ?? work.videoUrl;
  const at = (...rest: (string | number)[]): At => ['works', work.id, ...rest];
  const title = (
    <H level={level} className="it__t">
      <Out url={url} input={input} at={at('title')}>
        {work.title}
      </Out>
    </H>
  );
  const item = itemMark(input, ...at());
  const summaryKey = work.summary !== undefined ? 'summary' : 'description';
  if (work.medium === 'writing' || work.medium === 'research') {
    return (
      <li className="it it--essay" id={idOf(input, work.id)} {...item}>
        {title}
        <Meta
          parts={[
            marked(input, work.publication, at('publication')),
            marked(input, work.role, at('role')),
            work.publishedAt ? <When key="d" raw={work.publishedAt} input={input} /> : null,
            work.readingTimeMinutes ? (
              <span key="r" className="ch-nobreak">
                {work.readingTimeMinutes}-minute read
              </span>
            ) : null,
          ]}
        />
        {present(work.excerpt) ? (
          <Md
            source={work.excerpt}
            input={input}
            className="it__quote"
            role="body"
            field={fieldMark(input, ...at('excerpt'))}
          />
        ) : null}
        <Prose
          source={work.summary}
          input={input}
          className="it__text"
          role="body-compact"
          field={fieldMark(input, ...at('summary'))}
        />
        {work.description !== work.summary ? (
          <Prose
            source={work.description}
            input={input}
            className="it__text"
            role="body-compact"
            field={fieldMark(input, ...at('description'))}
          />
        ) : null}
        <MadeWith work={work} input={input} />
        <Tags work={work} group={group} input={input} />
        <Links input={input} links={ownLinks(work.links, at('links'))} />
      </li>
    );
  }
  if (work.medium === 'audio-video') {
    return (
      <li className="it it--episode" id={idOf(input, work.id)} {...item}>
        <p className="it__num" data-type-role="numeric">
          {work.number ? `No. ${work.number}` : ''}
        </p>
        <div>
          {title}
          <Meta
            parts={[
              work.publishedAt ? <When key="d" raw={work.publishedAt} input={input} /> : null,
              work.durationMinutes ? (
                <span key="m" className="ch-nobreak">
                  {minutes(work.durationMinutes)}
                </span>
              ) : null,
              work.guests?.length ? (
                input.marks ? (
                  <Fragment key="g">
                    {'with '}
                    <Listed input={input} parts={listParts(work.guests, at('guests'))} />
                  </Fragment>
                ) : (
                  `with ${listed(work.guests)}`
                )
              ) : null,
              repeats(work.series, group) ? null : marked(input, work.series, at('series')),
            ]}
          />
          <Prose
            source={work.description ?? work.summary}
            input={input}
            className="it__text"
            role="body-compact"
            field={fieldMark(
              input,
              ...at(work.description !== undefined ? 'description' : 'summary'),
            )}
          />
          <Prose
            source={work.showNotes}
            input={input}
            className="it__text"
            role="body-compact"
            field={fieldMark(input, ...at('showNotes'))}
          />
          <Tags work={work} group={group} input={input} />
          <Links input={input} links={ownLinks(work.links, at('links'))} />
        </div>
      </li>
    );
  }
  return (
    <li className="it it--work" id={idOf(input, work.id)} {...item}>
      {title}
      <Meta
        parts={[
          marked(input, work.artist, at('artist')),
          marked(input, work.role, at('role')),
          marked(input, work.organization, at('organization')),
        ]}
      />
      <Prose
        source={work.summary ?? work.description}
        input={input}
        className="it__text"
        role="body-compact"
        field={fieldMark(input, ...at(summaryKey))}
      />
      <MadeWith work={work} input={input} />
      <Tags work={work} group={group} input={input} />
      <Links input={input} links={ownLinks(work.links, at('links'))} />
    </li>
  );
}

/** A work's tools, as the plates' fact sheets name them: "Made with a and b". Never a role. */
function MadeWith({ work, input }: { work: Work; input: Input }) {
  return work.tools?.length ? (
    <p className="it__meta" data-type-role="body-compact">
      {'Made with '}
      <Listed input={input} parts={listParts(work.tools, ['works', work.id, 'tools'])} />.
    </p>
  ) : null;
}

/**
 * metricParts()'s words in a preview render: the unit it opens with, then the statement and the
 * description, lowered (derived), and the source's name, each in its Mark. In a public render, the
 * very string.
 */
export function MetricWords({
  evidence,
  input,
  rest,
}: {
  evidence: Evidence;
  input: Input;
  rest: string;
}) {
  if (!input.marks) return <>{rest}</>;
  const at = (...more: string[]): At => ['evidence', evidence.id, ...more];
  const key = evidence.statement !== undefined ? 'statement' : 'title';
  const statement = plain(evidence.statement ?? evidence.title).replace(/\.$/, '');
  const description = evidence.description
    ? lower(plain(evidence.description).replace(/\.$/, ''))
    : '';
  const opens = rest.startsWith(lower(statement)) ? '' : rest.slice(0, rest.indexOf(',\u00a0'));
  const parts: ReactNode[] = [
    ...(statement
      ? [
          <Mark key="s" input={input} at={at(key)} derived>
            {lower(statement)}
          </Mark>,
        ]
      : []),
    ...(description
      ? [
          <Mark key="d" input={input} at={at('description')} derived>
            {description}
          </Mark>,
        ]
      : []),
    ...(evidence.source?.name
      ? [
          <Fragment key="p">
            {'per '}
            <Mark input={input} at={at('source', 'name')}>
              {evidence.source.name}
            </Mark>
          </Fragment>,
        ]
      : []),
  ];
  return (
    <>
      {opens ? `${opens},\u00a0` : null}
      {joined(parts)}
    </>
  );
}

/**
 * A metric as a figure inside its own sentence: "47 essays published". The number alone hangs
 * (P1-10): a unit the statement doesn't open opens the words instead, bound to them, so a metric
 * of 1,200 "ships" stated "Built" reads "1,200 | ships, built", never outgrowing its column.
 */
export function metricParts(evidence: Evidence, input: Input) {
  const ctx = renderContext(input, { id: evidence.id }, 2);
  const value = evidence.metric?.value;
  let unit = evidence.metric?.unit ?? '';
  const statement = plain(evidence.statement ?? evidence.title).replace(/\.$/, '');
  const first = statement.split(/\s+/)[0]?.toLowerCase() ?? '';
  const u = unit.toLowerCase();
  if (u && (first === u || first === `${u}s` || `${first}s` === u)) unit = '';
  const figure = value === undefined ? '' : formatFigure(value, ctx);
  const words = [
    lower(statement),
    evidence.description ? lower(plain(evidence.description).replace(/\.$/, '')) : '',
    evidence.source?.name ? `per ${evidence.source.name}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  const opens = figure && unit ? unit.replace(/ /g, '\u00a0') : '';
  const rest = opens && words ? `${opens},\u00a0${words}` : opens || words;
  return { figure, rest };
}

function EvidenceEntry({
  evidence: e,
  input,
  level,
}: {
  evidence: Evidence;
  input: Input;
  level: Level;
}) {
  const id = idOf(input, e.id);
  const at = (...rest: (string | number)[]): At => ['evidence', e.id, ...rest];
  const item = itemMark(input, ...at());
  const title = (text: string | undefined, url?: string, field?: At, derived = false) =>
    present(text) ? (
      <H level={level} className="it__t">
        {derived && field ? (
          <Out url={url} input={input}>
            <Mark input={input} at={field} derived>
              {text}
            </Mark>
          </Out>
        ) : (
          <Out url={url} input={input} at={field}>
            {text}
          </Out>
        )}
      </H>
    ) : null;
  switch (e.type) {
    case 'testimonial':
      return (
        <li className="it it--praise" id={id} {...item}>
          <figure>
            <blockquote className="it__praise" data-type-role="quote">
              <Md source={e.statement} input={input} field={fieldMark(input, ...at('statement'))} />
            </blockquote>
            <figcaption data-type-role="body-compact">
              <span className="it__who" {...fieldMark(input, ...at('source', 'name'))}>
                {e.source?.name}
              </span>
              {e.source?.role || e.source?.organization ? (
                input.marks ? (
                  <>
                    {', '}
                    <Fields
                      input={input}
                      parts={[
                        [e.source?.role, at('source', 'role')],
                        [e.source?.organization, at('source', 'organization')],
                      ]}
                      blanks
                    />
                  </>
                ) : (
                  `, ${[e.source?.role, e.source?.organization].filter(Boolean).join(', ')}`
                )
              ) : null}
            </figcaption>
          </figure>
        </li>
      );
    case 'metric': {
      const { figure, rest } = metricParts(e, input);
      return (
        <li className="it it--figure" id={id} {...item}>
          <p>
            <span className="it__fig" data-type-role="display">
              {figure}
            </span>{' '}
            <span className="it__figtext" data-type-role="body">
              <MetricWords evidence={e} input={input} rest={rest} />.
            </span>
          </p>
        </li>
      );
    }
    case 'talk':
      return (
        <li className="it it--talk" id={id} {...item}>
          {title(e.title, e.url, at('title'))}
          <Meta
            parts={[
              e.format ? cap(e.format) : null,
              marked(input, e.venue, at('venue')),
              marked(input, e.location, at('location')),
              e.presentedAt ? <When key="d" raw={e.presentedAt} input={input} /> : null,
            ]}
          />
          <Prose
            source={e.description}
            input={input}
            className="it__text"
            role="body-compact"
            field={fieldMark(input, ...at('description'))}
          />
          <Prose
            source={e.abstract}
            input={input}
            className="it__text"
            role="body-compact"
            field={fieldMark(input, ...at('abstract'))}
          />
          <Links
            input={input}
            links={[
              [e.slidesUrl, 'Slides'],
              [e.videoUrl, 'Video'],
              ...ownLinks(e.links, at('links')),
            ]}
          />
        </li>
      );
    case 'publication':
      return (
        <li className="it it--article" id={id} {...item}>
          {title(e.title, e.url, at('title'))}
          <Meta
            separator=". "
            parts={[
              e.authors?.length ? (
                input.marks ? (
                  <Fragment key="a">
                    <Listed input={input} parts={listParts(e.authors, at('authors'))} />
                  </Fragment>
                ) : (
                  listed(e.authors)
                )
              ) : null,
              e.venue ? (
                <i key="v" {...fieldMark(input, ...at('venue'))}>
                  {e.venue}
                </i>
              ) : null,
              e.publishedAt ? <When key="d" raw={e.publishedAt} input={input} /> : null,
            ]}
          />
          <Prose
            source={e.abstract ?? e.description}
            input={input}
            className="it__text"
            role="body-compact"
            field={fieldMark(input, ...at(e.abstract !== undefined ? 'abstract' : 'description'))}
          />
          {present(e.citation) ? (
            <p
              className="it__cite"
              data-type-role="caption"
              {...fieldMark(input, ...at('citation'))}
            >
              {e.citation}
            </p>
          ) : null}
          <Links
            input={input}
            note={
              e.awards?.length ? (
                input.marks ? (
                  <Listed input={input} parts={listParts(e.awards, at('awards'))} />
                ) : (
                  listed(e.awards)
                )
              ) : undefined
            }
            links={[
              [e.pdfUrl, 'PDF'],
              [
                e.doi ? `https://doi.org/${e.doi}` : undefined,
                e.doi ? (
                  input.marks ? (
                    <>
                      {'doi:'}
                      <Mark input={input} at={at('doi')}>
                        {e.doi}
                      </Mark>
                    </>
                  ) : (
                    `doi:${e.doi}`
                  )
                ) : (
                  ''
                ),
              ],
            ]}
          />
        </li>
      );
    case 'patent':
      return (
        <li className="it it--patent" id={id} {...item}>
          {title(
            e.title ? cap(e.title) : undefined,
            e.url,
            at('title'),
            e.title !== cap(e.title ?? ''),
          )}
          <Meta
            parts={[
              e.number ? (
                <span key="n" className="ch-nobreak" {...fieldMark(input, ...at('number'))}>
                  {e.number}
                </span>
              ) : null,
              e.status ? (
                <span key="s">
                  {cap(e.status)}
                  {e.grantedAt ? ' ' : null}
                  {e.grantedAt ? <When raw={e.grantedAt} input={input} /> : null}
                </span>
              ) : null,
              e.filedAt ? (
                <span key="f">
                  filed <When raw={e.filedAt} input={input} />
                </span>
              ) : null,
            ]}
          />
          <p className="it__text" data-type-role="body-compact">
            {input.marks ? (
              <>
                <Mark input={input} at={at('description')}>
                  {e.description}
                </Mark>
                {e.inventors?.length ? (
                  <>
                    {`${e.description ? ' ' : ''}Inventors `}
                    <Listed input={input} parts={listParts(e.inventors, at('inventors'))} />
                    {e.assignee ? (
                      <>
                        {', assigned to '}
                        <Mark input={input} at={at('assignee')}>
                          {e.assignee}
                        </Mark>
                      </>
                    ) : null}
                    {'.'}
                  </>
                ) : null}
              </>
            ) : (
              <>
                {e.description}
                {e.inventors?.length
                  ? `${e.description ? ' ' : ''}Inventors ${listed(e.inventors)}${e.assignee ? `, assigned to ${e.assignee}` : ''}.`
                  : null}
              </>
            )}
          </p>
        </li>
      );
    case 'press':
      return (
        <li className="it it--press" id={id} {...item}>
          {title(e.title, e.url, at('title'))}
          <Meta
            parts={[
              e.publication ? (
                <i key="p" {...fieldMark(input, ...at('publication'))}>
                  {e.publication}
                </i>
              ) : null,
              e.author ? (
                input.marks ? (
                  <Fragment key="b">
                    {'by '}
                    <Mark input={input} at={at('author')}>
                      {e.author}
                    </Mark>
                  </Fragment>
                ) : (
                  `by ${e.author}`
                )
              ) : null,
              e.publishedAt ? <When key="d" raw={e.publishedAt} input={input} /> : null,
            ]}
          />
          {present(e.excerpt) ? (
            <blockquote className="it__quote" data-type-role="body">
              <Md source={e.excerpt} input={input} field={fieldMark(input, ...at('excerpt'))} />
            </blockquote>
          ) : null}
        </li>
      );
    case 'award':
      return (
        <li className="it it--award" id={id} {...item}>
          {title(e.title, e.url, at('title'))}
          <Meta
            parts={[
              marked(input, e.organization, at('organization')),
              e.receivedAt ? <When key="d" raw={e.receivedAt} input={input} /> : null,
            ]}
          />
          <Prose
            source={e.description}
            input={input}
            className="it__text"
            role="body-compact"
            field={fieldMark(input, ...at('description'))}
          />
        </li>
      );
    default: {
      const where = (['venue', 'organization', 'publication'] as const).find(
        (key) => e[key] !== undefined && e[key] !== null,
      );
      const place = (['location', 'locationLabel'] as const).find(
        (key) => e[key] !== undefined && e[key] !== null,
      );
      return (
        <li className="it" id={id} {...item}>
          {title(
            e.title ?? e.statement,
            e.url ?? e.links?.[0]?.url,
            at(e.title !== undefined ? 'title' : 'statement'),
          )}
          <Meta
            parts={[
              where ? marked(input, e[where], at(where)) : null,
              place ? marked(input, e[place], at(place)) : null,
              e.publishedAt ? <When key="d" raw={e.publishedAt} input={input} /> : null,
            ]}
          />
          {e.title ? (
            <Prose
              source={e.statement}
              input={input}
              className="it__text"
              role="body-compact"
              field={fieldMark(input, ...at('statement'))}
            />
          ) : null}
          <Prose
            source={e.description}
            input={input}
            className="it__text"
            role="body-compact"
            field={fieldMark(input, ...at('description'))}
          />
          <Links input={input} links={ownLinks(e.links, at('links'))} />
        </li>
      );
    }
  }
}

/** A work's tags, as the book files it: "Filed under a, b". */
function Tags({ work, group, input }: { work: Work; group?: string; input: Input }) {
  const tags = (work.tags ?? [])
    .map((tag, index) => ({ tag, index }))
    .filter(({ tag }) => !repeats(tag, group));
  return tags.length ? (
    <p className="it__meta" data-type-role="body-compact">
      {'Filed under '}
      <Listed
        input={input}
        parts={tags.map(({ tag, index }) => [tag, ['works', work.id, 'tags', index]])}
      />
      .
    </p>
  ) : null;
}

function Links({
  input,
  links,
  note,
}: {
  input: Input;
  links: readonly LinkRow[];
  note?: ReactNode;
}) {
  const shown = links.filter(([url]) => url !== undefined);
  if (shown.length === 0 && !note) return null;
  return (
    <p className="it__links" data-type-role="body-compact">
      {note ? <span className="it__note">{note}</span> : null}
      {shown.map(([url, label, at, labelled], i) => (
        <Out
          key={`${url}-${i}`}
          url={url}
          input={input}
          {...(at ? { item: at, ...(labelled ? { at: [...at, 'label'] } : {}) } : {})}
        >
          {label}
        </Out>
      ))}
    </p>
  );
}

export function Entry({
  record,
  input,
  level,
  group,
}: {
  record: BookRecord;
  input: Input;
  level: Level;
  /** The group's own title, so an entry doesn't repeat it (P2-4). */
  group?: string;
}) {
  return record.type === 'work' ? (
    <WorkEntry work={record.work} input={input} level={level} group={group} />
  ) : (
    <EvidenceEntry evidence={record.evidence} input={input} level={level} />
  );
}

/**
 * A section's records on a page, framed as its section: its title and
 * subtitle, then an entry for each record. `framed` is false for a section
 * the page already framed.
 */
export function GroupBlock({
  group,
  input,
  framed,
  depth = 2,
}: {
  group: Group;
  input: Input;
  framed: boolean;
  /** The group title's heading level: 3 inside a part that has its own h2, as Uncollected. */
  depth?: 2 | 3;
}) {
  const { section, records } = group;
  const titled = present(section.title);
  const headId = idOf(input, `${section.id}--title`);
  // A section framed elsewhere still stands for itself here: its item, outside its frame.
  const attributes = framed
    ? frameAttributes(section, input, true)
    : itemMark(input, 'sections', section.id);
  const figures = records.every((r) => r.type === 'evidence' && r.evidence.type === 'metric');
  return (
    <section className="gp" {...attributes} aria-labelledby={titled ? headId : undefined}>
      {titled ? (
        <H level={depth} className="gp__t" id={headId}>
          <Mark input={input} at={['sections', section.id, 'title']}>
            {section.title}
          </Mark>
        </H>
      ) : null}
      {present(section.subtitle) ? (
        <p
          className="gp__sub"
          data-type-role="body-compact"
          {...fieldMark(input, 'sections', section.id, 'subtitle')}
        >
          {section.subtitle}
        </p>
      ) : null}
      <ol className={figures ? 'gp__list gp__list--figures' : 'gp__list'} role="list">
        {records.map((record) => (
          <Entry
            key={record.id}
            record={record}
            input={input}
            level={titled ? ((depth + 1) as Level) : depth}
            group={section.title}
          />
        ))}
      </ol>
    </section>
  );
}
