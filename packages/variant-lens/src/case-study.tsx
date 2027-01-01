import type { ReactNode } from 'react';
import { fieldMark, itemMark } from '@portfolio/kit';
import type { CaseStudy } from '@portfolio/schema';
import {
  CASE_STUDY_FIELDS,
  evidenceByIds,
  Heading,
  isSignature,
  MediaFigure,
  navigationModel,
  pageOutline,
  PeriodText,
  placedMedia,
  present,
  renderContext,
  RichText,
  Ui,
  type CaseStudyField,
  type CaseStudyPageProps,
  type OutlineWork,
  type RenderContext,
  type RoutedWork,
} from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { Header, Index } from './chrome';
import { indexGroups, nextWork, studyGroups } from './index-groups';
import { askedOf, studyWhy } from './lens';
import { Facts, Listed, said, shown, uiDirOf, uiLangOf, Why } from './parts';
import { ClosingBlock, closingOf } from './renderers/closing';
import { Cited } from './renderers/evidence';
import { routed } from './route';
import { wholeWords } from './whole';

/** The work's own card from the grid: the owner's part in it, where and when, and with what, lit where the page asks. */
function WorkCard({
  work,
  ctx,
  why,
}: {
  readonly work: RoutedWork;
  readonly ctx: RenderContext;
  /** Why the record lights; none where the page asks no question. */
  readonly why: string | undefined;
}) {
  const { input } = ctx;
  const at = ['works', work.id] as const;
  if (!present(work.role) && !work.organization && !work.period && !work.tools?.length) return null;
  return (
    <div className={why ? 'lens-study__facts lens-lit' : 'lens-study__facts'}>
      <div>
        {present(work.role) ? (
          <p
            className="lens-study__role"
            data-type-role="label"
            {...fieldMark(input, ...at, 'role')}
          >
            {work.role}
          </p>
        ) : null}
        <Facts
          facts={[
            said(input, work.organization, ...at, 'organization'),
            work.period && shown(<PeriodText period={work.period} ctx={ctx} />),
          ]}
        />
      </div>
      {work.tools?.length ? (
        <p className="pf-meta">
          <Listed ctx={ctx} items={work.tools} at={[...at, 'tools']} />
        </p>
      ) : null}
      {why ? <Why uiLang={ctx.uiLang}>{why}</Why> : null}
    </div>
  );
}

/** What was decided, each decision with its reason and what it was chosen over. */
function Decisions({ work, ctx }: { readonly work: RoutedWork; readonly ctx: RenderContext }) {
  const { input } = ctx;
  return (
    <ol className="pf-decisions">
      {(work.caseStudy.decisions ?? []).map((decision, index) => {
        const at = ['works', work.id, 'caseStudy', 'decisions', index] as const;
        return (
          <li key={index} className="pf-decision" {...itemMark(input, ...at)}>
            <RichText
              source={decision.decision}
              className="pf-decision__text"
              typeRole="title"
              input={input}
              field={fieldMark(input, ...at, 'decision')}
            />
            {(
              [
                ['rationale', 'Rationale'],
                ['alternatives', 'Alternatives'],
              ] as const
            ).flatMap(([key, label]) => {
              const source = decision[key];
              return present(source)
                ? [
                    <Heading
                      key={label}
                      level={3}
                      className="pf-decision__label"
                      typeRole="caption"
                    >
                      <Ui ctx={ctx}>{label}</Ui>
                    </Heading>,
                    <RichText
                      key={key}
                      source={source}
                      input={input}
                      field={fieldMark(input, ...at, key)}
                    />,
                  ]
                : [];
            })}
          </li>
        );
      })}
    </ol>
  );
}

/** What stands under a part's name: the owner's words, the decisions, or the records the work cites; none for a part with nothing. */
function partOf(key: CaseStudyField, work: RoutedWork, ctx: RenderContext): ReactNode {
  const { input } = ctx;
  const study: CaseStudy = work.caseStudy;
  if (key === 'decisions')
    return study.decisions?.length ? <Decisions work={work} ctx={ctx} /> : null;
  const source = study[key];
  const words = present(source) ? (
    <RichText
      source={source}
      input={input}
      field={fieldMark(input, 'works', work.id, 'caseStudy', key)}
    />
  ) : null;
  if (key !== 'evidence') return words;
  const cited = evidenceByIds(work.evidence, input);
  return words || cited.length > 0 ? (
    <>
      {words}
      <Cited entries={cited} ctx={{ ...ctx, level: 2, itemLevel: 3 }} />
    </>
  ) : null;
}

