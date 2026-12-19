import {
  MediaFigure,
  placedImage,
  renderContext,
  worksOf,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import type { Link, Placement, Work } from '@portfolio/schema';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import { fieldMark, itemMark, Mark } from '@portfolio/kit';
import {
  backPointer,
  formatNumber,
  linkText,
  minutesSeconds,
  PANEL_WORDS,
  planOf,
  present,
  squash,
  workLink,
} from '../model';
import { WorkMeta } from '../panels/more-work';
import {
  AndList,
  hrefOf,
  linkMarks,
  listParts,
  ownId,
  Phrase,
  presentKey,
  Prose,
  uiLang,
  urlHref,
  When,
  Words,
} from '../parts';

/** A work's tracks, those with a title, each at its own index, linked where it has its own URL. */
function Tracks({
  input,
  work,
  tracks,
}: {
  input: VariantRenderInput;
  work: Work;
  tracks: readonly { track: NonNullable<Work['tracks']>[number]; index: number }[];
}) {
  return (
    <ol className="sg-tracks">
      {tracks.map(({ track, index }, i) => {
        const at = ['works', work.id, 'tracks', index] as const;
        return (
          <li key={`${i}-${track.title}`} {...itemMark(input, ...at)}>
            <span className="sg-num sg-tracks__n" aria-hidden="true">
              {formatNumber(i + 1, input.portfolio.locale)}
            </span>
            <span
              className="sg-tracks__title"
              {...(track.url ? {} : fieldMark(input, ...at, 'title'))}
            >
              {track.url ? (
                <a href={urlHref(track.url, input)} {...fieldMark(input, ...at, 'title')}>
                  {squash(track.title)}
                </a>
              ) : (
                squash(track.title)
              )}
            </span>
            {track.durationSeconds ? (
              <span className="sg-num sg-tracks__time">
                {minutesSeconds(track.durationSeconds)}
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** A work's own links, each by linkText(), comma-separated, each with its marks. */
function LinkRow({
  input,
  work,
  links,
}: {
  input: VariantRenderInput;
  work: Work;
  links: readonly Link[];
}) {
  return (
    <p className="sg-rec__links">
      {links.map((link, i) => (
        <span key={`${i}-${link.url}`}>
          {i > 0 ? ', ' : null}
          <a
            href={urlHref(link.url, input)}
            {...linkMarks(input, link, [
              'works',
              work.id,
              'links',
              (work.links ?? []).indexOf(link),
            ])}
          >
            {linkText(link)}
          </a>
        </span>
      ))}
    </p>
  );
}

/** Where a placement is in its work: its cover, or one of its media. */
const placementAt = (work: Work, placement: Placement): readonly AddressSegment[] =>
  placement === work.cover
    ? ['works', work.id, 'cover']
    : ['works', work.id, 'media', (work.media ?? []).indexOf(placement)];
import { Entries, Entry, Facts } from './entry';

// The record's works (brief §5.7, step 5): a works section whose works the
// panels already show is one back-pointer line ("… are above, in Best work
// and More work"); a single photo series is a gallery of its frames under
// one caption system; a single album is its cover and its tracklist; any
// other is a list of entries, each title linking to the work's own page or
// address.

const deeper = (level: number) => Math.min(6, level + 1) as 3 | 4 | 5 | 6;

function BackPointer({
  input,
  works,
  where,
}: {
  input: VariantRenderInput;
  works: readonly Work[];
  where: readonly ('best' | 'more')[];
}) {
  const lang = uiLang(input.portfolio.locale);
  const { panels } = planOf(input);
  const anchorOf = (key: 'best' | 'more') => panels.find((panel) => panel.key === key)!.anchor;
  return (
    <p className="sg-rec__line sg-rec__back">
      <AndList
        input={input}
        parts={works.map((work) => [
          squash(work.title),
          ['works', work.id, 'title'],
          ['works', work.id],
        ])}
        blanks
      />{' '}
      <Words lang={lang}>{works.length > 1 ? 'are above, in' : 'is above, in'}</Words>{' '}
      {where.map((key, i) => (
        <span key={key}>
          {i > 0 ? <Words lang={lang}> and </Words> : null}
          <a href={`#${ownId(input.ids.prefix, anchorOf(key))}`}>
            <Words lang={lang}>{PANEL_WORDS[key]}</Words>
          </a>
        </span>
      ))}
      .
    </p>
  );
}

function Gallery({ input, work, level }: { input: VariantRenderInput; work: Work; level: number }) {
  const ctx = renderContext(input, { id: work.id, title: work.title }, deeper(level - 1));
  const frames = (work.media ?? [])
    .map((placement) => ({ placement, image: placedImage(placement, input, placement.caption) }))
    .filter((frame) => frame.image !== undefined);
  return (
    <div className="sg-gallery" {...itemMark(input, 'works', work.id)}>
      <p className="sg-rec__line">
        <b {...fieldMark(input, 'works', work.id, 'title')}>{squash(work.title)}</b>
        {present(work.summary) ? (
          <>
            {' '}
            <Phrase
              source={work.summary}
              input={input}
              field={fieldMark(input, 'works', work.id, 'summary')}
            />
          </>
        ) : null}
      </p>
      <ul className="sg-gallery__frames" role="list">
        {frames.map(({ placement, image }) => {
          const at = placementAt(work, placement);
          return (
            <li key={placement.asset}>
              <MediaFigure placed={image!} ctx={ctx} sizes="(min-width: 48rem) 30vw, 100vw" />
              {present(placement.location) ||
              placement.takenAt ||
              (placement.tags ?? []).some(present) ? (
                <p className="sg-gallery__where">
                  <Facts
                    parts={[
                      present(placement.location) ? (
                        <Mark key="l" input={input} at={[...at, 'location']}>
                          {squash(placement.location)}
                        </Mark>
                      ) : null,
                      placement.takenAt ? <When raw={placement.takenAt} input={input} /> : null,
                      ...(placement.tags ?? [])
                        .map((tag, index) => ({ tag, index }))
                        .filter(({ tag }) => present(tag))
                        .map(({ tag, index }) => (
                          <Mark key={`t${index}`} input={input} at={[...at, 'tags', index]}>
                            {squash(tag)}
                          </Mark>
                        )),
                    ]}
                  />
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Album({ input, work, level }: { input: VariantRenderInput; work: Work; level: number }) {
  const ctx = renderContext(input, { id: work.id, title: work.title }, deeper(level - 1));
  const cover = placedImage(work.cover, input);
  const link = workLink(work);
  const tracks = work.tracks ?? [];
  const Heading = `h${deeper(level)}` as 'h4';
  const lang = uiLang(input.portfolio.locale);
  const at = (...rest: (string | number)[]) => ['works', work.id, ...rest] as const;
  return (
    <div className="sg-album" lang={work.lang} {...itemMark(input, ...at())}>
      {cover ? (
        <div className="sg-album__cover">
          <MediaFigure placed={cover} ctx={ctx} sizes="(min-width: 48rem) 15vw, 50vw" />
        </div>
      ) : null}
      <div className="sg-album__text">
        <Heading className="sg-entry__title" {...(link ? {} : fieldMark(input, ...at('title')))}>
          {link ? (
            <a href={hrefOf(link, input)} {...fieldMark(input, ...at('title'))}>
              {squash(work.title)}
            </a>
          ) : (
            squash(work.title)
          )}
        </Heading>
        {present(work.description) || present(work.summary) ? (
          <p className="sg-rec__muted">
            <Phrase
              source={(work.description ?? work.summary)!}
              input={input}
              field={fieldMark(
                input,
                ...at(work.description !== undefined ? 'description' : 'summary'),
              )}
            />
          </p>
        ) : null}
        <p className="sg-rec__muted">
          <Facts
            parts={[
              ...(['role', 'artist', 'label'] as const).map((key) =>
                present(work[key]) ? (
                  <Mark key={key} input={input} at={at(key)}>
                    {squash(work[key])}
                  </Mark>
                ) : null,
              ),
              work.releasedAt ? <When raw={work.releasedAt} input={input} /> : null,
              tracks.length > 0 ? (
                <Words lang={lang}>
                  {`${formatNumber(tracks.length, input.portfolio.locale)} ${tracks.length === 1 ? 'track' : 'tracks'}`}
                </Words>
              ) : null,
            ]}
          />
        </p>
        {tracks.length > 0 ? (
          <Tracks
            input={input}
            work={work}
            tracks={tracks.map((track, index) => ({ track, index }))}
          />
        ) : null}
        {(work.links ?? []).some((each) => present(each.url)) ? (
          <LinkRow
            input={input}
            work={work}
            links={(work.links ?? []).filter((each) => present(each.url))}
          />
        ) : null}
      </div>
    </div>
  );
}

/**
 * What a record entry holds past its title, summary and facts (P2, the
 * content sweep: what the owner wrote that the panels and the case page
 * don't already carry): the role and organization, the publication and
 * series, the description, excerpt and show notes, who took part, the tags
 * and tools, the tracks, the pictures' captions, and the links. Inside a
 * closed row, so the page's length doesn't pay for it.
 */
export function WorkDetail({
  input,
  work,
  level,
  summary,
}: {
  input: VariantRenderInput;
  work: Work;
  level: number;
  /** The text the entry already shows as its summary, so it isn't shown twice. */
  summary?: string;
}) {
  const lang = uiLang(input.portfolio.locale);
  const ctx = renderContext(input, { id: work.id, title: work.title }, deeper(level));
  const at = (...rest: (string | number)[]) => ['works', work.id, ...rest] as const;
  const facts = (['role', 'organization', 'publication', 'series', 'artist', 'label'] as const)
    .filter((key) => present(work[key]))
    .map((key) => (
      <Mark key={key} input={input} at={at(key)}>
        {squash(work[key]!)}
      </Mark>
    ));
  const words = (['description', 'excerpt', 'showNotes'] as const).filter(
    (key) => present(work[key]) && work[key] !== summary,
  );
  const guests = (work.guests ?? []).filter(present).map(squash);
  const tags = (work.tags ?? []).filter(present).map(squash);
  const tools = (work.tools ?? []).filter(present).map(squash);
  const tracks = (work.tracks ?? [])
    .map((track, index) => ({ track, index }))
    .filter(({ track }) => present(track.title));
  const media = (work.media ?? [])
    .map((placement, index) => ({
      placement,
      index,
      image: placedImage(placement, input, placement.caption),
    }))
    .filter((frame) => frame.image !== undefined);
  const links = (work.links ?? []).filter((link) => present(link.url));
  return (
    <>
      {facts.length > 0 ? (
        <p className="sg-rec__muted">
          <Facts parts={facts} />
        </p>
      ) : null}
      {words.map((key, i) => (
        <Prose
          key={i}
          source={work[key]!}
          input={input}
          className="sg-rec__prose"
          field={fieldMark(input, ...at(key))}
        />
      ))}
      {guests.length > 0 ? (
        <p className="sg-rec__muted">
          <Words lang={lang}>With</Words>{' '}
          <AndList input={input} parts={listParts(work.guests, at('guests'))} />
        </p>
      ) : null}
      {tools.length > 0 ? (
        <p className="sg-rec__muted">
          <Words lang={lang}>Made with</Words>{' '}
          <AndList input={input} parts={listParts(work.tools, at('tools'))} />
        </p>
      ) : null}
      {tags.length > 0 ? (
        <p className="sg-rec__muted">
          <Words lang={lang}>On</Words>{' '}
          <AndList input={input} parts={listParts(work.tags, at('tags'))} />
        </p>
      ) : null}
      {tracks.length > 0 ? <Tracks input={input} work={work} tracks={tracks} /> : null}
      {media.length > 0 ? (
        <ul className="sg-gallery__frames sg-gallery__frames--small" role="list">
          {media.map(({ placement, index, image }) => (
            <li key={placement.asset}>
              <MediaFigure placed={image!} ctx={ctx} sizes="(min-width: 48rem) 20vw, 50vw" />
              {(placement.tags ?? []).filter(present).length > 0 ? (
                <p className="sg-gallery__where">
                  <AndList
                    input={input}
                    parts={listParts(placement.tags, at('media', index, 'tags'))}
                  />
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {links.length > 0 ? <LinkRow input={input} work={work} links={links} /> : null}
    </>
  );
}

export function WorkEntries({
  input,
  works,
  level,
}: {
  input: VariantRenderInput;
  works: readonly Work[];
  level: number;
}) {
  return (
    <Entries>
      {works.map((work) => {
        const link = workLink(work);
        const summary = [work.summary, work.excerpt, work.description].find(present);
        const summaryKey = presentKey(work, 'summary', 'excerpt', 'description');
        return (
          <Entry
            key={work.id}
            title={squash(work.title)}
            href={link ? hrefOf(link, input) : undefined}
            level={deeper(level)}
            lang={work.lang}
            meta={<WorkMeta work={work} input={input} />}
            marks={itemMark(input, 'works', work.id)}
            titleMarks={fieldMark(input, 'works', work.id, 'title')}
          >
            {summary ? (
              <p className="sg-rec__muted">
                <Phrase
                  source={summary}
                  input={input}
                  field={summaryKey ? fieldMark(input, 'works', work.id, summaryKey) : undefined}
                />
              </p>
            ) : null}
            <WorkDetail input={input} work={work} level={level} summary={summary} />
          </Entry>
        );
      })}
    </Entries>
  );
}

export function WorksRenderer({ section, input, level }: SectionRendererProps<SectionOf<'works'>>) {
  const pointer = backPointer(section, input);
  // The works the panels show: the line that points back, then each one's whole entry, inside the row's fold.
  if (pointer) {
    return (
      <>
        <BackPointer input={input} works={pointer.works} where={pointer.where} />
        <WorkEntries input={input} works={pointer.works} level={level} />
      </>
    );
  }
  const works = worksOf(section, input);
  if (works.length === 1 && works[0]!.medium === 'image-series' && works[0]!.media?.length) {
    return <Gallery input={input} work={works[0]!} level={level} />;
  }
  if (works.length === 1 && works[0]!.medium === 'music') {
    return <Album input={input} work={works[0]!} level={level} />;
  }
  return <WorkEntries input={input} works={works} level={level} />;
}
