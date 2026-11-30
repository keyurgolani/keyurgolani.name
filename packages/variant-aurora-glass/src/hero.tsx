import type { ReactNode } from 'react';
import type { Section } from '@portfolio/schema';
import { derivedMark, fieldMark, itemMark } from '@portfolio/kit';
import { hrefFor, type SectionRendererProps } from '@portfolio/kit/sections';
import { routeHref, type VariantRenderInput } from '@portfolio/variant-contract';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import { Lens } from './lens';
import {
  controlsOf,
  heroOf,
  leadOf,
  openingOf,
  plainInline,
  present,
  proofTiles,
  signatureSheet,
  squash,
  type Tile,
} from './model';
import {
  firstKey,
  Hidden,
  Img,
  LinkLine,
  ownId,
  Out,
  Phrase,
  readyImage,
  Tracks,
  uiLang,
  When,
  Words,
} from './parts';
import { Pane } from './surfaces/pane';
import { Sheet } from './surfaces/sheet';
import { Shingle } from './surfaces/shingle';

// The first view (brief §5.2, step 6; AG-M1, AG-M2, AG-M4, AG-S3): the
// identity pane shingled under the signature work's raised sheet, the Lens
// in the open sky at the h1's right, and the stat tiles in the pane's lower
// band. The thesis is the display line, inside the one h1, with the name
// above it at title size and the greeting a label-size eyebrow; the rest of
// the thesis is the standfirst, which is the thesis section's own frame.
// Source order is reading order: the pane, then the sheet, then the tiles,
// so a phone's first screen reaches the sheet (AG-M2); on wide screens the
// grid lays the tiles into the pane's foot.

/**
 * The thesis section's frame, which HomePage renders and the opening shows as
 * its standfirst, by render input: a server component can't take a context,
 * and the hero's renderer gets only the section and the input.
 */
const standfirsts = new WeakMap<object, ReactNode>();

/** Hands the opening its standfirst for this render. */
export function setStandfirst(input: VariantRenderInput, element: ReactNode): void {
  standfirsts.set(input, element);
}

/** The h1's id: the opening's own, so the capsule's name and the Index land on it. */
export const openingHeading = (input: Pick<VariantRenderInput, 'ids'>) =>
  ownId(input.ids.prefix, 'opening');

/** The sheet's id: the one place the signature work shows, which a band links back to (N6). */
export const signatureId = (input: Pick<VariantRenderInput, 'ids'>) =>
  ownId(input.ids.prefix, 'signature');

/** A work's own page. */
export const caseHref = (input: VariantRenderInput) => (work: { slug: string }) =>
  routeHref(input, { route: 'work', slug: work.slug });

/** The display line's marks: its source's field, derived where it's a first sentence or flattened. */
function lineMarks(input: VariantRenderInput) {
  const { line } = openingOf(input);
  const hero = heroOf(input);
  const whole = (value: string, at: readonly AddressSegment[]) =>
    leadOf(value).rest === undefined && line.text === squash(value)
      ? fieldMark(input, ...at)
      : derivedMark(input, ...at);
  switch (line.source) {
    case 'thesis':
      return whole(input.portfolio.practice!.thesis!, ['practice', 'thesis']);
    case 'hero':
      return whole(hero!.tagline!, ['sections', hero!.id, 'tagline']);
    case 'tagline':
      return fieldMark(input, 'identity', 'tagline');
    default:
      return fieldMark(input, 'identity', 'name');
  }
}