/**
 * A work's case study: its title, what it is, its own card, then its cover
 * and each part the owner wrote under its name. The card stays beside the
 * story on a wide window.
 */
function Study({
  work,
  input,
  why,
}: {
  readonly work: RoutedWork;
  readonly input: VariantRenderInput;
  readonly why: string | undefined;
}) {
  const ctx = renderContext(input, { id: work.id, lang: work.lang, title: undefined }, 1);
  const own = (key: 'title' | 'summary') => fieldMark(input, 'works', work.id, key);
  const cover = placedMedia(work.cover, ctx);
  return (
    <article className="pf-case-study" data-work-id={work.id} lang={work.lang}>
      <header className="pf-case-study__header">
        <p className="pf-case-study__label">
          <Ui ctx={ctx}>Case study</Ui>
        </p>
        <Heading level={1} className="pf-case-study__title" field={own('title')}>
          {wholeWords(work.title)}
        </Heading>
      </header>
      {present(work.summary) ? (
        <RichText
          source={work.summary}
          className="lens-study__lead"
          input={input}
          field={own('summary')}
        />
      ) : null}
      <WorkCard work={work} ctx={ctx} why={why} />
      {cover ? (
        <MediaFigure
          placed={cover}
          ctx={ctx}
          className="pf-cover"
          eager={isSignature(work, input)}
        />
      ) : null}
      {CASE_STUDY_FIELDS.map(([key, label]) => {
        const part = partOf(key, work, ctx);
        return part ? (
          <section key={key} className="pf-case-study__field">
            <Heading level={2} className="pf-case-study__heading">
              <Ui ctx={ctx}>{label}</Ui>
            </Heading>
            {part}
          </section>
        ) : null;
      })}
    </article>
  );
}

/** Where the page leads next: another work's title, beside what it is. */
function Next({
  work: { id, title, href, lang },
  input,
}: {
  readonly work: OutlineWork;
  readonly input: VariantRenderInput;
}) {
  const { uiLang } = renderContext(input, { id, lang, title: undefined }, 1);
  const summary = input.portfolio.works.find((work) => work.id === id)?.summary;
  return (
    <div className="lens-next" lang={lang} {...itemMark(input, 'works', id)}>
      <p>
        <span className="lens-next__label" lang={uiLang} dir={uiDirOf(uiLang)}>
          Next case study
        </span>{' '}
        <span
          className="lens-next__title"
          data-type-role="title"
          {...fieldMark(input, 'works', id, 'title')}
        >
          <a href={href}>{wholeWords(title)}</a>
        </span>
      </p>
      {present(summary) ? (
        <RichText source={summary} input={input} field={fieldMark(input, 'works', id, 'summary')} />
      ) : null}
    </div>
  );
}

/** A work's own page: its case study, the page's one h1, then the next one, and the page's end as home has it. */
export function CaseStudyPage({ input: given, work }: CaseStudyPageProps) {
  const input = routed(given);
  const uiLang = uiLangOf(input);
  const model = navigationModel(pageOutline(input));
  const closing = closingOf(input);
  const { asks } = askedOf(input, closing.ids);
  const next = nextWork(model);
  return (
    <>
      <Header
        input={input}
        model={model}
        // The Menu lists the home page's sections, as it does there.
        groups={indexGroups(input, model, closing.ids, uiLang)}
        current="work"
        uiLang={uiLang}
      />
      <main id={input.ids.main} className="lens-main" tabIndex={-1}>
        <Study work={work} input={input} why={asks ? studyWhy(work, input) : undefined} />
        {next ? <Next work={next} input={input} /> : null}
      </main>
      <footer className="lens-footer">
        <Index input={input} groups={studyGroups(input, model, uiLang)} short uiLang={uiLang} />
        <ClosingBlock input={input} closing={closing} asks={asks} />
      </footer>
    </>
  );
}
