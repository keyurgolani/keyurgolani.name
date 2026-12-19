import type { Section } from '@portfolio/schema';
import { hrefFor, type SectionRendererProps } from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import type { CSSProperties } from 'react';
import { derivedMark, fieldMark, itemMark, Mark } from '@portfolio/kit';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import {
  asideFit,
  heroOf,
  ownerName,
  posterLede,
  posterLine,
  present,
  wordClass,
  wordFit,
} from './model';
import { Hidden, ownId, Paren, Phrase } from './parts';
import { SelectedIndex } from './selected-index';

// The poster (brief §5.1, component 3): the thesis at the 6rem ceiling in
// uppercase, the aside in the quote role at the end of its last line, a
// 1.5 px rule, then the lede, the positioning line and one call to action
// on the left and the selected index, the proof, on the right. Imageless
// (S3): the index's thumbnails are the only pictures in the first view.

type Hero = Extract<Section, { kind: 'hero' }>;

/** The id of the poster's h1, which its section is labelled by. */
export const posterHeading = (input: VariantRenderInput) => ownId(input.ids.prefix, 'poster');

/**
 * The field the poster line comes from, and whether it's set word for word: the thesis's first
 * sentence and the hero's tagline's are derived; the identity's tagline and the name are its field's.
 * None where an aside was cut from it (a cut value stays unmarked).
 */
function lineMarks(input: VariantRenderInput): Readonly<Record<string, string>> {
  const line = posterLine(input);
  if (line.aside?.source === 'authored') return {};
  const hero = heroOf(input);
  const at: { [source: string]: readonly AddressSegment[] | undefined } = {
    thesis: ['practice', 'thesis'],
    hero: hero ? ['sections', hero.id, 'tagline'] : undefined,
    tagline: ['identity', 'tagline'],
    name: present(hero?.name) ? ['sections', hero.id, 'name'] : ['identity', 'name'],
  };
  const field = at[line.source];
  if (!field) return {};
  const value =
    line.source === 'thesis'
      ? input.portfolio.practice?.thesis
      : line.source === 'hero'
        ? hero?.tagline
        : line.source === 'tagline'
          ? input.portfolio.identity.tagline
          : present(hero?.name)
            ? hero.name
            : input.portfolio.identity.name;
  return line.text === value ? fieldMark(input, ...field) : derivedMark(input, ...field);
}

/** The poster's body: the h1 and everything under its rule. */
export function Poster({ input }: { input: VariantRenderInput }) {
  const line = posterLine(input);
  const { lede, subtitle, position } = posterLede(input);
  const own = ownerName(input);
  const heroName =
    own !== input.portfolio.identity.name.replace(/\s+/g, ' ').trim() ? own : undefined;
  const hero = heroOf(input);
  const ctas = (hero?.ctas ?? []).flatMap((cta, index) =>
    present(cta.label) ? [{ ...cta, index }] : [],
  );
  const [first, ...rest] = ctas;
  // A call to action's label and its item, in a preview render.
  const ctaMarks = (index: number) =>
    hero
      ? {
          ...fieldMark(input, 'sections', hero.id, 'ctas', index, 'label'),
          ...itemMark(input, 'sections', hero.id, 'ctas', index),
        }
      : {};
  return (
    <div className="ss-grid ss-poster__grid">
      <h1
        className="ss-poster__line"
        id={posterHeading(input)}
        data-length={line.length}
        data-word={line.length === 'long' ? undefined : wordClass(line.text)}
        style={line.length !== 'long' ? (wordFit(line.text) as CSSProperties) : undefined}
      >
        {/* SS-M5: the name leads the h1 for the outline and search, visible in the masthead. */}
        {/* The hero's own name, where it gives one other than the identity's (which the
            masthead sets), is the poster's first line; else the name leads the h1 unseen. */}
        {line.namePrefix && heroName ? (
          <>
            <span
              className="ss-poster__name"
              data-type-role="title"
              {...(hero ? derivedMark(input, 'sections', hero.id, 'name') : {})}
            >
              {heroName}
            </span>
            <Hidden>{': '}</Hidden>
          </>
        ) : line.namePrefix ? (
          <Hidden>
            {input.marks ? (
              <>
                <Mark input={input} at={['identity', 'name']}>
                  {input.portfolio.identity.name}
                </Mark>
                {': '}
              </>
            ) : (
              `${input.portfolio.identity.name}: `
            )}
          </Hidden>
        ) : null}
        <span className="ss-poster__text" data-type-role="display" {...lineMarks(input)}>
          {line.text}
        </span>
        {line.aside ? (
          <>
            {' '}
            <Paren
              signal
              className="ss-poster__aside"
              style={asideFit(line.aside.text) as CSSProperties}
            >
              {line.aside.source === 'tagline' ? (
                <Mark
                  input={input}
                  at={['identity', 'tagline']}
                  derived={line.aside.text !== input.portfolio.identity.tagline}
                >
                  {line.aside.text}
                </Mark>
              ) : (
                line.aside.text
              )}
            </Paren>
            {line.tail ? <span data-type-role="display">{line.tail}</span> : null}
          </>
        ) : null}
      </h1>
      <div className="ss-poster__left">
        {lede ? (
          <p className="ss-poster__lede" data-type-role="quote">
            <Phrase
              source={lede}
              input={input}
              {...(hero ? { at: ['sections', hero.id, 'tagline'] } : {})}
            />
          </p>
        ) : null}
        {subtitle ? (
          <p className="ss-poster__position" data-type-role="body">
            <Phrase
              source={subtitle}
              input={input}
              {...(hero ? { at: ['sections', hero.id, 'subtitle'] } : {})}
            />
          </p>
        ) : null}
        {position ? (
          <p className="ss-poster__position" data-type-role="body">
            <Phrase
              source={position}
              input={input}
              {...(hero ? { at: ['sections', hero.id, 'subtagline'] } : {})}
            />
          </p>
        ) : null}
        {first ? (
          <p className="ss-poster__ctas">
            <a
              className="ss-cta"
              href={hrefFor(first.url, input)}
              data-type-role="title"
              {...ctaMarks(first.index)}
            >
              {first.label}
            </a>
            {rest.map((cta) => (
              <a
                key={cta.url}
                href={hrefFor(cta.url, input)}
                data-type-role="body"
                {...ctaMarks(cta.index)}
              >
                {cta.label}
              </a>
            ))}
          </p>
        ) : null}
      </div>
      <SelectedIndex input={input} />
    </div>
  );
}

/** The hero's renderer: the poster. */
export function HeroRenderer({ input }: SectionRendererProps<Hero>) {
  return <Poster input={input} />;
}