function Identity({ input, standfirst }: { input: VariantRenderInput; standfirst: ReactNode }) {
  const opening = openingOf(input);
  const hero = heroOf(input);
  // The hero's own title, when the owner gave one, heads the meta row.
  const label = hero?.title?.trim() || undefined;
  // And its subtitle, the owner's own line under it, beside the tagline.
  const subtitle = hero?.subtitle?.trim() || undefined;
  const { meta } = opening;
  const where = (
    [
      [meta.location, 'location'],
      [meta.pronouns, 'pronouns'],
    ] as const
  ).filter((part): part is readonly [string, 'location' | 'pronouns'] => Boolean(part[0]));
  // The hero's own fields: none where the opening stands without a hero.
  const heroField = (key: string) => (hero ? fieldMark(input, 'sections', hero.id, key) : {});
  const nameMarks = present(hero?.name) ? heroField('name') : fieldMark(input, 'identity', 'name');
  // The call to action's place in the hero's list, which the opening keeps without its blanks.
  const ctaAt = (cta: { label: string; url: string }) =>
    (hero?.ctas ?? []).findIndex((one) => squash(one.label) === cta.label && one.url === cta.url);
  return (
    <Pane frost className="ag-id">
      <div className="ag-id__top">
        {label || meta.tagline || subtitle || where.length > 0 ? (
          <div className="ag-id__meta" data-type-role="label">
            {label ? (
              <p className="ag-id__tagline" {...heroField('title')}>
                {label}
              </p>
            ) : null}
            {meta.tagline ? (
              <p className="ag-id__tagline" {...fieldMark(input, 'identity', 'tagline')}>
                {meta.tagline}
              </p>
            ) : null}
            {subtitle ? (
              <p className="ag-id__tagline" {...heroField('subtitle')}>
                {subtitle}
              </p>
            ) : null}
            {where.length > 0 ? (
              <p className="ag-id__where">
                {where.map(([part, key]) => (
                  <span key={part} {...fieldMark(input, 'identity', key)}>
                    {part}
                  </span>
                ))}
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="ag-id__head">
          {opening.greeting ? (
            <p className="ag-id__greet" data-type-role="label" {...heroField('greeting')}>
              {opening.greeting}
            </p>
          ) : null}
          <h1 className="ag-id__h1" id={openingHeading(input)}>
            {opening.line.source === 'name' ? (
              <span
                className="ag-id__line"
                data-type-role="display"
                data-length={opening.line.length}
                {...lineMarks(input)}
              >
                {opening.line.text}
              </span>
            ) : (
              <>
                <span className="ag-id__name" data-type-role="title" {...nameMarks}>
                  {opening.name}
                </span>
                <Hidden>: </Hidden>
                <span
                  className="ag-id__line"
                  data-type-role="display"
                  data-length={opening.line.length}
                  {...lineMarks(input)}
                >
                  {opening.line.text}
                </span>
              </>
            )}
          </h1>
        </div>
      </div>
      <div className="ag-id__body">
        {standfirst}
        {opening.lede ? (
          <p className="ag-id__lede" data-type-role="body">
            {/* The hero's tagline whole, or its rest after the first sentence, derived (I5). */}
            <Phrase
              source={opening.lede}
              input={input}
              field={
                opening.line.source === 'hero'
                  ? hero
                    ? derivedMark(input, 'sections', hero.id, 'tagline')
                    : undefined
                  : heroField('tagline')
              }
            />
          </p>
        ) : null}
        {opening.status ? (
          <p className="ag-id__status" data-type-role="body-compact">
            <span className="ag-pip" aria-hidden="true" />
            <Phrase source={opening.status} input={input} field={heroField('subtagline')} />
          </p>
        ) : null}
        {opening.ctas.length > 0 ? (
          <p className="ag-id__acts">
            {opening.ctas.map((cta) => {
              const href = hrefFor(cta.url, input);
              return (
                <a
                  key={`${cta.label}-${cta.url}`}
                  className={cta.primary ? 'ag-btn' : 'ag-link'}
                  href={href}
                  data-type-role="label"
                  {...(hero && ctaAt(cta) >= 0
                    ? {
                        ...fieldMark(input, 'sections', hero.id, 'ctas', ctaAt(cta), 'label'),
                        ...itemMark(input, 'sections', hero.id, 'ctas', ctaAt(cta)),
                      }
                    : {})}
                >
                  {cta.label}
                  <Out href={href} />
                </a>
              );
            })}
          </p>
        ) : null}
      </div>
    </Pane>
  );
}

function SignatureSheet({ input }: { input: VariantRenderInput }) {
  const sheet = signatureSheet(input, caseHref(input));
  if (!sheet) return null;
  const lang = uiLang(input.portfolio.locale);
  const { work } = sheet;
  const placed = sheet.media ? readyImage(sheet.media, input) : undefined;
  const titleId = `${signatureId(input)}--h`;
  const summary = work.summary ?? work.description;
  const summaryKey = firstKey(work, 'summary', 'description');
  const at = (...rest: (string | number)[]) => ['works', work.id, ...rest] as const;
  return (
    <Sheet
      className={placed ? 'ag-sig' : 'ag-sig ag-sig--text'}
      id={signatureId(input)}
      aria-labelledby={titleId}
      lang={work.lang}
      {...itemMark(input, ...at())}
    >
      {placed ? (
        <div className="ag-sig__media">
          <Img
            placed={placed}
            input={input}
            sizes="(min-width: 64rem) 32rem, 100vw"
            eager
            className="ag-sig__img"
          />
        </div>
      ) : null}
      <div className="ag-sig__body">
        <p className="ag-sig__kicker" data-type-role="caption">
          <Words lang={lang}>{sheet.since ? 'Signature work, since ' : 'Signature work'}</Words>
          {sheet.since ? <When raw={work.period?.start} lang={lang} /> : null}
        </p>
        <h2
          className="ag-sig__title"
          id={titleId}
          data-type-role="title"
          {...(sheet.link ? {} : fieldMark(input, ...at('title')))}
        >
          {sheet.link ? (
            <a className="ag-stretch" href={sheet.link.href} {...fieldMark(input, ...at('title'))}>
              {work.title}
              <Out href={sheet.link.href} />
            </a>
          ) : (
            work.title
          )}
        </h2>
        {summary ? (
          <p className="ag-sig__sum" data-type-role="body-compact">
            <Phrase
              source={summary}
              input={input}
              field={summaryKey ? fieldMark(input, ...at(summaryKey)) : undefined}
            />
          </p>
        ) : null}
        {[work.role, work.organization, work.publication, work.artist, work.label].some(present) ? (
          <p className="ag-sig__meta" data-type-role="caption">
            {(['role', 'organization', 'publication', 'artist', 'label'] as const)
              .filter((key) => present(work[key]))
              .map((key) => (
                <span key={work[key]} {...fieldMark(input, ...at(key))}>
                  {work[key]}
                </span>
              ))}
          </p>
        ) : null}
        {/* A release with no page of its own lists its tracks here, over the stretched link (blocker 2). */}
        {!sheet.link?.caseStudy && work.tracks?.length ? (
          <Tracks
            tracks={work.tracks}
            input={input}
            className="ag-tracks ag-sig__tracks"
            at={at('tracks')}
          />
        ) : null}
        {/* Its own links by their labels, over the sheet's stretched link; on its page they lead it. */}
        {!sheet.link?.caseStudy ? (
          <LinkLine
            links={work.links}
            input={input}
            className="ag-row__links ag-sig__links"
            at={at('links')}
          />
        ) : null}
        {sheet.link?.caseStudy ? (
          <p className="ag-sig__cue" data-type-role="label" aria-hidden="true">
            <Words lang={lang}>Read the case study</Words>
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}

/**
 * A tile's label's field: an award's title, a metric's statement where the label holds it whole
 * (derived where its stop or marks are dropped), else its title. A label cut at a comma is unmarked.
 */
function tileMarks(input: VariantRenderInput, tile: Tile) {
  const entry = input.portfolio.evidence.find((one) => one.id === tile.id);
  if (!entry) return {};
  if (entry.type === 'award' || !present(entry.statement)) {
    return fieldMark(input, 'evidence', entry.id, 'title');
  }
  if (tile.label === squash(entry.statement)) {
    return fieldMark(input, 'evidence', entry.id, 'statement');
  }
  const plain = plainInline(entry.statement)
    .replace(/[.!?。]$/u, '')
    .trim();
  return tile.label === plain ? derivedMark(input, 'evidence', entry.id, 'statement') : {};
}

function Tiles({ input }: { input: VariantRenderInput }) {
  const tiles = proofTiles(input);
  if (tiles.length === 0) return null;
  return (
    <ul className="ag-tiles" aria-label="In short" data-count={String(tiles.length)}>
      {tiles.map((tile) => (
        <li key={tile.id} className="ag-pane ag-tile" {...itemMark(input, 'evidence', tile.id)}>
          <span className="ag-tile__value ag-num" data-type-role="numeric">
            {tile.value}
          </span>{' '}
          <span className="ag-tile__label" data-type-role="label" {...tileMarks(input, tile)}>
            {tile.label}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The opening: the shingle of the identity pane and the signature sheet, the tiles and the Lens. */
export function Opening({ input }: { input: VariantRenderInput }) {
  const standfirst = standfirsts.get(input) ?? null;
  const sheet = signatureSheet(input, caseHref(input));
  const { lens } = controlsOf(input);
  const tiles = proofTiles(input).length;
  return (
    <Shingle
      className="ag-opening"
      data-sheet={sheet ? 'yes' : 'no'}
      data-tiles={tiles > 0 ? 'yes' : 'no'}
      data-lens={lens ? 'yes' : 'no'}
    >
      <Identity input={input} standfirst={standfirst} />
      <SignatureSheet input={input} />
      <Tiles input={input} />
      {lens ? <Lens prefix={input.ids.prefix} /> : null}
    </Shingle>
  );
}

/** The hero section's renderer: the opening, inside the hero's frame. */
export function HeroRenderer({
  section,
  input,
}: SectionRendererProps<Extract<Section, { kind: 'hero' }>>) {
  // The first hero is the opening; a later one (rare) shows its own words in a plain pane.
  const first = input.portfolio.sections.find((each) => each.kind === 'hero');
  if (first?.id === section.id) return <Opening input={input} />;
  return (
    <div className="ag-sec__body">
      {section.tagline ? (
        <p data-type-role="title">
          <Phrase
            source={section.tagline}
            input={input}
            field={fieldMark(input, 'sections', section.id, 'tagline')}
          />
        </p>
      ) : null}
      {section.subtagline ? (
        <p data-type-role="body">
          <Phrase
            source={section.subtagline}
            input={input}
            field={fieldMark(input, 'sections', section.id, 'subtagline')}
          />
        </p>
      ) : null}
    </div>
  );
}
