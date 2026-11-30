import type { ChronologyEntry } from '@portfolio/schema';
import { fieldMark, itemMark, Mark } from '@portfolio/kit';
import { After, Joined } from '../parts';
import {
  anchorSection,
  chronologyOf,
  MaybeLink,
  PeriodText,
  present,
  recordAnchor,
  renderContext,
  RichText,
  shownPlace,
  worksByIds,
  type RenderContext,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import { Vitrine } from './labels';
import { SectionTitle } from './title';

// The record (redesign, stream C, C1): a chronology as the catalogue's
// checklist in a vitrine (labels.tsx), not a ruled table: each entry's
// number, the role and where it was on one line, what it did and the works
// it produced under it, its skills on a quiet line of their own, who it
// was with, and its years in tabular figures. An entry's id is its
// record's on the first section that lists it.

/** Whether the section's entries say what they did, which takes a column of its own. */
export function hasWork(entries: readonly ChronologyEntry[]): boolean {
  return entries.some(
    (entry) =>
      present(entry.description) ||
      Boolean(entry.highlights?.length || entry.achievements?.length || entry.works?.length),
  );
}

function Work({ entry, ctx }: { entry: ChronologyEntry; ctx: RenderContext }) {
  const { input } = ctx;
  const produced = worksByIds(entry.works, input);
  const more = [...(entry.highlights ?? []), ...(entry.achievements ?? [])].filter(present);
  return (
    <>
      {present(entry.description) ? (
        <RichText
          source={entry.description}
          input={input}
          field={fieldMark(input, 'chronology', entry.id, 'description')}
        />
      ) : null}
      {more.length > 0 ? (
        <p className="oa-quiet">
          <Joined
            input={input}
            separator=". "
            parts={[
              ...(entry.highlights ?? []).map(
                (text, index) => [text, ['chronology', entry.id, 'highlights', index]] as const,
              ),
              ...(entry.achievements ?? []).map(
                (text, index) => [text, ['chronology', entry.id, 'achievements', index]] as const,
              ),
            ]}
          />
        </p>
      ) : null}
      {produced.length > 0 ? (
        <p className="oa-quiet">
          {produced.map((work, index) => (
            <span key={work.id} {...itemMark(input, 'works', work.id)}>
              {index > 0 ? ', ' : null}
              <Mark input={input} at={['works', work.id, 'title']}>
                <MaybeLink url={anchorSection(work, input) ? `#${work.id}` : undefined} ctx={ctx}>
                  {work.title}
                </MaybeLink>
              </Mark>
            </span>
          ))}
        </p>
      ) : null}
    </>
  );
}

export function ChronologySection({
  section,
  input,
  level,
}: SectionRendererProps<SectionOf<'chronology'>>) {
  const ctx = renderContext(input, section, level);
  const entries = chronologyOf(section, input);
  const study = entries.length > 0 && entries.every((entry) => entry.kind === 'study');
  return (
    <>
      <SectionTitle section={section} ctx={ctx} />
      <Vitrine
        input={input}
        title={study ? 'Study' : 'Role'}
        where={study ? 'School' : 'With'}
        when="Years"
        rows={entries.map((entry) => ({
          key: entry.id,
          id: recordAnchor(section, entry, input),
          lang: entry.lang,
          type: entry.kind,
          marks: itemMark(input, 'chronology', entry.id),
          // The role and where it was, on one line; then what it did, and its skills on a quiet line of their own.
          title: (
            <>
              <b {...fieldMark(input, 'chronology', entry.id, 'title')}>{entry.title}</b>
              {present(entry.field) ? (
                <After
                  input={input}
                  separator=", "
                  text={entry.field}
                  at={['chronology', entry.id, 'field']}
                />
              ) : null}
              {present(shownPlace(entry.location)) ? (
                <After
                  input={input}
                  separator=", "
                  text={shownPlace(entry.location)!}
                  at={['chronology', entry.id, 'location']}
                />
              ) : null}
            </>
          ),
          more: [
            <Work key="work" entry={entry} ctx={ctx} />,
            entry.skills?.length ? (
              <span key="skills" className="oa-quiet">
                <Joined
                  input={input}
                  separator=", "
                  parts={entry.skills.map(
                    (text, index) => [text, ['chronology', entry.id, 'skills', index]] as const,
                  )}
                />
              </span>
            ) : undefined,
          ],
          where: present(entry.organization) ? (
            <Mark input={input} at={['chronology', entry.id, 'organization']}>
              <MaybeLink url={entry.organizationUrl} ctx={ctx}>
                {entry.organization}
              </MaybeLink>
            </Mark>
          ) : undefined,
          when: <PeriodText period={entry.period} ctx={ctx} />,
        }))}
      />
    </>
  );
}
