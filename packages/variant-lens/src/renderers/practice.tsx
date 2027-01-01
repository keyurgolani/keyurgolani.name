import type { ReactNode } from 'react';
import { fieldMark, itemMark, Mark } from '@portfolio/kit';
import type { Practice as PracticeRecord } from '@portfolio/schema';
import {
  deeper,
  MaybeLink,
  present,
  renderContext,
  RichText,
  type RenderContext,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import { ItemTitle, Listed, Points, SectionHead, type Address } from '../parts';

type Part = 'skills' | 'tools' | 'services';
type Groups<P extends Part> = NonNullable<PracticeRecord[P]>;

/** One part's groups: each its name and description where it has them, then its items, a level down when it's named. */
function PracticeGroups<P extends Part>({
  part,
  groups,
  ctx,
  children,
}: {
  readonly part: P;
  readonly groups: Groups<P>;
  readonly ctx: RenderContext;
  readonly children: (group: Groups<P>[number], at: Address, inner: RenderContext) => ReactNode;
}) {
  const { input } = ctx;
  return (
    <ul className="pf-groups" role="list">
      {groups.map((group, index) => {
        const at = ['practice', part, index] as const;
        const inner = present(group.name) ? { ...ctx, itemLevel: deeper(ctx.itemLevel) } : ctx;
        return (
          <li key={index} className="pf-group" {...itemMark(input, ...at)}>
            <ItemTitle
              text={group.name}
              at={[...at, 'name']}
              ctx={ctx}
              className="pf-group__title"
            />
            {present(group.description) ? (
              <p {...fieldMark(input, ...at, 'description')}>{group.description}</p>
            ) : null}
            {children(group, [...at, 'items'], inner)}
          </li>
        );
      })}
    </ul>
  );
}

function Skills({
  groups,
  ctx,
}: {
  readonly groups: Groups<'skills'>;
  readonly ctx: RenderContext;
}) {
  return (
    <PracticeGroups part="skills" groups={groups} ctx={ctx}>
      {({ items }, at) =>
        items.some(present) ? (
          <p className="pf-labels">
            <Listed ctx={ctx} items={items} at={at} style="narrow" />
          </p>
        ) : null
      }
    </PracticeGroups>
  );
}

function Tools({ groups, ctx }: { readonly groups: Groups<'tools'>; readonly ctx: RenderContext }) {
  const { input } = ctx;
  return (
    <PracticeGroups part="tools" groups={groups} ctx={ctx}>
      {({ items }, at) => (
        <ul className="pf-tags" role="list">
          {items.map(({ name, url, version }, index) => (
            <li key={index} {...itemMark(input, ...at, index)}>
              <Mark input={input} at={[...at, index, 'name']}>
                <MaybeLink url={url} ctx={ctx}>
                  {name}
                </MaybeLink>
              </Mark>
              {present(version) ? (
                <>
                  {' '}
                  <span className="pf-version" {...fieldMark(input, ...at, index, 'version')}>
                    {version}
                  </span>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </PracticeGroups>
  );
}

function Services({
  groups,
  ctx,
}: {
  readonly groups: Groups<'services'>;
  readonly ctx: RenderContext;
}) {
  const { input } = ctx;
  return (
    <PracticeGroups part="services" groups={groups} ctx={ctx}>
      {({ items }, at, inner) => (
        <ul className="pf-list" role="list">
          {items.map((item, index) => {
            const own = [...at, index];
            return (
              <li key={index} className="pf-item" {...itemMark(input, ...own)}>
                <ItemTitle text={item.name} at={[...own, 'name']} url={item.url} ctx={inner} />
                {present(item.pricing) ? (
                  <p className="pf-pricing" {...fieldMark(input, ...own, 'pricing')}>
                    {item.pricing}
                  </p>
                ) : null}
                {present(item.description) ? (
                  <RichText
                    source={item.description}
                    input={input}
                    field={fieldMark(input, ...own, 'description')}
                  />
                ) : null}
                <Points input={input} items={item.highlights} at={[...own, 'highlights']} />
              </li>
            );
          })}
        </ul>
      )}
    </PracticeGroups>
  );
}

/** The part of the practice the section names: the thesis as words, or its groups of skills, tools or services. */
export function Practice({ section, input, level }: SectionRendererProps<SectionOf<'practice'>>) {
  const ctx = renderContext(input, section, level);
  const { thesis, skills, tools, services } = input.portfolio.practice ?? {};
  return (
    <>
      <SectionHead section={section} ctx={ctx} />
      {section.part === 'thesis' && present(thesis) ? (
        <RichText
          source={thesis}
          className="pf-thesis"
          input={input}
          field={fieldMark(input, 'practice', 'thesis')}
        />
      ) : null}
      {section.part === 'skills' && skills ? <Skills groups={skills} ctx={ctx} /> : null}
      {section.part === 'tools' && tools ? <Tools groups={tools} ctx={ctx} /> : null}
      {section.part === 'services' && services ? <Services groups={services} ctx={ctx} /> : null}
    </>
  );
}
