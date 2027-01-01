import { fieldMark, itemMark } from '@portfolio/kit';
import {
  deeper,
  distinctHostLabels,
  evidenceByIds,
  hrefFor,
  LabeledDate,
  MaybeLink,
  present,
  renderContext,
  RichText,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import {
  Facts,
  Gallery,
  ItemTitle,
  LinkRow,
  linksAt,
  Points,
  SectionHead,
  shown,
  type Fact,
} from '../parts';
import { Cited } from './evidence';

// The bands that are words: each its heading, then what the owner wrote.

export function Lede({ section, input, level }: SectionRendererProps<SectionOf<'lede'>>) {
  return (
    <>
      <SectionHead section={section} ctx={renderContext(input, section, level)} />
      <RichText
        source={section.body}
        className="pf-prose"
        input={input}
        field={fieldMark(input, 'sections', section.id, 'body')}
      />
    </>
  );
}

/** What the owner is doing now, as of the date they give. */
export function Now({ section, input, level }: SectionRendererProps<SectionOf<'now'>>) {
  const ctx = renderContext(input, section, level);
  return (
    <>
      <SectionHead section={section} ctx={ctx} />
      <Facts
        facts={[
          section.asOf !== undefined &&
            shown(<LabeledDate label="As of" raw={section.asOf} ctx={ctx} />),
        ]}
      />
      <RichText
        source={section.body}
        className="pf-prose"
        input={input}
        field={fieldMark(input, 'sections', section.id, 'body')}
      />
    </>
  );
}

/** A quote, and who said it: its source links where the owner says, else the attribution does, else the address stands alone. */
export function Quote({ section, input, level }: SectionRendererProps<SectionOf<'quote'>>) {
  const ctx = renderContext(input, section, level);
  const { text, attribution, source, sourceUrl: url } = section;
  const mark = (key: 'text' | 'attribution' | 'source') =>
    fieldMark(input, 'sections', section.id, key);
  const cite = url !== undefined ? hrefFor(url, input) : undefined;
  const facts: (Fact | false)[] = [
    present(attribution) && {
      node: (
        <MaybeLink url={present(source) ? undefined : url} ctx={ctx}>
          {attribution}
        </MaybeLink>
      ),
      marks: mark('attribution'),
    },
    present(source) && {
      node: (
        <cite>
          <MaybeLink url={url} ctx={ctx}>
            {source}
          </MaybeLink>
        </cite>
      ),
      marks: mark('source'),
    },
  ];
  const said = facts.some(Boolean);
  return (
    <>
      <SectionHead section={section} ctx={ctx} />
      <figure className="pf-quote">
        <blockquote cite={cite} data-type-role="quote">
          <p {...mark('text')}>{text}</p>
        </blockquote>
        {said || url !== undefined ? (
          <figcaption>
            <Facts
              facts={
                said
                  ? facts
                  : [shown(<a href={cite}>{[...distinctHostLabels([url!]).values()][0]}</a>)]
              }
            />
          </figcaption>
        ) : null}
      </figure>
    </>
  );
}

/** A short list the owner writes out: what they're focused on, or things about them. */
export function ShortList({
  section,
  input,
  level,
}: SectionRendererProps<SectionOf<'focus'> | SectionOf<'fun-facts'>>) {
  return (
    <>
      <SectionHead section={section} ctx={renderContext(input, section, level)} />
      <Points
        input={input}
        items={section.items}
        at={['sections', section.id, 'items']}
        className="pf-short-list"
      />
    </>
  );
}

/** The owner's own section: its words, then its items, each with what it shows, cites and links. */
export function Custom({ section, input, level }: SectionRendererProps<SectionOf<'custom'>>) {
  const ctx = renderContext(input, section, level);
  return (
    <>
      <SectionHead section={section} ctx={ctx} />
      {present(section.body) ? (
        <RichText
          source={section.body}
          className="pf-prose"
          input={input}
          field={fieldMark(input, 'sections', section.id, 'body')}
        />
      ) : null}
      {section.items?.length ? (
        <ul className="pf-list" role="list">
          {section.items.map((item, index) => {
            const at = ['sections', section.id, 'items', index] as const;
            return (
              <li key={index} className="pf-item" {...itemMark(input, ...at)}>
                <ItemTitle text={item.title} at={[...at, 'title']} ctx={ctx} />
                {present(item.summary) ? (
                  <RichText
                    source={item.summary}
                    className="pf-summary"
                    input={input}
                    field={fieldMark(input, ...at, 'summary')}
                  />
                ) : null}
                <Gallery placements={item.media} ctx={ctx} />
                <Cited
                  entries={evidenceByIds(item.evidence, input)}
                  ctx={{ ...ctx, itemLevel: deeper(ctx.itemLevel) }}
                  whole={false}
                />
                <LinkRow links={linksAt(input, item.links, ...at, 'links')} ctx={ctx} />
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
}
