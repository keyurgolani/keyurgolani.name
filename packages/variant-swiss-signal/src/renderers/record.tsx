import type { ChronologyEntry, Section } from '@portfolio/schema';
import {
  chronologyOf,
  hrefFor,
  recordAnchor,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { fieldMark, itemMark, Mark } from '@portfolio/kit';
import { grewOutOf, present, rangeOf } from '../model';
import { Joined, Listed, Out, Paren, Prose, titleMarks, uiLang, Words } from '../parts';
import { RuledTable } from './ruled-table';

// The chronology (brief §5.1, component 8): a ruled table, When, then the
// role and where, then what it involved. An entry that grew out of another
// sits indented under it with "(grew out of …)".

type Chronology = Extract<Section, { kind: 'chronology' }>;

function Where({ entry, input }: { entry: ChronologyEntry; input: VariantRenderInput }) {
  const org = present(entry.organization) ? (
    entry.organizationUrl ? (
      <a
        href={hrefFor(entry.organizationUrl, input)}
        {...fieldMark(input, 'chronology', entry.id, 'organization')}
      >
        {entry.organization}
        <Out href={entry.organizationUrl} />
      </a>
    ) : (
      <Mark input={input} at={['chronology', entry.id, 'organization']}>
        {entry.organization}
      </Mark>
    )
  ) : null;
  const rest = [entry.field, entry.location].filter(present).join(', ');
  const restLine = (
    <Joined
      input={input}
      parts={[
        [entry.field, ['chronology', entry.id, 'field']],
        [entry.location, ['chronology', entry.id, 'location']],
      ]}
    />
  );
  if (!org && !rest) return null;
  return (
    <span className="ss-sub">
      {org}
      {org && rest ? ', ' : null}
      {rest ? restLine : rest}
    </span>
  );
}

function Involved({ entry, input }: { entry: ChronologyEntry; input: VariantRenderInput }) {
  const points = [
    ...(entry.highlights ?? []).map((text, index) => ({ text, key: 'highlights', index })),
    ...(entry.achievements ?? []).map((text, index) => ({ text, key: 'achievements', index })),
  ].filter(({ text }) => present(text));
  const skills = (entry.skills ?? [])
    .map((text, index) => [text, ['chronology', entry.id, 'skills', index]] as const)
    .filter(([text]) => present(text));
  return (
    <>
      {present(entry.description) ? (
        <Prose
          source={entry.description}
          input={input}
          role="body-compact"
          at={['chronology', entry.id, 'description']}
        />
      ) : null}
      {points.length > 0 ? (
        <ul className="ss-ruled ss-ruled--quiet" data-type-role="body-compact">
          {points.map((point, index) => (
            <li
              key={index}
              className="ss-num"
              {...fieldMark(input, 'chronology', entry.id, point.key, point.index)}
            >
              {point.text}
            </li>
          ))}
        </ul>
      ) : null}
      {skills.length > 0 ? (
        <p className="ss-skills" data-type-role="body-compact">
          <Words lang={uiLang(input.portfolio.locale)}>Skills:</Words>{' '}
          <Listed input={input} names={skills} />.
        </p>
      ) : null}
    </>
  );
}

export function ChronologyRenderer({ section, input }: SectionRendererProps<Chronology>) {
  const lang = uiLang(input.portfolio.locale);
  const entries = chronologyOf(section, input);
  const shown = new Set(entries.map((entry) => entry.id));
  return (
    <RuledTable
      caption={section.title ?? 'Chronology'}
      captionMarks={titleMarks(input, section).text}
      lang={lang}
      columns={[
        { label: 'When', span: 2, wide: true },
        { label: entries.every((entry) => entry.kind === 'study') ? 'Study' : 'Role', span: 4 },
        { label: 'What it involved', span: 6, wide: true },
      ]}
      rows={entries.map((entry) => {
        const range = rangeOf(entry.period);
        const parent = grewOutOf(entry, input);
        const when = range ? (
          <span className="ss-num">
            {range.open ? <Words lang={lang}>{range.text}</Words> : range.text}
          </span>
        ) : null;
        return {
          key: entry.id,
          id: recordAnchor(section, entry, input),
          lang: entry.lang,
          branch: parent !== undefined && shown.has(parent.id),
          narrowAt: 1,
          marks: itemMark(input, 'chronology', entry.id),
          cells: [
            when,
            <>
              <span
                className="ss-strong"
                data-type-role="body"
                {...fieldMark(input, 'chronology', entry.id, 'title')}
              >
                {entry.title}
              </span>
              <Where entry={entry} input={input} />
              {parent ? (
                <span className="ss-sub">
                  <Paren>
                    <Words lang={lang}>grew out of</Words>{' '}
                    <Mark
                      input={input}
                      at={['chronology', parent.id, 'title']}
                      item={['chronology', parent.id]}
                    >
                      {parent.title}
                    </Mark>
                  </Paren>
                </span>
              ) : null}
            </>,
            <Involved key="i" entry={entry} input={input} />,
          ],
          narrow: (
            <>
              {when ? <span className="ss-sub">{when}</span> : null}
              <Involved entry={entry} input={input} />
            </>
          ),
        };
      })}
    />
  );
}
