import type { Evidence } from '@portfolio/schema';
import { fieldMark, itemMark, type MarkInput } from '@portfolio/kit';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import {
  DateText,
  evidenceOf,
  formatFigure,
  Heading,
  MaybeLink,
  present,
  renderContext,
  RichText,
  shownPlace,
  type RenderContext,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import { Joined } from './parts';
import { recordId } from './scenes';
import { SectionHead } from './words';

// Evidence (redesign): the record as the credits would set it, never as a
// row of hero numbers. Figures are a list of what each measures beside its
// value at title size; words from people are quotes with who said them;
// everything else is a dated record, its title and where it happened on
// one ruled row. Every record keeps its anchor on the first section that
// lists it.

type Section = SectionOf<'evidence'>;

/** When a record happened, from the field its type dates it by. */
function whenOf(entry: Evidence): string | undefined {
  return (
    entry.publishedAt ??
    entry.presentedAt ??
    entry.receivedAt ??
    entry.grantedAt ??
    entry.filedAt ??
    entry.asOf
  );
}

/** Where a record happened or who gave it, in words. */
function whereOf(entry: Evidence): string {
  return whereParts(entry)
    .map(([text]) => text)
    .filter(present)
    .join(', ');
}

/** whereOf()'s parts, each with the field it is. */
const whereParts = (
  entry: Evidence,
): ReadonlyArray<readonly [string | undefined, readonly AddressSegment[]]> =>
  (
    [
      [entry.venue, 'venue'],
      [entry.organization, 'organization'],
      [entry.publication, 'publication'],
      [shownPlace(entry.location), 'location'],
      [entry.assignee, 'assignee'],
      [entry.number, 'number'],
    ] as const
  ).map(([text, key]) => [text, ['evidence', entry.id, key]] as const);

/** whereOf()'s line: the string in a public render, each field in its Mark in a preview one. */
function Where({ entry, input }: { entry: Evidence; input: MarkInput }) {
  return <Joined input={input} parts={whereParts(entry)} />;
}

/** One of the entry's own fields' marks. */
const own = (input: MarkInput, entry: Evidence, ...at: AddressSegment[]) =>
  fieldMark(input, 'evidence', entry.id, ...at);

/** A figure's value as the content's language writes it, with its unit. */
function valueOf(entry: Evidence, ctx: RenderContext): string | undefined {
  const value = entry.metric?.value;
  if (value === undefined) return undefined;
  const unit = entry.metric?.unit;
  return `${formatFigure(value, ctx)}${present(unit) ? ` ${unit}` : ''}`;
}

function Figures({
  entries,
  section,
  ctx,
}: {
  entries: readonly Evidence[];
  section: Section;
  ctx: RenderContext;
}) {
  return (
    <dl className="hc-figures">
      {entries.map((entry) => (
        <div
          key={entry.id}
          id={recordId(section, entry, ctx.input)}
          lang={entry.lang}
          {...itemMark(ctx.input, 'evidence', entry.id)}
        >
          <dt
            data-type-role="body-compact"
            {...(present(entry.statement) || entry.title === undefined
              ? {}
              : own(ctx.input, entry, 'title'))}
          >
            {present(entry.statement) ? (
              <RichText
                source={entry.statement}
                inline
                input={ctx.input}
                field={own(ctx.input, entry, 'statement')}
              />
            ) : (
              entry.title
            )}
          </dt>
          <dd
            data-type-role="title"
            {...(valueOf(entry, ctx) === undefined && entry.title !== undefined
              ? own(ctx.input, entry, 'title')
              : {})}
          >
            {valueOf(entry, ctx) ?? entry.title}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Quotes({
  entries,
  section,
  ctx,
}: {
  entries: readonly Evidence[];
  section: Section;
  ctx: RenderContext;
}) {
  return (
    <ul className="hc-quotes" role="list">
      {entries.map((entry) => (
        <li
          key={entry.id}
          id={recordId(section, entry, ctx.input)}
          lang={entry.lang}
          {...itemMark(ctx.input, 'evidence', entry.id)}
        >
          <blockquote data-type-role="title">
            <RichText
              source={entry.statement ?? entry.title ?? ''}
              input={ctx.input}
              field={
                entry.statement !== undefined
                  ? own(ctx.input, entry, 'statement')
                  : entry.title !== undefined
                    ? own(ctx.input, entry, 'title')
                    : undefined
              }
            />
          </blockquote>
          <p className="hc-quotes__who" data-type-role="label">
            <Joined
              input={ctx.input}
              parts={[
                [entry.source?.name, ['evidence', entry.id, 'source', 'name']],
                [entry.source?.role, ['evidence', entry.id, 'source', 'role']],
                [entry.source?.organization, ['evidence', entry.id, 'source', 'organization']],
              ]}
            />
          </p>
        </li>
      ))}
    </ul>
  );
}

function Records({
  entries,
  section,
  ctx,
}: {
  entries: readonly Evidence[];
  section: Section;
  ctx: RenderContext;
}) {
  return (
    <ol className="hc-records" role="list">
      {entries.map((entry) => {
        const when = whenOf(entry);
        const where = whereOf(entry);
        const words = entry.excerpt ?? entry.statement ?? entry.description;
        const wordsField =
          entry.excerpt !== undefined
            ? 'excerpt'
            : entry.statement !== undefined
              ? 'statement'
              : 'description';
        return (
          <li
            key={entry.id}
            id={recordId(section, entry, ctx.input)}
            lang={entry.lang}
            data-type={entry.type}
            {...itemMark(ctx.input, 'evidence', entry.id)}
          >
            {/* An undated record takes the whole row, with no empty date gutter. */}
            {when ? (
              <p className="hc-records__when" data-type-role="label">
                <DateText raw={when} ctx={ctx} />
              </p>
            ) : null}
            <div className="hc-records__what">
              <Heading level={ctx.itemLevel} className="hc-records__title">
                <span
                  data-type-role="body"
                  {...(entry.title !== undefined ? own(ctx.input, entry, 'title') : {})}
                >
                  <MaybeLink url={present(entry.url) ? entry.url : undefined} ctx={ctx}>
                    {entry.title ?? <Where entry={entry} input={ctx.input} />}
                  </MaybeLink>
                </span>
              </Heading>
              {where && present(entry.title) ? (
                <p className="hc-records__where" data-type-role="body-compact">
                  <Where entry={entry} input={ctx.input} />
                </p>
              ) : null}
              {present(words) ? (
                <RichText
                  source={words}
                  className="hc-records__words"
                  input={ctx.input}
                  field={own(ctx.input, entry, wordsField)}
                />
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function EvidenceSection({ section, input, level }: SectionRendererProps<Section>) {
  const ctx = renderContext(input, section, level);
  const entries = evidenceOf(section, input);
  const figures = entries.filter((entry) => entry.type === 'metric');
  const quotes = entries.filter((entry) => entry.type === 'testimonial');
  const records = entries.filter(
    (entry) => entry.type !== 'metric' && entry.type !== 'testimonial',
  );
  return (
    <>
      <SectionHead input={input} section={section} level={level} />
      {figures.length > 0 ? <Figures entries={figures} section={section} ctx={ctx} /> : null}
      {quotes.length > 0 ? <Quotes entries={quotes} section={section} ctx={ctx} /> : null}
      {records.length > 0 ? <Records entries={records} section={section} ctx={ctx} /> : null}
    </>
  );
}
