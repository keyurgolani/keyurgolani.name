import type { ReactNode } from 'react';
import { derivedMark, fieldMark, itemMark, Mark } from '@portfolio/kit';
import { hrefFor, type SectionOf, type SectionRendererProps } from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import {
  currentRole,
  firstSentence,
  heroOf,
  plainInline,
  planOf,
  present,
  squash,
  whoOf,
  type Panel,
} from '../model';
import { Fields, type FieldMarks, type Marks } from '../parts';
import { headingId } from './panel';

/** The field a line of panel 1 shows: the thesis (derived, its first sentence), or a tagline. */
function lineMarks(input: VariantRenderInput, text: string | undefined): FieldMarks {
  if (text === undefined) return {};
  const { identity, practice } = input.portfolio;
  const hero = heroOf(input);
  if (present(practice?.thesis) && firstSentence(plainInline(practice.thesis)).lead === text) {
    return text === squash(practice.thesis)
      ? fieldMark(input, 'practice', 'thesis')
      : derivedMark(input, 'practice', 'thesis');
  }
  if (hero && present(hero.tagline) && squash(hero.tagline) === text) {
    return fieldMark(input, 'sections', hero.id, 'tagline');
  }
  if (present(identity.tagline) && squash(identity.tagline) === text) {
    return fieldMark(input, 'identity', 'tagline');
  }
  return {};
}

/**
 * An aside line's marks, by what it is: the hero's subtitle or subtagline; the current role, its
 * entry's item and its title and organization each in its Mark; the place and pronouns.
 */
function asideOf(input: VariantRenderInput, line: string): { marks: Marks; node?: ReactNode } {
  const { identity } = input.portfolio;
  const hero = heroOf(input);
  if (hero && present(hero.subtitle) && squash(hero.subtitle) === line) {
    return { marks: fieldMark(input, 'sections', hero.id, 'subtitle') };
  }
  if (hero && present(hero.subtagline) && squash(hero.subtagline) === line) {
    return { marks: fieldMark(input, 'sections', hero.id, 'subtagline') };
  }
  const role = currentRole(input);
  if (role && [role.title, role.organization].filter(present).map(squash).join(', ') === line) {
    return {
      marks: itemMark(input, 'chronology', role.id),
      node: input.marks ? (
        <Fields
          input={input}
          parts={[
            [
              present(role.title) ? squash(role.title) : undefined,
              ['chronology', role.id, 'title'],
            ],
            [
              present(role.organization) ? squash(role.organization) : undefined,
              ['chronology', role.id, 'organization'],
            ],
          ]}
        />
      ) : undefined,
    };
  }
  const where = present(identity.location) ? squash(identity.location) : undefined;
  const pronouns = present(identity.pronouns) ? squash(identity.pronouns) : undefined;
  if (where && pronouns && line === `${where} (${pronouns})`) {
    return {
      marks: {},
      node: input.marks ? (
        <>
          <Mark input={input} at={['identity', 'location']}>
            {where}
          </Mark>
          {' ('}
          <Mark input={input} at={['identity', 'pronouns']}>
            {pronouns}
          </Mark>
          {')'}
        </>
      ) : undefined,
    };
  }
  if (where === line) return { marks: fieldMark(input, 'identity', 'location') };
  if (pronouns === line) return { marks: fieldMark(input, 'identity', 'pronouns') };
  return { marks: {} };
}

// Panel 1, Who (brief §5.7; SG-M1): the h1 holds the name at title size
// and the thesis as the panel's single display line; the lede sits under it
// at title size, and the aside beside it holds the subtagline, the current
// role and the place. Four sizes in the first view at most (T1): display,
// title, body, and the counter's.

/** The panel-1 answer, from the identity, the hero and the thesis alone. */
export function Who({ input, panel }: { input: VariantRenderInput; panel: Panel }) {
  const who = whoOf(input);
  const name = squash(input.portfolio.identity.name);
  const hero = panel.section?.kind === 'hero' ? panel.section : undefined;
  // The hero's subtitle leads the aside. Its calls to action are in Contents, in his words
  // (heroCtasOf), so panel 1 keeps its one action (SG-M3).
  const aside = [present(hero?.subtitle) ? squash(hero.subtitle) : undefined, ...who.aside].filter(
    present,
  );
  return (
    <>
      <h1
        className="sg-who__h"
        id={headingId(input, panel)}
        tabIndex={-1}
        data-sg-heading=""
        data-sg-rise="lead"
      >
        <span
          className="sg-who__name"
          data-type-role="title"
          {...fieldMark(input, 'identity', 'name')}
        >
          {name}
        </span>
        {who.line ? (
          <>
            {/* A sentence break for the h1's text, which the layout sets on its own line. */}
            <span className="sg-hidden">. </span>
            <span
              className="sg-who__line"
              data-type-role="display"
              data-length={who.lineClass}
              {...lineMarks(input, who.line)}
            >
              {who.line}
            </span>
          </>
        ) : null}
      </h1>
      {who.lede ? (
        <p
          className="sg-who__lede"
          data-type-role="title"
          data-sg-rise="support"
          {...lineMarks(input, who.lede)}
        >
          {who.lede}
        </p>
      ) : null}
      {aside.length > 0 ? (
        <div className="sg-who__aside" data-type-role="body" data-sg-rise="meta">
          {aside.map((line) => {
            const { marks, node } = asideOf(input, line);
            return (
              <p key={line} {...marks}>
                {node ?? line}
              </p>
            );
          })}
        </div>
      ) : null}
    </>
  );
}

/**
 * The hero kind: panel 1's answer for the first hero; any other hero, in
 * the record, as its lines and its calls to action.
 */
export function HeroRenderer({ section, input }: SectionRendererProps<SectionOf<'hero'>>) {
  const panel = planOf(input).panelOf.get(section.id);
  if (panel) return <Who input={input} panel={panel} />;
  const lines = (['name', 'tagline', 'subtagline'] as const)
    .filter((key) => present(section[key]))
    .map((key) => ({ key, line: squash(section[key]!) }));
  const ctas = section.ctas ?? [];
  return (
    <div className="sg-rec__lines" data-type-role="body">
      {lines.map(({ key, line }) => (
        <p key={line} {...fieldMark(input, 'sections', section.id, key)}>
          {line}
        </p>
      ))}
      {ctas.length > 0 ? (
        <ul className="sg-rec__links" role="list">
          {ctas.map((cta, index) => (
            <li key={cta.url} {...itemMark(input, 'sections', section.id, 'ctas', index)}>
              <a
                href={hrefFor(cta.url.trim(), input)}
                {...fieldMark(input, 'sections', section.id, 'ctas', index, 'label')}
              >
                {squash(cta.label)}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
