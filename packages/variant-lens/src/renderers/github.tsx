import type { ViewGitHubData } from '@portfolio/schema';
import {
  formatFigure,
  githubSnapshot,
  Heading,
  present,
  renderContext,
  safeHref,
  Ui,
  type RenderContext,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import { SectionHead } from '../parts';

type GithubProps = {
  readonly data: ViewGitHubData;
  readonly section: SectionOf<'github'>;
  readonly ctx: RenderContext;
};

/** Each figure the snapshot holds. */
function Figures({ data, section, ctx }: GithubProps) {
  const figures = (
    [
      ['Repositories', data.totalRepos],
      ['Stars received', section.showTotalStars === false ? null : data.totalStarsReceived],
      ['Contributions in the last year', data.contributionsLastYear],
    ] as const
  ).filter((figure): figure is readonly [(typeof figure)[0], number] => figure[1] !== null);
  return (
    <dl className="pf-stats pf-figures" data-count={figures.length}>
      {figures.map(([label, value]) => (
        <div key={label} className="pf-stat">
          <dt>
            <Ui ctx={ctx}>{label}</Ui>
          </dt>
          <dd className="pf-stat__value">{formatFigure(value, ctx)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The pinned repositories, less those the owner leaves out. */
function Repositories({ data, section, ctx }: GithubProps) {
  const repositories = data.pinnedRepos.filter(({ name }) => !section.excludeRepos?.includes(name));
  if (section.showPinnedRepos === false || repositories.length === 0) return null;
  return (
    <ul className="pf-list" role="list">
      {repositories.map(({ name, url, description }) => {
        const href = safeHref(url);
        return (
          <li key={name} className="pf-item">
            <Heading level={ctx.itemLevel} className="pf-item__title">
              {href ? <a href={href}>{name}</a> : name}
            </Heading>
            {present(description) ? <p>{description}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** The day the snapshot was taken. */
function Taken({ at, ctx }: { readonly at: string; readonly ctx: RenderContext }) {
  const day = new Date(at);
  if (Number.isNaN(day.getTime())) return null;
  const text = new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(day);
  return (
    <p className="pf-as-of">
      <Ui ctx={ctx}>As of</Ui>{' '}
      <time dateTime={day.toISOString().slice(0, 10)} lang={ctx.uiLang}>
        {text}
      </time>
    </p>
  );
}

/** The GitHub snapshot's figures, repositories and date, then the profile; without a snapshot, the profile alone. */
export function Github({ section, input, level }: SectionRendererProps<SectionOf<'github'>>) {
  const ctx = renderContext(input, section, level);
  const snapshot = githubSnapshot(section, input);
  return (
    <>
      <SectionHead section={section} ctx={ctx} />
      {snapshot?.state === 'ready' ? (
        <>
          <Figures data={snapshot.value} section={section} ctx={ctx} />
          <Repositories data={snapshot.value} section={section} ctx={ctx} />
          <Taken at={snapshot.derivedAt} ctx={ctx} />
        </>
      ) : null}
      <p className="pf-github">
        <a href={`https://github.com/${encodeURIComponent(section.username)}`}>
          {section.username}
        </a>
      </p>
    </>
  );
}
