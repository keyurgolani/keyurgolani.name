import { evidenceOf, type SectionOf, type SectionRendererProps } from '@portfolio/kit/sections';
import type { Evidence } from '@portfolio/schema';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import { fieldMark, itemMark, Mark } from '@portfolio/kit';
import { formatNumber, planOf, plainInline, present, squash } from '../model';
import { NumbersLedger } from '../panels/numbers';
import { References } from '../panels/references';
import {
  AndList,
  Fields,
  listParts,
  MarkedText,
  type Part,
  Phrase,
  presentKey,
  Prose,
  textMarks,
  uiLang,
  urlHref,
  When,
  Words,
} from '../parts';
import { Entries, Entry, Facts } from './entry';

// The evidence kind (brief §5.7): panel 3's ledger and panel 5's voices
// when the plan gives a section a panel; otherwise, in the record, each
// entry by its type, its title or statement on the main track and its
// venue, place and date on the facts track.

const deeper = (level: number) => Math.min(6, level + 1) as 3 | 4 | 5 | 6;

/** People's names as AndList parts, squashed, each at its own index, blanks kept as listAnd(names.map(squash)) keeps them. */
const peopleParts = (names: readonly string[], at: readonly AddressSegment[]): readonly Part[] =>
  names.map((name, index) => [squash(name), [...at, index]]);

