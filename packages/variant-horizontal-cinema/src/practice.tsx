import type { ReactNode } from 'react';
import { derivedMark, fieldMark, itemMark, Mark, type MarkInput } from '@portfolio/kit';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import {
  deeper,
  Heading,
  MaybeLink,
  present,
  renderContext,
  RichText,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import { firstSentence, Joined } from './parts';
import { SectionHead } from './words';

// The practice (redesign): the part a section names, set as the film sets
// words. The thesis is the scene's one dominant line, its first sentence at
// display size with the rest beneath at a reading measure. Skills, tools,
// and services are named rows, each group's name at the start of its row
// and what it holds after it in plain words, never a cloud of chips.

type Section = SectionOf<'practice'>;

/** One named row: the group's name, its description, then what it holds. */
function Row({
  name,
  description,
  level,
  input,
  at,
  children,
}: {
  name?: string;
  description?: string;
  level: Parameters<typeof Heading>[0]['level'];
  input: MarkInput;
  /** The group's address, for its item and fields' marks. */
  at: readonly AddressSegment[];
  children: ReactNode;
}) {
  return (
    <li className="hc-practice__row" {...itemMark(input, ...at)}>
      {present(name) ? (
        <Heading level={level} className="hc-practice__name">
          <span data-type-role="label" {...fieldMark(input, ...at, 'name')}>
            {name}
          </span>
        </Heading>
      ) : null}
      <div className="hc-practice__held">
        {present(description) ? (
          <p
            className="hc-practice__description"
            data-type-role="body-compact"
            {...fieldMark(input, ...at, 'description')}
          >
            {description}
          </p>
        ) : null}
        {children}
      </div>
    </li>
  );
}

export function PracticeSection({ section, input, level }: SectionRendererProps<Section>) {
  const ctx = renderContext(input, section, level);
  const practice = input.portfolio.practice;
  const inner = deeper(ctx.itemLevel);
  const head = (
    <SectionHead
      input={input}
      section={section}
      level={level}
      role={section.part === 'thesis' ? 'label' : 'headline'}
    />
  );
  switch (section.part) {
    case 'thesis': {
      if (!present(practice?.thesis)) return head;
      const { lead, rest } = firstSentence(practice.thesis);
      return (
        <>
          {head}
          {/* The first sentence carries the thesis, derived unless it's the whole; the rest too, derived. */}
          <div className="hc-practice__thesis" data-type-role="display">
            <RichText
              source={lead}
              input={input}
              field={
                lead === practice.thesis
                  ? fieldMark(input, 'practice', 'thesis')
                  : derivedMark(input, 'practice', 'thesis')
              }
            />
          </div>
          {rest ? (
            <RichText
              source={rest}
              className="hc-practice__rest"
              input={input}
              field={derivedMark(input, 'practice', 'thesis')}
            />
          ) : null}
        </>
      );
    }
    case 'skills':
      return (
        <>
          {head}
          <ul className="hc-practice" role="list">
            {(practice?.skills ?? []).map((group, index) => (
              <Row
                key={index}
                name={group.name}
                description={group.description}
                level={ctx.itemLevel}
                input={input}
                at={['practice', 'skills', index]}
              >
                <p data-type-role="body">
                  <Joined
                    blanks
                    input={input}
                    parts={group.items.map((item, item_) => [
                      item,
                      ['practice', 'skills', index, 'items', item_],
                    ])}
                  />
                </p>
              </Row>
            ))}
          </ul>
        </>
      );
    case 'tools':
      return (
        <>
          {head}
          <ul className="hc-practice" role="list">
            {(practice?.tools ?? []).map((group, index) => (
              <Row
                key={index}
                name={group.name}
                description={group.description}
                level={ctx.itemLevel}
                input={input}
                at={['practice', 'tools', index]}
              >
                <p data-type-role="body">
                  {group.items.map((item, itemIndex) => {
                    const at = ['practice', 'tools', index, 'items', itemIndex] as const;
                    return (
                      <span key={itemIndex} {...itemMark(input, ...at)}>
                        {itemIndex > 0 ? ', ' : null}
                        <Mark input={input} at={[...at, 'name']}>
                          <MaybeLink url={present(item.url) ? item.url : undefined} ctx={ctx}>
                            {item.name}
                          </MaybeLink>
                        </Mark>
                        {present(item.version) ? (
                          input.marks ? (
                            <>
                              {' '}
                              <Mark input={input} at={[...at, 'version']}>
                                {item.version}
                              </Mark>
                            </>
                          ) : (
                            ` ${item.version}`
                          )
                        ) : null}
                      </span>
                    );
                  })}
                </p>
              </Row>
            ))}
          </ul>
        </>
      );
    case 'services':
      return (
        <>
          {head}
          <ul className="hc-practice" role="list">
            {(practice?.services ?? []).map((group, index) => (
              <Row
                key={index}
                name={group.name}
                description={group.description}
                level={ctx.itemLevel}
                input={input}
                at={['practice', 'services', index]}
              >
                <ul className="hc-practice__services" role="list">
                  {group.items.map((item, itemIndex) => {
                    const at = ['practice', 'services', index, 'items', itemIndex] as const;
                    return (
                      <li key={itemIndex} {...itemMark(input, ...at)}>
                        <Heading
                          level={present(group.name) ? inner : ctx.itemLevel}
                          className="hc-practice__service"
                        >
                          <span data-type-role="title" {...fieldMark(input, ...at, 'name')}>
                            <MaybeLink url={present(item.url) ? item.url : undefined} ctx={ctx}>
                              {item.name}
                            </MaybeLink>
                          </span>
                        </Heading>
                        {present(item.pricing) ? (
                          <p
                            className="hc-practice__pricing"
                            data-type-role="label"
                            {...fieldMark(input, ...at, 'pricing')}
                          >
                            {item.pricing}
                          </p>
                        ) : null}
                        {present(item.description) ? (
                          <RichText
                            source={item.description}
                            className="hc-practice__rest"
                            input={input}
                            field={fieldMark(input, ...at, 'description')}
                          />
                        ) : null}
                        {item.highlights?.length ? (
                          <p className="hc-practice__description" data-type-role="body-compact">
                            <Joined
                              blanks
                              input={input}
                              parts={item.highlights.map((text, which) => [
                                text,
                                [...at, 'highlights', which],
                              ])}
                            />
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </Row>
            ))}
          </ul>
        </>
      );
    default:
      return head;
  }
}
