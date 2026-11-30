import {
  chronologyOf,
  githubSnapshot,
  safeHref,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { fieldMark, itemMark, Mark } from '@portfolio/kit';
import { formatNumber, listAnd, present, squash } from '../model';
import { AndList, Fields, listParts, Phrase, Prose, Span, uiLang, urlHref, Words } from '../parts';
import { Entries, Entry, Facts } from './entry';

// The record's history and practice (brief §5.7, step 5): the chronology as
// entries with their period and place on the facts track; the practice's
// thesis as prose, its skills, tools and services as entries; GitHub as one
// sentence of figures and the pinned repositories as entries. Every link a
// snapshot carries is checked as https before it's an href.

const deeper = (level: number) => Math.min(6, level + 1) as 3 | 4 | 5 | 6;

export function ChronologyRenderer({
  section,
  input,
  level,
}: SectionRendererProps<SectionOf<'chronology'>>) {
  return (
    <Entries>
      {chronologyOf(section, input).map((entry) => {
        const linesKey = entry.highlights?.length ? 'highlights' : 'achievements';
        const lines = (entry[linesKey] ?? [])
          .map((line, index) => ({ line, index }))
          .filter(({ line }) => present(line));
        const at = (...rest: (string | number)[]) => ['chronology', entry.id, ...rest] as const;
        const studied = entry.kind === 'study' && present(entry.field);
        const title = studied ? (
          input.marks ? (
            <Fields
              input={input}
              parts={[
                [squash(entry.title), at('title')],
                [squash(entry.field!), at('field')],
              ]}
            />
          ) : (
            `${squash(entry.title)}, ${squash(entry.field!)}`
          )
        ) : (
          squash(entry.title)
        );
        return (
          <Entry
            key={entry.id}
            title={title}
            level={deeper(level)}
            lang={entry.lang}
            marks={itemMark(input, ...at())}
            titleMarks={studied ? {} : fieldMark(input, ...at('title'))}
            meta={
              <Facts
                parts={[
                  <Span key="p" period={entry.period} input={input} />,
                  present(entry.location) ? (
                    <Mark key="l" input={input} at={at('location')}>
                      {squash(entry.location)}
                    </Mark>
                  ) : null,
                ]}
              />
            }
          >
            {present(entry.organization) ? (
              <p
                className="sg-rec__muted"
                {...(entry.organizationUrl ? {} : fieldMark(input, ...at('organization')))}
              >
                {entry.organizationUrl ? (
                  <a
                    href={urlHref(entry.organizationUrl, input)}
                    {...fieldMark(input, ...at('organization'))}
                  >
                    {squash(entry.organization)}
                  </a>
                ) : (
                  squash(entry.organization)
                )}
              </p>
            ) : null}
            {present(entry.description) ? (
              <p className="sg-rec__muted">
                <Phrase
                  source={entry.description}
                  input={input}
                  field={fieldMark(input, ...at('description'))}
                />
              </p>
            ) : null}
            {lines.length > 0 ? (
              <ul className="sg-rec__list" role="list">
                {lines.map(({ line, index }) => (
                  <li key={line} {...fieldMark(input, ...at(linesKey, index))}>
                    {squash(line)}
                  </li>
                ))}
              </ul>
            ) : null}
            {entry.skills?.some(present) ? (
              <p className="sg-rec__muted">
                <AndList input={input} parts={listParts(entry.skills, at('skills'))} />
              </p>
            ) : null}
          </Entry>
        );
      })}
    </Entries>
  );
}

export function PracticeRenderer({
  section,
  input,
  level,
}: SectionRendererProps<SectionOf<'practice'>>) {
  const practice = input.portfolio.practice;
  if (!practice) return null;
  switch (section.part) {
    case 'thesis':
      return present(practice.thesis) ? (
        <Prose
          source={practice.thesis}
          input={input}
          className="sg-rec__prose"
          field={fieldMark(input, 'practice', 'thesis')}
        />
      ) : null;
    case 'skills':
      return (
        <Entries>
          {(practice.skills ?? []).map((group, i) => (
            <Entry
              key={`${i}-${group.name ?? ''}`}
              title={present(group.name) ? squash(group.name) : undefined}
              level={deeper(level)}
              meta={present(group.description) ? squash(group.description) : undefined}
              marks={itemMark(input, 'practice', 'skills', i)}
              titleMarks={fieldMark(input, 'practice', 'skills', i, 'name')}
              metaMarks={fieldMark(input, 'practice', 'skills', i, 'description')}
            >
              <p className="sg-rec__muted">
                <Fields
                  input={input}
                  parts={listParts(group.items, ['practice', 'skills', i, 'items'])}
                />
              </p>
            </Entry>
          ))}
        </Entries>
      );
    case 'tools':
      return (
        <Entries>
          {(practice.tools ?? []).map((group, i) => (
            <Entry
              key={`${i}-${group.name ?? ''}`}
              title={present(group.name) ? squash(group.name) : undefined}
              level={deeper(level)}
              meta={present(group.description) ? squash(group.description) : undefined}
              marks={itemMark(input, 'practice', 'tools', i)}
              titleMarks={fieldMark(input, 'practice', 'tools', i, 'name')}
              metaMarks={fieldMark(input, 'practice', 'tools', i, 'description')}
            >
              <p className="sg-rec__muted">
                {group.items.map((tool, j) => {
                  const at = ['practice', 'tools', i, 'items', j] as const;
                  return (
                    <span key={`${j}-${tool.name}`} {...itemMark(input, ...at)}>
                      {j > 0 ? ', ' : null}
                      {tool.url ? (
                        <a href={urlHref(tool.url, input)} {...fieldMark(input, ...at, 'name')}>
                          {squash(tool.name)}
                        </a>
                      ) : (
                        <Mark input={input} at={[...at, 'name']}>
                          {squash(tool.name)}
                        </Mark>
                      )}
                      {present(tool.version) ? (
                        input.marks ? (
                          <>
                            {' '}
                            <Mark input={input} at={[...at, 'version']}>
                              {squash(tool.version)}
                            </Mark>
                          </>
                        ) : (
                          ` ${squash(tool.version)}`
                        )
                      ) : null}
                    </span>
                  );
                })}
              </p>
            </Entry>
          ))}
        </Entries>
      );
    case 'services':
      return (
        <Entries>
          {(practice.services ?? []).flatMap((group, i) =>
            group.items.map((service, j) => {
              const at = ['practice', 'services', i, 'items', j] as const;
              return (
                <Entry
                  key={`${i}-${j}-${service.name}`}
                  title={squash(service.name)}
                  href={service.url ? urlHref(service.url, input) : undefined}
                  level={deeper(level)}
                  marks={itemMark(input, ...at)}
                  titleMarks={fieldMark(input, ...at, 'name')}
                  meta={
                    present(service.pricing) || present(group.name) ? (
                      <Facts
                        parts={[
                          present(group.name) ? (
                            <Mark
                              key="g"
                              input={input}
                              at={['practice', 'services', i, 'name']}
                              item={['practice', 'services', i]}
                            >
                              {squash(group.name)}
                            </Mark>
                          ) : null,
                          present(service.pricing) ? (
                            <Mark key="p" input={input} at={[...at, 'pricing']}>
                              {squash(service.pricing)}
                            </Mark>
                          ) : null,
                        ]}
                      />
                    ) : undefined
                  }
                >
                  {present(service.description) ? (
                    <p className="sg-rec__muted">
                      <Phrase
                        source={service.description}
                        input={input}
                        field={fieldMark(input, ...at, 'description')}
                      />
                    </p>
                  ) : null}
                  {service.highlights?.length ? (
                    <ul className="sg-rec__list" role="list">
                      {service.highlights
                        .map((line, index) => ({ line, index }))
                        .filter(({ line }) => present(line))
                        .map(({ line, index }) => (
                          <li key={line} {...fieldMark(input, ...at, 'highlights', index)}>
                            {squash(line)}
                          </li>
                        ))}
                    </ul>
                  ) : null}
                </Entry>
              );
            }),
          )}
        </Entries>
      );
    default:
      return null;
  }
}

/** GitHub's figures as one sentence, for the record's one voice. */
function figures(
  input: VariantRenderInput,
  data: {
    totalRepos?: number | null;
    totalStarsReceived?: number | null;
    contributionsLastYear?: number | null;
  },
) {
  const locale = input.portfolio.locale;
  const parts = [
    typeof data.totalRepos === 'number'
      ? `${formatNumber(data.totalRepos, locale)} public repositories`
      : null,
    typeof data.totalStarsReceived === 'number'
      ? `${formatNumber(data.totalStarsReceived, locale)} stars received`
      : null,
    typeof data.contributionsLastYear === 'number'
      ? `${formatNumber(data.contributionsLastYear, locale)} contributions in the last year`
      : null,
  ].filter((part): part is string => part !== null);
  return parts.length ? `${listAnd(parts)}.` : undefined;
}

export function GithubRenderer({
  section,
  input,
  level,
}: SectionRendererProps<SectionOf<'github'>>) {
  const lang = uiLang(input.portfolio.locale);
  const snapshot = githubSnapshot(section, input);
  const profile = `https://github.com/${encodeURIComponent(section.username.trim())}`;
  const handle = `@${section.username.trim()}`;
  if (!snapshot || snapshot.state !== 'ready') {
    return (
      <p className="sg-rec__line">
        <a href={profile}>
          {handle} <Words lang={lang}>on GitHub</Words>
        </a>
      </p>
    );
  }
  const data = snapshot.value;
  const sentence = figures(input, data);
  const home = safeHref(data.profileUrl ?? '') ?? profile;
  return (
    <>
      <p className="sg-rec__line">
        {sentence ? (
          <>
            <Words lang={lang}>{sentence}</Words>{' '}
          </>
        ) : null}
        <a href={home}>
          {handle} <Words lang={lang}>on GitHub</Words>
        </a>
      </p>
      {data.pinnedRepos.length > 0 ? (
        <Entries>
          {data.pinnedRepos.map((repo) => (
            <Entry
              key={repo.url}
              title={repo.name}
              href={safeHref(repo.url)}
              level={deeper(level)}
              meta={
                <Facts
                  parts={[
                    repo.language ?? null,
                    <Words key="s" lang={lang}>
                      {`${formatNumber(repo.stars, input.portfolio.locale)} ${repo.stars === 1 ? 'star' : 'stars'}`}
                    </Words>,
                  ]}
                />
              }
            >
              {present(repo.description) ? (
                <p className="sg-rec__muted">{repo.description}</p>
              ) : null}
            </Entry>
          ))}
        </Entries>
      ) : null}
    </>
  );
}
