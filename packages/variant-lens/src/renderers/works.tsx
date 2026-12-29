import {
  fieldMark,
  formatEpisodeDuration,
  formatTrackDuration,
  itemMark,
  Mark,
} from '@portfolio/kit';
import type { Work } from '@portfolio/schema';
import {
  DateText,
  deeper,
  evidenceByIds,
  formatFigure,
  formatMinutes,
  Heading,
  hrefFor,
  isArchived,
  isRoutedWork,
  isSignature,
  MaybeLink,
  MediaFigure,
  PeriodText,
  placedMedia,
  present,
  recordAnchor,
  renderContext,
  RichText,
  sameTarget,
  Ui,
  worksOf,
  type RenderContext,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import { routeHref, type VariantRenderInput } from '@portfolio/variant-contract';
import { workFits } from '../lens';
import { lengthy, longWorded } from '../long-words';
import {
  Facts,
  Gallery,
  ItemTitle,
  labelled,
  LinkRow,
  linksAt,
  Listed,
  Points,
  recordContext,
  said,
  SectionHead,
  shown,
} from '../parts';
import { wholeWords } from '../whole';
import { Card, placesFor } from './card';
import { Cited } from './evidence';

/** A release's tracks, in order, each with its length. */
function Tracks({ work, ctx }: { readonly work: Work; readonly ctx: RenderContext }) {
  if (!work.tracks?.length) return null;
  return (
    <ol className="pf-tracks">
      {work.tracks.map(({ title, url, durationSeconds }, index) => {
        const at = ['works', work.id, 'tracks', index] as const;
        return (
          <li key={index} {...itemMark(ctx.input, ...at)}>
            <Mark input={ctx.input} at={[...at, 'title']}>
              <MaybeLink url={url} ctx={ctx}>
                {wholeWords(title)}
              </MaybeLink>
            </Mark>
            {durationSeconds !== undefined ? (
              <>
                {' '}
                <span className="pf-track__duration">{formatTrackDuration(durationSeconds)}</span>
              </>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** One work on its card: what it is first, then its cover and what it shows, then what it cites and where it leads. */
function WorkItem({
  work,
  ctx: around,
  anchor,
}: {
  readonly work: Work;
  readonly ctx: RenderContext;
  readonly anchor: string | undefined;
}) {
  const ctx = recordContext(around, work);
  const { input } = ctx;
  const at = ['works', work.id] as const;
  const own = (key: keyof Work) => fieldMark(input, ...at, key);
  const fact = (key: 'role' | 'organization' | 'artist' | 'series' | 'publication' | 'label') =>
    said(input, work[key], ...at, key);
  const dated = (field: 'publishedAt' | 'releasedAt') => {
    const raw = work[field];
    return raw !== undefined && shown(<DateText raw={raw} ctx={ctx} field={field} />);
  };
  const cover = placedMedia(work.cover, ctx);
  // A work with a case study links its title there, and its cover too, out of the tab order.
  const study = isRoutedWork(work)
    ? routeHref(input, { route: 'work', slug: work.slug })
    : undefined;
  return (
    <li
      id={anchor}
      className={study !== undefined ? 'pf-item pf-work pf-work--linked' : 'pf-item pf-work'}
      data-work-id={work.id}
      data-medium={work.medium}
      lang={work.lang}
      {...itemMark(input, ...at)}
    >
      {study !== undefined ? (
        <Heading level={ctx.itemLevel} className="pf-item__title" field={own('title')}>
          <a className="pf-stretch" href={study}>
            {wholeWords(work.title)}
          </a>
        </Heading>
      ) : (
        <ItemTitle
          text={work.title}
          at={[...at, 'title']}
          url={work.url}
          ctx={ctx}
          set={wholeWords}
        />
      )}
      <Facts
        facts={[
          isArchived(work, input) &&
            shown(
              <span className="pf-label" data-label="archive">
                <Ui ctx={ctx}>Archive</Ui>
              </span>,
            ),
          fact('role'),
          fact('organization'),
          fact('artist'),
          fact('series'),
          work.number !== undefined &&
            shown(
              <data className="pf-work__number" value={work.number}>
                {formatFigure(work.number, ctx)}
              </data>,
            ),
          fact('publication'),
          fact('label'),
          work.period && shown(<PeriodText period={work.period} ctx={ctx} />),
          dated('publishedAt'),
          dated('releasedAt'),
          work.readingTimeMinutes !== undefined &&
            shown(
              <span data-field="readingTimeMinutes">
                {formatMinutes(work.readingTimeMinutes, ctx)}
              </span>,
            ),
          work.durationMinutes !== undefined &&
            shown(<Ui ctx={ctx}>{formatEpisodeDuration(work.durationMinutes)}</Ui>),
          work.guests?.length
            ? shown(
                <span data-field="guests">
                  <Listed ctx={ctx} items={work.guests} at={[...at, 'guests']} />
                </span>,
              )
            : null,
          labelled(ctx, work.tools, 'tools', ...at),
          labelled(ctx, work.tags, 'tags', ...at),
        ]}
      />
      {present(work.summary) ? (
        <RichText
          source={work.summary}
          className="pf-summary"
          input={input}
          field={own('summary')}
        />
      ) : null}
      {cover ? (
        <MediaFigure
          placed={cover}
          ctx={ctx}
          className="pf-cover"
          eager={isSignature(work, input)}
          link={study}
        />
      ) : null}
      {present(work.excerpt) ? (
        <blockquote className="pf-excerpt">
          <RichText source={work.excerpt} input={input} field={own('excerpt')} />
        </blockquote>
      ) : null}
      {present(work.description) ? (
        <RichText source={work.description} input={input} field={own('description')} />
      ) : null}
      {present(work.showNotes) ? (
        <RichText
          source={work.showNotes}
          className="pf-show-notes"
          input={input}
          field={own('showNotes')}
        />
      ) : null}
      <Points input={input} items={work.highlights} at={[...at, 'highlights']} />
      <Tracks work={work} ctx={ctx} />
      <Gallery placements={work.media} ctx={ctx} />
      <Cited
        entries={evidenceByIds(work.evidence, input)}
        ctx={{ ...ctx, itemLevel: deeper(ctx.itemLevel) }}
      />
      <LinkRow
        fields={[
          ['audioUrl', work.audioUrl],
          ['videoUrl', work.videoUrl],
          ['url', study !== undefined ? ownAddress(work, input) : undefined],
        ]}
        links={linksAt(input, work.links, ...at, 'links')}
        ctx={ctx}
      />
    </li>
  );
}

/**
 * The address of a work whose title leads to its case study, which joins its
 * links, but where one of them already goes there: each place is listed once.
 */
function ownAddress({ url, links }: Work, input: VariantRenderInput) {
  return url !== undefined &&
    links?.some((link) => sameTarget(hrefFor(link.url, input), hrefFor(url, input)))
    ? undefined
    : url;
}

/** A run of the grid: each work a card. */
export function WorksRun({ section, input, level }: SectionRendererProps<SectionOf<'works'>>) {
  const ctx = renderContext(input, section, level);
  const works = worksOf(section, input);
  // A work's card shows the evidence it cites, and never its case study.
  const shows = works.map((work) => [
    { ...work, caseStudy: undefined },
    evidenceByIds(work.evidence, input),
  ]);
  const long = works.map((work) => longWorded(work));
  const places = placesFor(
    works,
    (index) => shows[index],
    (index) => long[index] === true,
  );
  return (
    <>
      <SectionHead section={section} ctx={ctx} />
      <ol className="lens-set__list" role="list">
        {works.map((work, index) => (
          <Card
            key={work.id}
            fits={workFits(work, input)}
            wide={
              isSignature(work, input) || lengthy(shows[index]) || (long[index] === true && 'word')
            }
            place={places[index]}
            uiLang={ctx.uiLang}
          >
            <WorkItem work={work} ctx={ctx} anchor={recordAnchor(section, work, input)} />
          </Card>
        ))}
      </ol>
    </>
  );
}
