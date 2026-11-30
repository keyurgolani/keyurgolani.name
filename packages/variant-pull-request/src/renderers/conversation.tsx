import { derivedMark, fieldMark, itemMark } from '@portfolio/kit';
import {
  evidenceByIds,
  formatFigure,
  hrefFor,
  LabeledDate,
  MediaFigure,
  placedMedia,
  present,
  renderContext,
  RichText,
  type SectionOf,
  type SectionRenderer,
} from '@portfolio/kit/sections';
import { plainText } from '../model';
import { Link, mk, recordHref, reviewOf, uiLangOf, Words } from '../parts';

/** A list's shown items with each one's index, as `filter(present)` shows them. */
const shownItems = (items: readonly string[] | undefined) =>
  (items ?? []).flatMap((text, i) => (present(text) ? [{ text, i }] : []));

// The conversation (issue #270, behaviour 1): About, and the sections the
// navigation leaves to the index. The hero is the change's description: its
// greeting, its tagline as the thesis, its subtagline and its links. Every
// other section is a comment in the timeline under it, in the owner's
// order: a lede, a now, a quote, the focus as the checked list of what
// changes for the reader's team, the fun facts, the practice as the labels
// the change carries, and a custom section's own content.

/** The description's opening: the greeting, the tagline as its thesis, the subtagline, and the links. */
export const Description: SectionRenderer<SectionOf<'hero'>> = ({ section, input }) => {
  const ctas = (section.ctas ?? []).filter((cta) => present(cta.label));
  return (
    <>
      {present(section.greeting) ? (
        <p className="pr-desc__greet" {...fieldMark(input, 'sections', section.id, 'greeting')}>
          {section.greeting}
        </p>
      ) : null}
      {present(section.tagline) ? (
        <p
          className="pr-desc__thesis"
          data-type-role="title"
          {...fieldMark(input, 'sections', section.id, 'tagline')}
        >
          {section.tagline}
        </p>
      ) : null}
      {present(section.subtagline) ? (
        <p className="pr-desc__sub" {...fieldMark(input, 'sections', section.id, 'subtagline')}>
          {section.subtagline}
        </p>
      ) : null}
      {ctas.length > 0 ? (
        <ul className="pr-desc__links" role="list">
          {ctas.map((cta, i) => {
            const index = (section.ctas ?? []).indexOf(cta);
            return (
              <li key={i}>
                <Link
                  url={cta.url}
                  input={input}
                  className={i === 0 ? 'pr-btn' : 'pr-btn pr-btn--quiet'}
                  marks={{
                    ...itemMark(input, 'sections', section.id, 'ctas', index),
                    ...fieldMark(input, 'sections', section.id, 'ctas', index, 'label'),
                  }}
                >
                  {cta.label}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
};

export const Prose: SectionRenderer<SectionOf<'lede'>> = ({ section, input }) => (
  <RichText
    source={section.body}
    input={input}
    className="pr-prose"
    field={fieldMark(input, 'sections', section.id, 'body')}
  />
);

export const Now: SectionRenderer<SectionOf<'now'>> = ({ section, input, level }) => {
  const ctx = renderContext(input, section, level);
  return (
    <>
      <RichText
        source={section.body}
        input={input}
        className="pr-prose"
        field={fieldMark(input, 'sections', section.id, 'body')}
      />
      {section.asOf ? (
        <p className="pr-quiet">
          <LabeledDate label="As of" raw={section.asOf} ctx={ctx} />
        </p>
      ) : null}
    </>
  );
};

export const Quote: SectionRenderer<SectionOf<'quote'>> = ({ section, input }) => {
  const by = [section.attribution, section.source].filter(present);
  return (
    <figure className="pr-quote">
      <blockquote>
        <p {...fieldMark(input, 'sections', section.id, 'text')}>{section.text}</p>
      </blockquote>
      {by.length > 0 ? (
        <figcaption>
          {present(section.attribution) ? (
            <span {...fieldMark(input, 'sections', section.id, 'attribution')}>
              {section.attribution}
            </span>
          ) : null}
          {present(section.attribution) && present(section.source) ? ', ' : null}
          {present(section.source) ? (
            section.sourceUrl ? (
              <Link url={section.sourceUrl} input={input}>
                <cite {...fieldMark(input, 'sections', section.id, 'source')}>
                  {section.source}
                </cite>
              </Link>
            ) : (
              <cite {...fieldMark(input, 'sections', section.id, 'source')}>{section.source}</cite>
            )
          ) : null}
        </figcaption>
      ) : null}
    </figure>
  );
};

/** The focus as a checked list: what changes for the reader's team. The boxes are decoration. */
export const Focus: SectionRenderer<SectionOf<'focus'>> = ({ section, input }) => (
  <ul className="pr-checklist" role="list">
    {shownItems(section.items).map(({ text, i }, n) => (
      <li key={n}>
        <span className="pr-cb" aria-hidden="true" />
        {mk(input, text, ['sections', section.id, 'items', i])}
      </li>
    ))}
  </ul>
);

export const Facts: SectionRenderer<SectionOf<'fun-facts'>> = ({ section, input }) => (
  <ul className="pr-list">
    {shownItems(section.items).map(({ text, i }, n) => (
      <li key={n} {...fieldMark(input, 'sections', section.id, 'items', i)}>
        {text}
      </li>
    ))}
  </ul>
);

/** A practice group's name and description, each in its marker. */
function GroupHead({
  input,
  at,
  name,
  description,
  Heading,
}: {
  input: Parameters<SectionRenderer<SectionOf<'practice'>>>[0]['input'];
  at: readonly (string | number)[];
  name: string | undefined;
  description: string | undefined;
  Heading: 'h4';
}) {
  return (
    <>
      {present(name) ? (
        <Heading className="pr-group__h" {...fieldMark(input, ...at, 'name')}>
          {name}
        </Heading>
      ) : null}
      {present(description) ? (
        <p className="pr-quiet" {...fieldMark(input, ...at, 'description')}>
          {description}
        </p>
      ) : null}
    </>
  );
}

/** The practice: the thesis as prose, and each group of skills, tools or services as labels. */
export const Practice: SectionRenderer<SectionOf<'practice'>> = ({ section, input, level }) => {
  const ctx = renderContext(input, section, level);
  const practice = input.portfolio.practice;
  const Heading = `h${ctx.itemLevel}` as 'h4';
  if (!practice) return null;
  switch (section.part) {
    case 'thesis':
      return present(practice.thesis) ? (
        <RichText
          source={practice.thesis}
          input={input}
          className="pr-prose"
          field={fieldMark(input, 'practice', 'thesis')}
        />
      ) : null;
    case 'skills':
      return (
        <div className="pr-groups">
          {(practice.skills ?? []).map((group, i) => (
            <div className="pr-group" key={i} {...itemMark(input, 'practice', 'skills', i)}>
              <GroupHead
                input={input}
                at={['practice', 'skills', i]}
                name={group.name}
                description={group.description}
                Heading={Heading}
              />
              <ul className="pr-labels" role="list">
                {shownItems(group.items).map(({ text, i: j }, n) => (
                  <li
                    key={n}
                    className="pr-label"
                    {...fieldMark(input, 'practice', 'skills', i, 'items', j)}
                  >
                    {text}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      );
    case 'tools':
      return (
        <div className="pr-groups">
          {(practice.tools ?? []).map((group, i) => (
            <div className="pr-group" key={i} {...itemMark(input, 'practice', 'tools', i)}>
              <GroupHead
                input={input}
                at={['practice', 'tools', i]}
                name={group.name}
                description={group.description}
                Heading={Heading}
              />
              <ul className="pr-labels" role="list">
                {group.items.map((tool, j) => {
                  const at = ['practice', 'tools', i, 'items', j] as const;
                  return (
                    <li key={j} className="pr-label" {...itemMark(input, ...at)}>
                      {tool.url ? (
                        <Link url={tool.url} input={input} marks={fieldMark(input, ...at, 'name')}>
                          {tool.name}
                        </Link>
                      ) : (
                        mk(input, tool.name, [...at, 'name'])
                      )}
                      {present(tool.version) ? (
                        <code className="pr-ver">
                          {' '}
                          {mk(input, tool.version, [...at, 'version'])}
                        </code>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      );
    case 'services':
      return (
        <div className="pr-groups">
          {(practice.services ?? []).map((group, i) => (
            <div className="pr-group" key={i} {...itemMark(input, 'practice', 'services', i)}>
              <GroupHead
                input={input}
                at={['practice', 'services', i]}
                name={group.name}
                description={group.description}
                Heading={Heading}
              />
              <ul className="pr-list">
                {group.items.map((service, j) => {
                  const at = ['practice', 'services', i, 'items', j] as const;
                  return (
                    <li key={j} {...itemMark(input, ...at)}>
                      <b>
                        {service.url ? (
                          <Link
                            url={service.url}
                            input={input}
                            marks={fieldMark(input, ...at, 'name')}
                          >
                            {service.name}
                          </Link>
                        ) : (
                          mk(input, service.name, [...at, 'name'])
                        )}
                      </b>
                      {present(service.pricing) ? (
                        <span className="pr-quiet">
                          {' '}
                          {mk(input, service.pricing, [...at, 'pricing'])}
                        </span>
                      ) : null}
                      {present(service.description) ? (
                        <RichText
                          source={service.description}
                          input={input}
                          className="pr-prose"
                          field={fieldMark(input, ...at, 'description')}
                        />
                      ) : null}
                      {(service.highlights ?? []).filter(present).length > 0 ? (
                        <ul className="pr-list">
                          {shownItems(service.highlights).map(({ text, i: k }, n) => (
                            <li key={n} {...fieldMark(input, ...at, 'highlights', k)}>
                              {text}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      );
    default:
      return null;
  }
};

/** A custom section: its body, then each item with its pictures, summary, cited records and links. */
export const Custom: SectionRenderer<SectionOf<'custom'>> = ({ section, input, level }) => {
  const ctx = renderContext(input, section, level);
  const review = reviewOf(input);
  const lang = uiLangOf(input);
  const Heading = `h${ctx.itemLevel}` as 'h4';
  return (
    <>
      {present(section.body) ? (
        <RichText
          source={section.body}
          input={input}
          className="pr-prose"
          field={fieldMark(input, 'sections', section.id, 'body')}
        />
      ) : null}
      {(section.items ?? []).length > 0 ? (
        <ul className="pr-items" role="list">
          {(section.items ?? []).map((item, i) => {
            const pictures = (item.media ?? []).flatMap((placement) => {
              const placed = placedMedia(placement, ctx);
              return placed ? [placed] : [];
            });
            const cited = evidenceByIds(item.evidence ?? [], input);
            const at = ['sections', section.id, 'items', i] as const;
            return (
              <li key={i} className="pr-item" {...itemMark(input, ...at)}>
                <Heading className="pr-item__h" {...fieldMark(input, ...at, 'title')}>
                  {item.title}
                </Heading>
                {pictures.map((placed, j) => (
                  <MediaFigure key={j} placed={placed} ctx={ctx} className="pr-fig" />
                ))}
                {present(item.summary) ? (
                  <RichText
                    source={item.summary}
                    input={input}
                    className="pr-prose"
                    field={fieldMark(input, ...at, 'summary')}
                  />
                ) : null}
                {cited.length > 0 ? (
                  <p className="pr-quiet">
                    <Words lang={lang}>Checks:</Words>{' '}
                    {cited.map((record, j) => {
                      const href = recordHref(input, record, review);
                      const text =
                        record.title ??
                        (present(record.statement)
                          ? plainText(record.statement)
                          : record.metric?.value !== undefined
                            ? `${formatFigure(record.metric.value, ctx)} ${record.metric.unit ?? ''}`.trim()
                            : record.id);
                      // Its words: the title, else its statement's, derived where its Markdown drops.
                      const wordsAt =
                        record.title !== undefined
                          ? (['evidence', record.id, 'title'] as const)
                          : present(record.statement)
                            ? (['evidence', record.id, 'statement'] as const)
                            : undefined;
                      const derived =
                        record.title === undefined &&
                        present(record.statement) &&
                        plainText(record.statement) !==
                          record.statement.replace(/\s+/g, ' ').trim();
                      const words = wordsAt
                        ? derived
                          ? derivedMark(input, ...wordsAt)
                          : fieldMark(input, ...wordsAt)
                        : {};
                      return (
                        <span key={j} {...itemMark(input, 'evidence', record.id)}>
                          {j > 0 ? ', ' : null}
                          {href ? (
                            <a href={href} {...words}>
                              {text}
                            </a>
                          ) : (
                            mk(input, text, wordsAt, { derived })
                          )}
                        </span>
                      );
                    })}
                  </p>
                ) : null}
                {(item.links ?? []).length > 0 ? (
                  <ul className="pr-links" role="list">
                    {(item.links ?? []).map((link, j) => (
                      <li key={j} {...itemMark(input, ...at, 'links', j)}>
                        <a
                          href={hrefFor(link.url, input)}
                          {...(link.label !== undefined
                            ? fieldMark(input, ...at, 'links', j, 'label')
                            : {})}
                        >
                          {link.label ?? link.platform ?? link.url}
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
};
