import type { ReactNode } from 'react';
import type { Hero } from '@portfolio/schema';
import { Action } from '@portfolio/appearance/primitives';
import { fieldMark, itemMark, Mark } from '@portfolio/kit';
import {
  chronologyOf,
  Heading,
  hrefFor,
  present,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { Joined, uiLang, Words } from './parts';

// The title card (redesign, scene 1): the hero as the film's opening
// frame. Under the scene's own top bar, the picture holds the name set to
// fill the measure at its optical centre, the dossier's one display
// exception (T3), with four credits on its corners; the first call to
// action is the one start action, on the lower credit line, and any other
// reads quietly beside it. The lower matte runs the tagline and the
// subtagline as subtitles. The frame and its bars are the scene's
// (scene.tsx); this is the hero's own content.

/** The role the portfolio's chronology says is current: the first entry with no end, else none. */
export function currentRole(input: VariantRenderInput): string | undefined {
  return currentEntry(input)?.title;
}

/** The chronology entry currentRole() names. */
export function currentEntry(input: VariantRenderInput) {
  const entries = input.portfolio.sections.flatMap((section) => chronologyOf(section, input));
  return entries.find((entry) => entry.kind === 'role' && entry.period?.end === undefined);
}

/** The current role's title, its field's and its entry's marks in a preview render, the string in a public one. */
export function CurrentRole({ input }: { input: VariantRenderInput }) {
  const entry = currentEntry(input);
  if (!entry) return null;
  return (
    <Mark input={input} at={['chronology', entry.id, 'title']} item={['chronology', entry.id]}>
      {entry.title}
    </Mark>
  );
}

/** Two credits, one at each end of a row: a row with neither is left out. */
function Credits({
  start,
  end,
  marks = {},
}: {
  start?: string;
  end?: string;
  /** Each credit's field marks, in a preview render. */
  marks?: {
    readonly start?: Readonly<Record<string, string>>;
    readonly end?: Readonly<Record<string, string>>;
  };
}) {
  if (!present(start) && !present(end)) return null;
  return (
    <p className="hc-card__credits" data-type-role="label">
      <span {...(present(start) ? marks.start : {})}>{start}</span>
      <span {...(present(end) ? marks.end : {})}>{end}</span>
    </p>
  );
}

export function TitleCard({ section, input, level }: SectionRendererProps<Hero>) {
  const { identity } = input.portfolio;
  const name = present(section.name) ? section.name : identity.name;
  // The identity's tagline is a corner credit when the hero has a tagline of its own.
  const tagline = present(section.tagline) ? section.tagline : identity.tagline;
  const credit = present(section.tagline) ? identity.tagline : undefined;
  // The hero's own actions, as the concept pairs them: the first the start action, the next beside it.
  const ctas = section.ctas ?? [];
  // An action to the portfolio's résumé keeps the owner's own label ("Download CV"), only accented
  // where it's the bare word, so "Resume" isn't read as playback; with no label it's the credits' word.
  const resume = new Set(
    [...input.portfolio.links, ...(input.portfolio.contact?.links ?? [])]
      .filter((link) => link.platform === 'resume')
      .map((link) => link.url),
  );
  const lang = uiLang(input.portfolio.locale);
  const labelOf = (link: (typeof ctas)[number]): ReactNode => {
    const own = present(link.label) ? link.label.trim() : undefined;
    if (!resume.has(link.url)) return own ?? link.url;
    if (own && own.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase() !== 'resume') return own;
    return <Words lang={own ? undefined : lang}>Résumé</Words>;
  };
  return (
    <>
      <div className="hc-card">
        {/* The hero's own title is its label, the first credit; the identity's tagline then reads at the foot. */}
        <Credits
          start={present(section.title) ? section.title : credit}
          end={identity.location}
          marks={{
            start: present(section.title)
              ? fieldMark(input, 'sections', section.id, 'title')
              : fieldMark(input, 'identity', 'tagline'),
            end: fieldMark(input, 'identity', 'location'),
          }}
        />
        <Heading
          level={level}
          className="hc-card__name"
          field={
            present(section.name)
              ? fieldMark(input, 'sections', section.id, 'name')
              : fieldMark(input, 'identity', 'name')
          }
        >
          {name}
        </Heading>
        <div className="hc-card__foot" data-type-role="label">
          <span>
            <Joined
              input={input}
              parts={[
                [present(section.title) ? credit : undefined, ['identity', 'tagline']],
                [identity.pronouns, ['identity', 'pronouns']],
              ]}
            />
          </span>
          {ctas.length > 0 ? (
            <ul className="hc-card__actions" role="list">
              {ctas.map((link, index) => (
                <li key={index} {...itemMark(input, 'sections', section.id, 'ctas', index)}>
                  <Action
                    href={hrefFor(link.url, input)}
                    emphasis={index === 0 ? 'primary' : 'secondary'}
                  >
                    {typeof labelOf(link) === 'string' && present(link.label) ? (
                      <Mark input={input} at={['sections', section.id, 'ctas', index, 'label']}>
                        {labelOf(link)}
                      </Mark>
                    ) : (
                      labelOf(link)
                    )}
                  </Action>
                </li>
              ))}
            </ul>
          ) : null}
          <span>
            <CurrentRole input={input} />
          </span>
        </div>
      </div>
      {present(tagline) || present(section.subtagline) ? (
        <div className="hc-card__subtitles">
          {present(tagline) ? (
            <p
              className="hc-card__tagline"
              data-type-role="title"
              {...(present(section.tagline)
                ? fieldMark(input, 'sections', section.id, 'tagline')
                : fieldMark(input, 'identity', 'tagline'))}
            >
              {tagline}
            </p>
          ) : null}
          {present(section.subtagline) ? (
            <p
              className="hc-card__subtagline"
              data-type-role="body"
              {...fieldMark(input, 'sections', section.id, 'subtagline')}
            >
              {section.subtagline}
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