/** One evidence record in the record's entry form, by its type: the home's record and the case page's Notes. */
export function EvidenceItem({
  entry,
  input,
  level,
}: {
  entry: Evidence;
  input: VariantRenderInput;
  level: number;
}) {
  const lang = uiLang(input.portfolio.locale);
  const raw = [
    entry.url,
    entry.links?.[0]?.url,
    entry.videoUrl,
    entry.slidesUrl,
    entry.pdfUrl,
  ].find(present);
  const href = raw ? urlHref(raw, input) : undefined;
  const title = present(entry.title) ? squash(entry.title) : undefined;
  const statement = present(entry.statement) ? entry.statement : undefined;
  const description = present(entry.description) ? entry.description : undefined;
  // Each labelled link, the title's own too, so its words show; and the card's own address under its words.
  const at = (...rest: (string | number)[]) => ['evidence', entry.id, ...rest] as const;
  const links = [
    ...(entry.links ?? [])
      .map((link, index) => ({ link, index }))
      .filter(({ link }) => present(link.url) && present(link.label))
      .map(({ link, index }) => ({
        url: link.url,
        text: squash(link.label!),
        node: undefined,
        marks: {
          ...fieldMark(input, ...at('links', index, 'label')),
          ...itemMark(input, ...at('links', index)),
        },
      })),
    ...(present(entry.url) && (present(entry.buttonText) || present(entry.urlLabel))
      ? [
          {
            url: entry.url!,
            text: [entry.buttonText, entry.urlLabel].filter(present).map(squash).join(', '),
            node: (
              <Fields
                input={input}
                parts={[
                  [
                    present(entry.buttonText) ? squash(entry.buttonText) : undefined,
                    at('buttonText'),
                  ],
                  [present(entry.urlLabel) ? squash(entry.urlLabel) : undefined, at('urlLabel')],
                ]}
              />
            ),
            marks: {},
          },
        ]
      : []),
  ];
  switch (entry.type) {
    case 'testimonial':
      return (
        <Entry
          level={deeper(level)}
          lang={entry.lang}
          marks={itemMark(input, ...at())}
          meta={
            entry.source ? (
              <Facts
                parts={[
                  <b key="n" {...fieldMark(input, ...at('source', 'name'))}>
                    {squash(entry.source.name)}
                  </b>,
                  ...(['role', 'organization'] as const)
                    .filter((key) => present(entry.source![key]))
                    .map((key) => (
                      <Mark key={key} input={input} at={at('source', key)}>
                        {squash(entry.source![key]!)}
                      </Mark>
                    )),
                ]}
              />
            ) : undefined
          }
        >
          {statement ? (
            <blockquote className="sg-rec__said">
              <p>
                “
                <Phrase
                  source={statement}
                  input={input}
                  field={fieldMark(input, ...at('statement'))}
                />
                ”
              </p>
            </blockquote>
          ) : null}
        </Entry>
      );
    case 'metric': {
      const value = entry.metric?.value;
      return (
        <Entry
          level={deeper(level)}
          lang={entry.lang}
          marks={itemMark(input, ...at())}
          title={
            <>
              {typeof value === 'number' ? (
                <span className="sg-num">{formatNumber(value, input.portfolio.locale)}</span>
              ) : null}
              {typeof value === 'number' && present(entry.metric?.unit)
                ? ` ${squash(entry.metric!.unit!)}`
                : null}{' '}
              {statement ? (
                <MarkedText
                  input={input}
                  text={plainInline(statement)}
                  value={statement}
                  at={at('statement')}
                />
              ) : title ? (
                <Mark input={input} at={at('title')}>
                  {title}
                </Mark>
              ) : (
                ''
              )}
            </>
          }
          meta={
            description || entry.source ? (
              <Facts
                parts={[
                  description ? (
                    <MarkedText
                      key="d"
                      input={input}
                      text={plainInline(description)}
                      value={description}
                      at={at('description')}
                    />
                  ) : null,
                  entry.source ? (
                    <Mark key="s" input={input} at={at('source', 'name')}>
                      {squash(entry.source.name)}
                    </Mark>
                  ) : null,
                ]}
              />
            ) : undefined
          }
        />
      );
    }
    default: {
      const where = [entry.venue, entry.publication, entry.organization, entry.assignee].find(
        present,
      );
      const whereKey = presentKey(entry, 'venue', 'publication', 'organization', 'assignee');
      const when =
        entry.publishedAt ??
        entry.presentedAt ??
        entry.receivedAt ??
        entry.grantedAt ??
        entry.filedAt ??
        entry.asOf;
      const people = entry.authors?.length ? (
        <AndList input={input} parts={peopleParts(entry.authors, at('authors'))} blanks />
      ) : entry.inventors?.length ? (
        <AndList input={input} parts={peopleParts(entry.inventors, at('inventors'))} blanks />
      ) : present(entry.author) ? (
        <Mark input={input} at={at('author')}>
          {squash(entry.author)}
        </Mark>
      ) : undefined;
      const shownTitle = title ?? (statement ? plainInline(statement) : undefined);
      return (
        <Entry
          level={deeper(level)}
          lang={entry.lang}
          title={shownTitle}
          href={href}
          marks={itemMark(input, ...at())}
          titleMarks={
            title
              ? fieldMark(input, ...at('title'))
              : shownTitle
                ? textMarks(input, shownTitle, statement, ...at('statement'))
                : {}
          }
          meta={
            <Facts
              parts={[
                where ? (
                  <Mark key="w" input={input} at={at(whereKey!)}>
                    {squash(where)}
                  </Mark>
                ) : null,
                present(entry.location) ? (
                  <Mark key="l" input={input} at={at('location')}>
                    {squash(entry.location)}
                  </Mark>
                ) : null,
                present(entry.number) ? (
                  <Mark key="n" input={input} at={at('number')}>
                    {squash(entry.number)}
                  </Mark>
                ) : null,
                entry.status ? (
                  <Words key="s" lang={lang}>
                    {entry.status}
                  </Words>
                ) : null,
                when ? <When key="w" raw={when} input={input} /> : null,
              ]}
            />
          }
        >
          {title && statement && entry.type !== 'press' ? (
            <p className="sg-rec__muted">
              <Phrase
                source={statement}
                input={input}
                field={fieldMark(input, ...at('statement'))}
              />
            </p>
          ) : null}
          {present(entry.abstract) ? (
            <Prose
              source={entry.abstract}
              input={input}
              className="sg-rec__prose"
              field={fieldMark(input, ...at('abstract'))}
            />
          ) : null}
          {present(entry.excerpt) ? (
            <p className="sg-rec__muted">
              “
              <Phrase
                source={entry.excerpt}
                input={input}
                field={fieldMark(input, ...at('excerpt'))}
              />
              ”
            </p>
          ) : null}
          {description ? (
            <p className="sg-rec__muted">
              <Phrase
                source={description}
                input={input}
                field={fieldMark(input, ...at('description'))}
              />
            </p>
          ) : null}
          {people ? <p className="sg-rec__muted">{people}</p> : null}
          {entry.awards?.length ? (
            <p className="sg-rec__muted">
              <Fields input={input} parts={listParts(entry.awards, at('awards'))} />
            </p>
          ) : null}
          {present(entry.citation) || present(entry.doi) ? (
            <p className="sg-rec__muted">
              <Facts
                parts={[
                  present(entry.citation) ? (
                    <Mark key="c" input={input} at={at('citation')}>
                      {squash(entry.citation)}
                    </Mark>
                  ) : null,
                  present(entry.doi) ? (
                    <span key="d">
                      doi:
                      <Mark input={input} at={at('doi')}>
                        {squash(entry.doi)}
                      </Mark>
                    </span>
                  ) : null,
                ]}
              />
            </p>
          ) : null}
          {present(entry.locationLabel) || entry.categories?.some(present) ? (
            <p className="sg-rec__muted">
              <Facts
                parts={[
                  present(entry.locationLabel) ? (
                    <Mark key="l" input={input} at={at('locationLabel')}>
                      {squash(entry.locationLabel)}
                    </Mark>
                  ) : null,
                  ...(entry.categories ?? [])
                    .map((category, index) => ({ category, index }))
                    .filter(({ category }) => present(category))
                    .map(({ category, index }) => (
                      <Mark key={`c${index}`} input={input} at={at('categories', index)}>
                        {squash(category)}
                      </Mark>
                    )),
                ]}
              />
            </p>
          ) : null}
          {entry.highlights?.length ? (
            <ul className="sg-rec__list" role="list">
              {entry.highlights.map((highlight, index) => (
                <li key={highlight.label} {...itemMark(input, ...at('highlights', index))}>
                  <b {...fieldMark(input, ...at('highlights', index, 'label'))}>
                    {squash(highlight.label)}
                  </b>{' '}
                  <Mark input={input} at={at('highlights', index, 'sub')}>
                    {squash(highlight.sub)}
                  </Mark>
                </li>
              ))}
            </ul>
          ) : null}
          {links.length > 0 ? (
            <p className="sg-rec__links">
              {links.map((link, i) => (
                <span key={`${i}-${link.url}`}>
                  {i > 0 ? ', ' : null}
                  <a href={urlHref(link.url, input)} {...link.marks}>
                    {input.marks && link.node ? (
                      // One run inside the inline-flex link, as the public text is: its ", " keeps its space.
                      <Mark input={input}>{link.node}</Mark>
                    ) : (
                      link.text
                    )}
                  </a>
                </span>
              ))}
            </p>
          ) : null}
        </Entry>
      );
    }
  }
}

export function EvidenceRenderer({
  section,
  input,
  level,
}: SectionRendererProps<SectionOf<'evidence'>>) {
  const panel = planOf(input).panelOf.get(section.id);
  if (panel?.key === 'numbers') return <NumbersLedger input={input} panel={panel} />;
  if (panel?.key === 'refs') return <References input={input} panel={panel} section={section} />;
  return (
    <Entries>
      {evidenceOf(section, input).map((entry) => (
        <EvidenceItem key={entry.id} entry={entry} input={input} level={level} />
      ))}
    </Entries>
  );
}
