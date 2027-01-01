import { fieldMark, itemMark } from '@portfolio/kit';
import type { ChronologyEntry } from '@portfolio/schema';
import {
  anchorSection,
  chronologyOf,
  MaybeLink,
  MediaFigure,
  PeriodText,
  placedMedia,
  present,
  recordAnchor,
  renderContext,
  RichText,
  worksByIds,
  type RenderContext,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import { chronologyFits } from '../lens';
import { lengthy, longWorded } from '../long-words';
import {
  Facts,
  guestLang,
  ItemTitle,
  labelled,
  Points,
  recordContext,
  said,
  SectionHead,
  shown,
} from '../parts';
import { wholeWords } from '../whole';
import { Card, placesFor } from './card';

/** The works that came of an entry: each a link to its card on the page, else its title alone. */
function Produced({
  entry,
  ctx,
}: {
  readonly entry: ChronologyEntry;
  readonly ctx: RenderContext;
}) {
  const { input } = ctx;
  const works = worksByIds(entry.works, input);
  if (works.length === 0) return null;
  return (
    <ul className="pf-tags" role="list">
      {works.map((work) => (
        <li
          key={work.id}
          lang={guestLang(ctx, work)}
          {...itemMark(input, 'works', work.id)}
          {...fieldMark(input, 'works', work.id, 'title')}
        >
          <MaybeLink url={anchorSection(work, input) ? `#${work.id}` : undefined} ctx={ctx}>
            {wholeWords(work.title)}
          </MaybeLink>
        </li>
      ))}
    </ul>
  );
}

/** One entry on its card: what and where, then what was done and what came of it. */
function ChronologyItem({
  entry,
  ctx: around,
  anchor,
}: {
  readonly entry: ChronologyEntry;
  readonly ctx: RenderContext;
  readonly anchor: string | undefined;
}) {
  const ctx = recordContext(around, entry);
  const { input } = ctx;
  const at = ['chronology', entry.id] as const;
  const logo = placedMedia(entry.logo, ctx);
  return (
    <li
      id={anchor}
      className="pf-item"
      data-chronology-kind={entry.kind}
      data-thread={entry.thread}
      data-branches-from={entry.branchesFrom}
      data-merges-into={entry.mergesInto}
      lang={entry.lang}
      {...itemMark(input, ...at)}
    >
      {logo ? (
        <MediaFigure placed={logo} ctx={ctx} className="pf-logo" sizes="3rem" inline />
      ) : null}
      <ItemTitle text={entry.title} at={[...at, 'title']} ctx={ctx} set={wholeWords} />
      <Facts
        facts={[
          said(input, entry.field, ...at, 'field'),
          present(entry.organization) && {
            node: (
              <MaybeLink url={entry.organizationUrl} ctx={ctx}>
                {entry.organization}
              </MaybeLink>
            ),
            marks: fieldMark(input, ...at, 'organization'),
          },
          said(input, entry.location, ...at, 'location'),
          shown(<PeriodText period={entry.period} ctx={ctx} />),
          labelled(ctx, entry.skills, 'skills', ...at),
        ]}
      />
      {present(entry.description) ? (
        <RichText
          source={entry.description}
          input={input}
          field={fieldMark(input, ...at, 'description')}
        />
      ) : null}
      <Points input={input} items={entry.highlights} at={[...at, 'highlights']} />
      <Points input={input} items={entry.achievements} at={[...at, 'achievements']} />
      <Produced entry={entry} ctx={ctx} />
    </li>
  );
}

/** A run of the grid: each entry a card, in the section's order. */
export function ChronologyRun({
  section,
  input,
  level,
}: SectionRendererProps<SectionOf<'chronology'>>) {
  const ctx = renderContext(input, section, level);
  const entries = chronologyOf(section, input);
  // A role's card also names the works that came of it.
  const places = placesFor(
    entries,
    (index) => [entries[index], worksByIds(entries[index]!.works, input).map(({ title }) => title)],
    (index) => longWorded(entries[index]!),
  );
  return (
    <>
      <SectionHead section={section} ctx={ctx} />
      <ol className="lens-set__list" role="list">
        {entries.map((entry, index) => (
          <Card
            key={entry.id}
            fits={chronologyFits(entry, input)}
            wide={lengthy(entry) || (longWorded(entry) && 'word')}
            place={places[index]}
            uiLang={ctx.uiLang}
          >
            <ChronologyItem entry={entry} ctx={ctx} anchor={recordAnchor(section, entry, input)} />
          </Card>
        ))}
      </ol>
    </>
  );
}
