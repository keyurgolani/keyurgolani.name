import type { Work } from '@portfolio/schema';
import { derivedMark, fieldMark, itemMark } from '@portfolio/kit';
import { anchorSection, pageOutline, recordAnchor, worksOf } from '@portfolio/kit/sections';
import { routeHref, type VariantRenderInput } from '@portfolio/variant-contract';
import { readyImage, Img } from './media';
import {
  formatNumber,
  hasCaseStudy,
  mediumWord,
  partsOf,
  proofOf,
  selectedWorks,
  workWhen,
} from './model';
import { Joined, ownId, Paren, uiLang, Words } from './parts';

// The selected index (brief §5.1, the poster's proof): the curation as a
// ruled, numbered list, each row a thumbnail, the title linking its case
// study or its row in the works index, its medium and years, and one proof
// right-aligned in tabular figures.

/** Where a work's title links: its own page, else its row on this page, else its own address. */
export function workHref(work: Work, input: VariantRenderInput): string | undefined {
  if (hasCaseStudy(work)) return routeHref(input, { route: 'work', slug: work.slug! });
  const section = anchorSection(work, input);
  const anchor = section ? recordAnchor(section, work, input) : undefined;
  if (anchor) return `#${anchor}`;
  return work.url ?? work.links?.[0]?.url;
}

/** The highlight proofOf() sets, with its index, or none. */
function proofHighlight(work: Work): number | undefined {
  const at = (work.highlights ?? []).findIndex((highlight) => highlight.trim() !== '');
  return at < 0 ? undefined : at;
}

/** The proof's marks: its highlight's field (derived where squashed); none for the composition's words. */
function proofMarks(
  input: VariantRenderInput,
  work: Work,
  proof: { text: string; own: boolean },
): Readonly<Record<string, string>> {
  const at = proofHighlight(work);
  if (proof.own || at === undefined) return {};
  return proof.text === work.highlights![at]
    ? fieldMark(input, 'works', work.id, 'highlights', at)
    : derivedMark(input, 'works', work.id, 'highlights', at);
}

export function SelectedIndex({ input }: { input: VariantRenderInput }) {
  const works = selectedWorks(input);
  if (works.length === 0) return null;
  const lang = uiLang(input.portfolio.locale);
  const heading = ownId(input.ids.prefix, 'selected');
  const work = partsOf(input, () => pageOutline(input)).find((part) => part.id === 'work');
  const total = work
    ? work.sections.reduce((sum, section) => sum + worksOf(section, input).length, 0)
    : 0;
  return (
    <section className="ss-sel" aria-labelledby={heading}>
      <div className="ss-sel__head">
        <h2 id={heading} data-type-role="label">
          <Words lang={lang}>Selected work</Words>
        </h2>
        {work && total > works.length ? (
          <a href={`#${ownId(input.ids.prefix, 'part-work')}`} data-type-role="body-compact">
            <Words lang={lang}>All work</Words>{' '}
            <Paren>{formatNumber(total, input.portfolio.locale)}</Paren>
          </a>
        ) : null}
      </div>
      <ol className="ss-sel__list">
        {works.map((item, index) => {
          const href = workHref(item, input);
          const thumb = readyImage(item.cover ?? item.media?.[0], input);
          const medium = mediumWord(item);
          const when = workWhen(item);
          const proof = proofOf(input, item);
          return (
            <li
              key={item.id}
              className="ss-sel__row"
              data-thumb={thumb ? '' : undefined}
              {...itemMark(input, 'works', item.id)}
            >
              <span className="ss-sel__no" data-type-role="numeric" aria-hidden="true">
                {formatNumber(index + 1, input.portfolio.locale)}
              </span>
              {thumb ? (
                <span className="ss-sel__thumb">
                  {/* The first loads at once and decodes before its raster: it rises in its row
                      above the fold, and decoded after, the row re-rasters a frame without it, as
                      a shot can catch. A 6rem thumbnail, cheap to decode on the main thread. */}
                  <Img
                    placed={thumb}
                    input={input}
                    sizes="6rem"
                    decorative
                    eager={index === 0}
                    decoding={index === 0 ? 'sync' : undefined}
                  />
                </span>
              ) : null}
              <p
                className="ss-sel__title"
                data-type-role="body"
                lang={item.lang}
                {...fieldMark(input, 'works', item.id, 'title')}
              >
                {href ? <a href={href}>{item.title}</a> : item.title}
              </p>
              {medium || when ? (
                <p className="ss-sel__meta" data-type-role="body-compact">
                  {medium ? <Words lang={lang}>{medium}</Words> : null}
                  {medium && when ? ', ' : null}
                  {when ? (
                    <span className="ss-num">
                      {when.open ? <Words lang={lang}>{when.text}</Words> : when.text}
                    </span>
                  ) : null}
                </p>
              ) : null}
              {proof ? (
                <p
                  className="ss-sel__proof ss-num"
                  data-type-role="body-compact"
                  {...proofMarks(input, item, proof)}
                >
                  {proof.own ? (
                    <Words lang={lang}>{proof.text}</Words>
                  ) : proofHighlight(item) === undefined ? (
                    // The first two tools, each in its Mark: the public render's one string.
                    <Joined
                      input={input}
                      parts={(item.tools ?? [])
                        .map((tool, index) => [tool, ['works', item.id, 'tools', index]] as const)
                        .filter(([tool]) => tool.trim() !== '')
                        .slice(0, 2)}
                    />
                  ) : (
                    proof.text
                  )}
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
