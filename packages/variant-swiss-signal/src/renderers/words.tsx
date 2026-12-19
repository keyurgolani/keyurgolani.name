import type { Section } from '@portfolio/schema';
import { derivedMark, fieldMark, itemMark, Mark } from '@portfolio/kit';
import {
  hrefFor,
  LabeledDate,
  placedImage,
  renderContext,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import { Img } from '../media';
import { firstSentence, plainInline, present } from '../model';
import { Out, Paren, Phrase, Prose, titleMarks, uiLang, Words } from '../parts';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import type { Link } from '@portfolio/schema';
import { RuledTable } from './ruled-table';

// The owner's words (brief §5.1, components 14, 15 and 16): the lede in
// two columns, Now with its date, focus as a ruled list, practice groups
// four-up with versions in tabular figures, services as a ruled table,
// the facts four-up on rules, the quote as a poster, and custom content
// as prose with ruled items.

type Of<K extends Section['kind']> = Extract<Section, { kind: K }>;

/** A link's text marks, `label ?? platform ?? url` as the links set it: its label's field, and its item. */
export function linkMarks(
  input: Parameters<typeof fieldMark>[0],
  link: Link,
  at: readonly AddressSegment[],
): Readonly<Record<string, string>> {
  return {
    ...(link.label !== undefined ? fieldMark(input, ...at, 'label') : {}),
    ...itemMark(input, ...at),
  };
}

export function LedeRenderer({ section, input }: SectionRendererProps<Of<'lede'>>) {
  return (
    <Prose
      source={section.body}
      input={input}
      className="ss-cols"
      at={['sections', section.id, 'body']}
    />
  );
}

export function NowRenderer({ section, input }: SectionRendererProps<Of<'now'>>) {
  const ctx = renderContext(input, section, 3);
  return (
    <div className="ss-now">
      {section.asOf ? (
        <p className="ss-muted" data-type-role="caption">
          <LabeledDate label="As of" raw={section.asOf} ctx={ctx} />
        </p>
      ) : null}
      <Prose source={section.body} input={input} at={['sections', section.id, 'body']} />
    </div>
  );
}

export function FocusRenderer({ section, input }: SectionRendererProps<Of<'focus'>>) {
  return (
    <ul className="ss-ruled ss-focus" data-type-role="body">
      {section.items
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => present(item))
        .map(({ item, index }, key) => (
          <li key={key}>
            <Phrase source={item} input={input} at={['sections', section.id, 'items', index]} />
          </li>
        ))}
    </ul>
  );
}

export function FunFactsRenderer({ section, input }: SectionRendererProps<Of<'fun-facts'>>) {
  return (
    <ul className="ss-facts">
      {section.items
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => present(item))
        .map(({ item, index }, key) => (
          <li key={key} data-type-role="body">
            <Phrase source={item} input={input} at={['sections', section.id, 'items', index]} />
          </li>
        ))}
    </ul>
  );
}

/** The quote as a poster: hanging marks, the attribution as the parenthetical. */
export function QuoteRenderer({ section, input }: SectionRendererProps<Of<'quote'>>) {
  const source = present(section.source) ? (
    section.sourceUrl ? (
      <a href={hrefFor(section.sourceUrl, input)}>
        <cite {...fieldMark(input, 'sections', section.id, 'source')}>{section.source}</cite>
        <Out href={section.sourceUrl} />
      </a>
    ) : (
      <cite {...fieldMark(input, 'sections', section.id, 'source')}>{section.source}</cite>
    )
  ) : null;
  return (
    <figure className="ss-quote-poster">
      <blockquote data-type-role="headline">
        <p>
          {'“'}
          <Mark input={input} at={['sections', section.id, 'text']}>
            {section.text}
          </Mark>
          {'”'}
        </p>
      </blockquote>
      {present(section.attribution) || source ? (
        <figcaption>
          <Paren signal>
            {present(section.attribution) ? (
              <Mark input={input} at={['sections', section.id, 'attribution']}>
                {section.attribution}
              </Mark>
            ) : (
              section.attribution
            )}
            {present(section.attribution) && source ? ', ' : null}
            {source}
          </Paren>
        </figcaption>
      ) : null}
    </figure>
  );
}

