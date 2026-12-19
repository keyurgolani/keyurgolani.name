import { Fragment } from 'react';
import { derivedMark, fieldMark, itemMark, Mark } from '@portfolio/kit';
import { After, Joined } from '../parts';
import {
  LabeledDate,
  MaybeLink,
  present,
  renderContext,
  RichText,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import { EntranceThesis } from '../entrance';
import { firstParagraph } from '../layout';
import { atelierModel } from '../model';
import { CheckLabel, CheckLabels } from './labels';
import { SectionTitle } from './title';

// The practice gallery (redesign, stream C, OA-S2): the thesis as the wall
// statement beside the gallery's signage, then the studio's notes as the
// gallery's checklist of wall labels, numbered through it. Each group of
// skills and tools is a label, its name over its items joined in one line,
// never a row of chips; each service is a label with its terms; and each
// thing the owner is focused on, or about them, is a label of its own. The
// lede is the analytical column's prose, and now is a dated notice.

/** The part of the practice the section names. */
export function PracticeSection({
  section,
  input,
  level,
}: SectionRendererProps<SectionOf<'practice'>>) {
  const ctx = renderContext(input, section, level);
  const practice = input.portfolio.practice;
  // The entrance's thesis is its room title, on the wall.
  if (atelierModel(input).thesis?.id === section.id) {
    return (
      <EntranceThesis
        input={input}
        label={section.title}
        labelMarks={fieldMark(input, 'sections', section.id, 'title')}
      />
    );
  }
  if (section.part === 'thesis') {
    // Any other thesis hangs in Practice: its title, then the statement.
    return (
      <>
        <SectionTitle section={section} ctx={ctx} />
        {present(practice?.thesis) ? (
          <div className="oa-statement" data-type-role="headline">
            <RichText
              source={practice.thesis}
              input={input}
              field={fieldMark(input, 'practice', 'thesis')}
            />
          </div>
        ) : null}
      </>
    );
  }
  if (section.part === 'services') {
    // Each service is a label: its name, what it is, what it covers, and its terms.
    const items = (practice?.services ?? []).flatMap((group, groupIndex) =>
      group.items.map((item, itemIndex) => ({ group, item, groupIndex, itemIndex })),
    );
    return (
      <>
        <SectionTitle section={section} ctx={ctx} />
        <CheckLabels>
          {items.map(({ group, item, groupIndex, itemIndex }, index) => {
            const at = ['practice', 'services', groupIndex, 'items', itemIndex] as const;
            return (
              <CheckLabel
                key={index}
                marks={{
                  ...itemMark(input, 'practice', 'services', groupIndex),
                  ...itemMark(input, ...at),
                }}
                titleMarks={fieldMark(input, ...at, 'name')}
                title={
                  <MaybeLink url={item.url} ctx={ctx}>
                    {item.name}
                  </MaybeLink>
                }
                lines={[
                  present(group.name) ? (
                    <Mark
                      key="group"
                      input={input}
                      at={['practice', 'services', groupIndex, 'name']}
                    >
                      {group.name}
                    </Mark>
                  ) : undefined,
                  present(item.description) ? (
                    <RichText
                      key="what"
                      source={item.description}
                      input={input}
                      field={fieldMark(input, ...at, 'description')}
                    />
                  ) : undefined,
                  item.highlights?.length ? (
                    <Joined
                      key="highlights"
                      input={input}
                      separator=", "
                      parts={item.highlights.map(
                        (text, line) => [text, [...at, 'highlights', line]] as const,
                      )}
                    />
                  ) : undefined,
                  present(item.pricing) ? (
                    <Mark key="pricing" input={input} at={[...at, 'pricing']}>
                      {item.pricing}
                    </Mark>
                  ) : undefined,
                ]}
              />
            );
          })}
        </CheckLabels>
      </>
    );
  }
  const groups = section.part === 'skills' ? (practice?.skills ?? []) : (practice?.tools ?? []);
  // Each group of materials is a label: its name, then its items in one line, never a row of chips.
  return (
    <>
      <SectionTitle section={section} ctx={ctx} />
      <CheckLabels>
        {groups.map((group, index) => {
          const part = section.part === 'skills' ? 'skills' : 'tools';
          return (
            <CheckLabel
              key={index}
              marks={itemMark(input, 'practice', part, index)}
              titleMarks={
                present(group.name) ? fieldMark(input, 'practice', part, index, 'name') : undefined
              }
              title={present(group.name) ? group.name : ''}
              lines={[
                group.items.map((item, itemIndex) => (
                  <Fragment key={itemIndex}>
                    {itemIndex > 0 ? ', ' : null}
                    {typeof item === 'string' ? (
                      <Mark input={input} at={['practice', part, index, 'items', itemIndex]}>
                        {item}
                      </Mark>
                    ) : (
                      <Mark input={input} item={['practice', part, index, 'items', itemIndex]}>
                        <Mark
                          input={input}
                          at={['practice', part, index, 'items', itemIndex, 'name']}
                        >
                          <MaybeLink url={item.url} ctx={ctx}>
                            {item.name}
                          </MaybeLink>
                        </Mark>
                        {present(item.version) ? (
                          <After
                            input={input}
                            separator=" "
                            text={item.version}
                            at={['practice', part, index, 'items', itemIndex, 'version']}
                          />
                        ) : null}
                      </Mark>
                    )}
                  </Fragment>
                )),
              ]}
            />
          );
        })}
      </CheckLabels>
    </>
  );
}

/** The lede: the analytical column's prose. */
export function LedeSection({ section, input, level }: SectionRendererProps<SectionOf<'lede'>>) {
  const ctx = renderContext(input, section, level);
  // Practice's summary is the words' first paragraph; the rest reads in the whole practice (home.tsx).
  const summary = atelierModel(input).halls.get('about')?.lead[0]?.id === section.id;
  return (
    <>
      <SectionTitle section={section} ctx={ctx} />
      <RichText
        source={summary ? firstParagraph(section.body).first : section.body}
        className="oa-prose"
        input={input}
        // The body's first paragraph, in the About hall's lead, derived unless it's the whole body.
        field={(!summary || firstParagraph(section.body).first === section.body
          ? fieldMark
          : derivedMark)(input, 'sections', section.id, 'body')}
      />
    </>
  );
}

/** What the owner is doing now, as of the date they give: a dated notice. */
export function NowSection({ section, input, level }: SectionRendererProps<SectionOf<'now'>>) {
  const ctx = renderContext(input, section, level);
  return (
    <>
      <SectionTitle section={section} ctx={ctx} />
      {section.asOf !== undefined ? (
        <p className="oa-dateline" data-type-role="label">
          <LabeledDate label="As of" raw={section.asOf} ctx={ctx} />
        </p>
      ) : null}
      <RichText
        source={section.body}
        className="oa-prose"
        input={input}
        field={fieldMark(input, 'sections', section.id, 'body')}
      />
    </>
  );
}

/** A short list the owner writes out, what they're focused on or things about them: a label to each, numbered. */
export function ShortList({
  section,
  input,
  level,
}: SectionRendererProps<SectionOf<'focus'> | SectionOf<'fun-facts'>>) {
  const ctx = renderContext(input, section, level);
  return (
    <>
      <SectionTitle section={section} ctx={ctx} />
      <CheckLabels>
        {section.items.map((item, index) =>
          present(item) ? (
            <CheckLabel
              key={index}
              title={item}
              lines={[]}
              titleMarks={fieldMark(input, 'sections', section.id, 'items', index)}
            />
          ) : null,
        )}
      </CheckLabels>
    </>
  );
}
