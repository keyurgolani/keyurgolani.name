import { fieldMark, itemMark, Mark, MarkedList } from '@portfolio/kit';
import {
  deeper,
  Heading,
  present,
  renderContext,
  RichText,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import { Button, fact, Facts, Out, TileHead, Words } from '../parts';
import { ThesisTile } from './identity';

// The practice tiles. Skills are a spec sheet, a ruled row a group with its
// items as one sentence. Tools are a materials list, a ruled row a group,
// its tools on one line with their versions. Services are a menu, a ruled
// row an offer: its name and terms, what it is, and what it includes.

type PracticeProps = SectionRendererProps<SectionOf<'practice'>>;

function Skills({ section, input, level }: PracticeProps) {
  const ctx = renderContext(input, section, level);
  const groups = input.portfolio.practice?.skills ?? [];
  return (
    <>
      <TileHead
        title={section.title}
        subtitle={section.subtitle}
        of={{ input, id: section.id }}
        level={level}
      />
      <dl className="sb-spec sb-ruled">
        {groups.map((group, index) => (
          <div key={index} {...itemMark(input, 'practice', 'skills', index)}>
            {present(group.name) ? (
              <dt className="sb-strong" {...fieldMark(input, 'practice', 'skills', index, 'name')}>
                {group.name}
              </dt>
            ) : null}
            {present(group.description) ? (
              <dd
                className="sb-label"
                {...fieldMark(input, 'practice', 'skills', index, 'description')}
              >
                {group.description}
              </dd>
            ) : null}
            <dd>
              <MarkedList
                input={input}
                ctx={ctx}
                names={group.items.map((text, item) => ({
                  text,
                  at: ['practice', 'skills', index, 'items', item],
                }))}
              />
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Tools({ section, input, level }: PracticeProps) {
  const ctx = renderContext(input, section, level);
  const groups = input.portfolio.practice?.tools ?? [];
  return (
    <>
      <TileHead
        title={section.title}
        subtitle={section.subtitle}
        of={{ input, id: section.id }}
        level={level}
      />
      <dl className="sb-spec sb-ruled">
        {groups.map((group, index) => (
          <div key={index} {...itemMark(input, 'practice', 'tools', index)}>
            {present(group.name) ? (
              <dt className="sb-strong" {...fieldMark(input, 'practice', 'tools', index, 'name')}>
                {group.name}
              </dt>
            ) : null}
            {present(group.description) ? (
              <dd
                className="sb-label"
                {...fieldMark(input, 'practice', 'tools', index, 'description')}
              >
                {group.description}
              </dd>
            ) : null}
            <dd>
              <ul className="sb-materials" role="list">
                {group.items.map((tool, item) => (
                  <li
                    key={tool.name}
                    {...itemMark(input, 'practice', 'tools', index, 'items', item)}
                  >
                    {present(tool.url) ? (
                      <Out
                        url={tool.url}
                        ctx={ctx}
                        marks={fieldMark(input, 'practice', 'tools', index, 'items', item, 'name')}
                      >
                        {tool.name}
                      </Out>
                    ) : (
                      <Mark input={input} at={['practice', 'tools', index, 'items', item, 'name']}>
                        {tool.name}
                      </Mark>
                    )}
                    {present(tool.version) ? (
                      <span
                        className="sb-materials__version"
                        {...fieldMark(input, 'practice', 'tools', index, 'items', item, 'version')}
                      >
                        {' '}
                        {tool.version}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** What an offer's own address asks of the visitor: to write, or to read on. */
const askWords = (url: string) => (/^mailto:/i.test(url) ? 'Email about this' : 'See the details');

function Services({ section, input, level }: PracticeProps) {
  const ctx = renderContext(input, section, level);
  const groups = input.portfolio.practice?.services ?? [];
  return (
    <>
      <TileHead
        title={section.title}
        subtitle={section.subtitle}
        of={{ input, id: section.id }}
        level={level}
      />
      {groups.map((group, groupIndex) => (
        <div
          key={groupIndex}
          className="sb-menu"
          {...itemMark(input, 'practice', 'services', groupIndex)}
        >
          {present(group.name) ? (
            <Heading
              level={ctx.itemLevel}
              className="sb-strong"
              field={fieldMark(input, 'practice', 'services', groupIndex, 'name')}
            >
              {group.name}
            </Heading>
          ) : null}
          {present(group.description) ? (
            <p
              className="sb-quiet"
              {...fieldMark(input, 'practice', 'services', groupIndex, 'description')}
            >
              {group.description}
            </p>
          ) : null}
          <ul className="sb-menu__offers sb-ruled" role="list">
            {group.items.map((offer, index) => {
              const at = ['practice', 'services', groupIndex, 'items', index] as const;
              return (
                <li key={offer.name} className="sb-menu__offer" {...itemMark(input, ...at)}>
                  <div className="sb-menu__name">
                    <Heading
                      level={present(group.name) ? deeper(ctx.itemLevel) : ctx.itemLevel}
                      className="sb-title"
                      field={fieldMark(input, ...at, 'name')}
                    >
                      {offer.name}
                    </Heading>
                    <Facts
                      className="sb-label"
                      parts={[fact(input, offer.pricing, ...at, 'pricing')]}
                    />
                  </div>
                  <div className="sb-menu__what">
                    {present(offer.description) ? (
                      <RichText
                        source={offer.description}
                        input={input}
                        field={fieldMark(input, ...at, 'description')}
                      />
                    ) : null}
                    {offer.highlights?.length ? (
                      <ul className="sb-checks" role="list">
                        {offer.highlights.flatMap((highlight, item) =>
                          present(highlight)
                            ? [
                                <li
                                  key={highlight}
                                  {...fieldMark(input, ...at, 'highlights', item)}
                                >
                                  {highlight}
                                </li>,
                              ]
                            : [],
                        )}
                      </ul>
                    ) : null}
                  </div>
                  {present(offer.url) ? (
                    <p className="sb-menu__ask">
                      <Button url={offer.url} ctx={ctx} tone={index === 0 ? 'strong' : 'ghost'}>
                        <Words ctx={ctx}>{askWords(offer.url)}</Words>
                      </Button>
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </>
  );
}

export function Practice(props: PracticeProps) {
  switch (props.section.part) {
    case 'thesis':
      return <ThesisTile {...props} />;
    case 'skills':
      return <Skills {...props} />;
    case 'tools':
      return <Tools {...props} />;
    case 'services':
      return <Services {...props} />;
  }
}
