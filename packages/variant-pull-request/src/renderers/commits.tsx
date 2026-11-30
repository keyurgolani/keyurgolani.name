import { Fragment, type ReactNode } from 'react';
import { fieldMark, itemMark, Mark } from '@portfolio/kit';
import type { ChronologyEntry, Section } from '@portfolio/schema';
import {
  chronologyOf,
  hrefFor,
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
  type SectionRenderer,
} from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { commitMessage, commitsByYear, hashOf } from '../model';
import { Message, mk, recordHref, reviewOf, uiLangOf, Words, type Review } from '../parts';

// The commits (issue #270, behaviour 2): the record, newest first and
// grouped by the year each starts. Each is a native disclosure: its summary
// is the short hash of its id, the message its kind builds, and its period;
// opening it shows its description, its highlights and achievements, and
// git-style trailers (where, the field, the skills, the works it links as
// files, the organization's page).

export const Commits: SectionRenderer<SectionOf<'chronology'>> = ({ section, input, level }) => {
  const ctx = renderContext(input, section, level);
  const review = reviewOf(input);
  const lang = uiLangOf(input);
  const Heading = `h${ctx.itemLevel}` as 'h4';
  return (
    <>
      {commitsByYear(chronologyOf(section, input)).map(({ year, entries }) => (
        <div className="pr-yr" key={year}>
          <Heading className="pr-yr__h">
            <Words lang={lang}>Commits in</Words> {year}
          </Heading>
          <ol className="pr-commits" role="list">
            {entries.map((entry) => (
              <Commit
                key={entry.id}
                entry={entry}
                section={section}
                input={input}
                review={review}
                ctx={ctx}
                lang={lang}
              />
            ))}
          </ol>
        </div>
      ))}
    </>
  );
};

function Trailer({
  name,
  lang,
  children,
  marks,
}: {
  name: string;
  lang: 'en' | undefined;
  children: ReactNode;
  /** Its value's marker, in a preview render. */
  marks?: Readonly<Record<string, string>>;
}) {
  return (
    <div>
      <dt>
        <Words lang={lang}>{name}</Words>
      </dt>
      <dd {...marks}>{children}</dd>
    </div>
  );
}

function Commit({
  entry,
  section,
  input,
  review,
  ctx,
  lang,
}: {
  entry: ChronologyEntry;
  section: Section;
  input: VariantRenderInput;
  review: Review;
  ctx: RenderContext;
  lang: 'en' | undefined;
}) {
  const works = worksByIds(entry.works ?? [], input);
  const highlights = (entry.highlights ?? []).filter(present);
  const achievements = (entry.achievements ?? []).filter(present);
  const skills = (entry.skills ?? []).filter(present);
  const at = (...rest: (string | number)[]) => ['chronology', entry.id, ...rest] as const;
  // A list's shown items with where each is written.
  const indexed = (key: string, items: readonly string[] | undefined) =>
    (items ?? []).flatMap((text, i) => (present(text) ? [{ text, at: at(key, i) }] : []));
  const logo = entry.logo ? placedMedia(entry.logo, ctx) : undefined;
  return (
    <li
      className="pr-commit"
      id={recordAnchor(section, entry, input)}
      lang={entry.lang}
      {...itemMark(input, ...at())}
    >
      <details className="pr-commit__d">
        <summary className="pr-commit__s">
          <span className="pr-dot" aria-hidden="true" />
          <code className="pr-hash" aria-hidden="true">
            {hashOf(entry.id)}
          </code>
          <span className="pr-commit__m">
            <Message segments={commitMessage(entry)} lang={lang} input={input} entry={entry} />
          </span>
          <span className="pr-commit__w">
            <PeriodText period={entry.period} ctx={ctx} />
          </span>
        </summary>
        <div className="pr-commit__b">
          {logo ? <MediaFigure placed={logo} ctx={ctx} className="pr-logo" /> : null}
          {present(entry.description) ? (
            <RichText
              source={entry.description}
              input={input}
              className="pr-prose"
              field={fieldMark(input, ...at('description'))}
            />
          ) : null}
          {highlights.length > 0 ? (
            <ul className="pr-list">
              {indexed('highlights', entry.highlights).map((item, i) => (
                <li key={i} {...fieldMark(input, ...item.at)}>
                  {item.text}
                </li>
              ))}
            </ul>
          ) : null}
          {achievements.length > 0 ? (
            <ul className="pr-list">
              {indexed('achievements', entry.achievements).map((item, i) => (
                <li key={i} {...fieldMark(input, ...item.at)}>
                  {item.text}
                </li>
              ))}
            </ul>
          ) : null}
          <dl className="pr-trailers">
            {present(entry.organization) && entry.organizationUrl ? (
              <Trailer name="Organization:" lang={lang}>
                <a
                  href={hrefFor(entry.organizationUrl, input)}
                  {...fieldMark(input, ...at('organization'))}
                >
                  {entry.organization}
                </a>
              </Trailer>
            ) : null}
            {present(entry.field) ? (
              <Trailer name="Field:" lang={lang} marks={fieldMark(input, ...at('field'))}>
                {entry.field}
              </Trailer>
            ) : null}
            {present(entry.location) ? (
              <Trailer name="Location:" lang={lang} marks={fieldMark(input, ...at('location'))}>
                {entry.location}
              </Trailer>
            ) : null}
            <Trailer name="Period:" lang={lang}>
              <PeriodText period={entry.period} ctx={ctx} />
            </Trailer>
            {skills.length > 0 ? (
              <Trailer name="Skills:" lang={lang}>
                {input.marks
                  ? indexed('skills', entry.skills).map((item, i) => (
                      <Fragment key={i}>
                        {i > 0 ? ', ' : null}
                        <Mark input={input} at={item.at}>
                          {item.text}
                        </Mark>
                      </Fragment>
                    ))
                  : skills.join(', ')}
              </Trailer>
            ) : null}
            {works.length > 0 ? (
              <Trailer name="Files:" lang={lang}>
                {works.map((work, i) => {
                  const href = recordHref(input, work, review);
                  const file = review.files.find((each) => each.id === work.id);
                  const text = file ? file.path : work.title;
                  return (
                    <span key={work.id} {...itemMark(input, 'works', work.id)}>
                      {i > 0 ? ', ' : null}
                      {href ? (
                        <a href={href}>
                          <code>{text}</code>
                        </a>
                      ) : (
                        <code>{text}</code>
                      )}
                      {file ? (
                        <span className="pr-sr">
                          {' ('}
                          {mk(input, work.title, ['works', work.id, 'title'])}
                          {')'}
                        </span>
                      ) : null}
                    </span>
                  );
                })}
              </Trailer>
            ) : null}
          </dl>
        </div>
      </details>
    </li>
  );
}