export function CustomRenderer({ section, input }: SectionRendererProps<Of<'custom'>>) {
  return (
    <div className="ss-custom">
      {present(section.body) ? (
        <Prose source={section.body} input={input} at={['sections', section.id, 'body']} />
      ) : null}
      {section.items?.length ? (
        <ul className="ss-ruled">
          {section.items.map((item, index) => (
            <li key={index} {...itemMark(input, 'sections', section.id, 'items', index)}>
              <p
                className="ss-strong"
                data-type-role="body"
                {...fieldMark(input, 'sections', section.id, 'items', index, 'title')}
              >
                {item.title}
              </p>
              {present(item.summary) ? (
                <Prose
                  source={item.summary}
                  input={input}
                  role="body-compact"
                  at={['sections', section.id, 'items', index, 'summary']}
                />
              ) : null}
              {item.links?.length ? (
                <p className="ss-links" data-type-role="body-compact">
                  {item.links.map((link, linkIndex) => (
                    <a
                      key={link.url}
                      href={hrefFor(link.url, input)}
                      {...linkMarks(input, link, [
                        'sections',
                        section.id,
                        'items',
                        index,
                        'links',
                        linkIndex,
                      ])}
                    >
                      {link.label ?? link.platform ?? link.url}
                      <Out href={link.url} />
                    </a>
                  ))}
                </p>
              ) : null}
              {(item.media ?? []).map((placement, i) => {
                const placed = placedImage(placement, input);
                if (!placed) return null;
                const caption = placement.caption ?? placed.alt;
                return (
                  <figure key={i} className="ss-custom__fig">
                    <Img placed={placed} input={input} sizes="(min-width: 48rem) 25vw, 100vw" />
                    {present(caption) ? (
                      <figcaption data-type-role="caption">{caption}</figcaption>
                    ) : null}
                  </figure>
                );
              })}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Practice: the thesis as a statement, skill and tool groups four-up, services as a table. */
export function PracticeRenderer({ section, input }: SectionRendererProps<Of<'practice'>>) {
  const practice = input.portfolio.practice;
  const lang = uiLang(input.portfolio.locale);
  if (section.part === 'thesis') {
    if (!present(practice?.thesis)) return null;
    const { lead, rest } = firstSentence(plainInline(practice.thesis));
    return (
      <p className="ss-statement" data-type-role="quote">
        {/* The first sentence carries the thesis, derived unless it's the whole; the rest too, derived. */}
        <strong
          data-type-role="headline"
          {...(lead === practice.thesis
            ? fieldMark(input, 'practice', 'thesis')
            : derivedMark(input, 'practice', 'thesis'))}
        >
          {lead}
        </strong>
        {rest ? (
          input.marks ? (
            <>
              {' '}
              <Mark input={input} at={['practice', 'thesis']} derived>
                {rest}
              </Mark>
            </>
          ) : (
            ` ${rest}`
          )
        ) : null}
      </p>
    );
  }
  if (section.part === 'services') {
    // A group the owner named heads its services as a row group of the table.
    const items = (practice?.services ?? []).flatMap((group, groupIndex) =>
      group.items.map((item, itemIndex) => ({
        item,
        group: present(group.name) ? group.name : undefined,
        groupIndex,
        at: ['practice', 'services', groupIndex, 'items', itemIndex] as const,
      })),
    );
    return (
      <RuledTable
        caption={section.title ?? 'Services'}
        captionMarks={titleMarks(input, section).text}
        lang={lang}
        columns={[
          { label: 'Engagement', span: 4 },
          { label: 'What it involves', span: 6, wide: true },
          { label: 'Enquire', span: 2, end: true },
        ]}
        rows={items.map(({ item, group, groupIndex, at }, index) => {
          const what = present(item.description) ? (
            <Prose
              source={item.description}
              input={input}
              role="body-compact"
              at={[...at, 'description']}
            />
          ) : null;
          const points = (item.highlights ?? [])
            .map((point, which) => ({ point, which }))
            .filter(({ point }) => present(point));
          const detail = (
            <>
              {what}
              {points.length ? (
                <ul className="ss-ruled ss-ruled--quiet">
                  {points.map(({ point, which }, i) => (
                    <li key={i} {...fieldMark(input, ...at, 'highlights', which)}>
                      {point}
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          );
          const enquire = item.url ? (
            <a href={hrefFor(item.url, input)}>
              <Words lang={lang}>{/^mailto:/i.test(item.url) ? 'Ask by email' : 'Details'}</Words>
              <Out href={item.url} />
            </a>
          ) : null;
          return {
            key: String(index),
            ...(group
              ? {
                  group,
                  groupMarks: {
                    ...fieldMark(input, 'practice', 'services', groupIndex, 'name'),
                    ...itemMark(input, 'practice', 'services', groupIndex),
                  },
                }
              : {}),
            marks: itemMark(input, ...at),
            cells: [
              <>
                <span
                  className="ss-strong"
                  data-type-role="body"
                  {...fieldMark(input, ...at, 'name')}
                >
                  {item.name}
                </span>
                {present(item.pricing) ? (
                  <span className="ss-sub" {...fieldMark(input, ...at, 'pricing')}>
                    {item.pricing}
                  </span>
                ) : null}
              </>,
              detail,
              enquire,
            ],
            narrow: detail,
          };
        })}
      />
    );
  }
  const groups =
    section.part === 'skills'
      ? (practice?.skills ?? []).map((group, groupIndex) => ({
          name: group.name,
          description: group.description,
          at: ['practice', 'skills', groupIndex] as const,
          items: group.items.map((name, itemIndex) => ({
            name,
            version: undefined as string | undefined,
            url: undefined as string | undefined,
            // A skill is a string: its field is the item itself, with no item marker of its own.
            at: undefined as readonly AddressSegment[] | undefined,
            nameAt: [
              'practice',
              'skills',
              groupIndex,
              'items',
              itemIndex,
            ] as readonly AddressSegment[],
          })),
        }))
      : (practice?.tools ?? []).map((group, groupIndex) => ({
          name: group.name,
          description: group.description,
          at: ['practice', 'tools', groupIndex] as const,
          items: group.items.map((item, itemIndex) => ({
            name: item.name,
            version: item.version,
            url: item.url,
            at: ['practice', 'tools', groupIndex, 'items', itemIndex] as
              readonly AddressSegment[] | undefined,
            nameAt: [
              'practice',
              'tools',
              groupIndex,
              'items',
              itemIndex,
              'name',
            ] as readonly AddressSegment[],
          })),
        }));
  return (
    <ul className="ss-groups">
      {groups.map((group, index) => (
        <li key={index} className="ss-group" {...itemMark(input, ...group.at)}>
          {present(group.name) ? (
            <h4 data-type-role="title" {...fieldMark(input, ...group.at, 'name')}>
              {group.name}
            </h4>
          ) : null}
          {present(group.description) ? (
            <p className="ss-group__aside" data-type-role="body-compact">
              <Paren>
                <Mark input={input} at={[...group.at, 'description']}>
                  {group.description}
                </Mark>
              </Paren>
            </p>
          ) : null}
          <ul className="ss-ruled" data-type-role="body-compact">
            {group.items.map((item, i) => (
              <li key={i} {...(item.at ? itemMark(input, ...item.at) : {})}>
                <span {...fieldMark(input, ...item.nameAt)}>
                  {item.url ? (
                    <a href={hrefFor(item.url, input)}>
                      {item.name}
                      <Out href={item.url} />
                    </a>
                  ) : (
                    item.name
                  )}
                </span>
                {item.version ? (
                  <span
                    className="ss-muted ss-num"
                    {...(item.at ? fieldMark(input, ...item.at, 'version') : {})}
                  >
                    {item.version}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
