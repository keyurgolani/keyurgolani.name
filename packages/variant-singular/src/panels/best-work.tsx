import { fieldMark, itemMark, Mark } from '@portfolio/kit';
import { MediaFigure, placedImage, renderContext } from '@portfolio/kit/sections';
import type { Work } from '@portfolio/schema';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { planOf, present, proofOf, squash, type Panel } from '../model';
import { AndList, listParts, type Marks, Phrase, presentKey, uiLang, When, Words } from '../parts';

/**
 * Each proofOf() line's marks, in its order: a highlight's field, or a cited record's title with its
 * item.
 */
export function proofMarks(input: VariantRenderInput, work: Work): readonly Marks[] {
  const highlights = (work.highlights ?? [])
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => present(line));
  if (highlights.length > 0) {
    return highlights
      .slice(0, 3)
      .map(({ index }) => fieldMark(input, 'works', work.id, 'highlights', index));
  }
  return proofOf(input, work).map((line) => {
    const entry = input.portfolio.evidence.find(
      (one) =>
        (work.evidence ?? []).includes(one.id) && present(one.title) && squash(one.title) === line,
    );
    return entry
      ? {
          ...itemMark(input, 'evidence', entry.id),
          ...fieldMark(input, 'evidence', entry.id, 'title'),
        }
      : {};
  });
}
import { headingId, PanelShell } from './panel';

// Panel 2, Best work (brief §5.7): the one work on the ink ground, alone
// (N8: "Singular: panel 2"), its title the panel's display line, its own
// words, up to three lines of proof on hairlines, and who made it with
// what; its cover fills the other half of the grid. With no cover the text
// takes the wider track, so no frame stands empty (F7). The answer is one
// work, whole in itself, so the panel's body is its article.

export function BestWorkPanel({ input, panel }: { input: VariantRenderInput; panel: Panel }) {
  const work = planOf(input).best!;
  const lang = uiLang(input.portfolio.locale);
  const ctx = renderContext(input, { id: work.id, title: work.title }, 2);
  const cover = placedImage(work.cover ?? work.media?.[0], input);
  const summary = [work.summary, work.description, work.excerpt].find(present);
  const summaryKey = presentKey(work, 'summary', 'description', 'excerpt');
  const proof = proofOf(input, work);
  const proofAt = proofMarks(input, work);
  const tools = (work.tools ?? []).filter(present).map(squash);
  return (
    <PanelShell
      input={input}
      panel={panel}
      body="article"
      className={cover ? 'sg-best' : 'sg-best sg-best--text'}
      marks={itemMark(input, 'works', work.id)}
    >
      <div className="sg-best__text">
        <h2
          className="sg-best__title"
          id={headingId(input, panel)}
          tabIndex={-1}
          data-sg-heading=""
          data-type-role="display"
          lang={work.lang}
          data-sg-rise="lead"
          {...fieldMark(input, 'works', work.id, 'title')}
        >
          {squash(work.title)}
        </h2>
        {summary ? (
          <p className="sg-best__summary" data-type-role="title" data-sg-rise="support">
            <Phrase
              source={summary}
              input={input}
              field={summaryKey ? fieldMark(input, 'works', work.id, summaryKey) : undefined}
            />
          </p>
        ) : null}
        {proof.length > 0 ? (
          <ul className="sg-best__proof" role="list" data-type-role="title" data-sg-rise="support">
            {proof.map((line, index) => (
              <li key={line} {...proofAt[index]}>
                {line}
              </li>
            ))}
          </ul>
        ) : null}
        {present(work.role) || tools.length > 0 ? (
          <p className="sg-best__meta" data-type-role="body" data-sg-rise="meta">
            {present(work.role) ? (
              <span>
                <Mark input={input} at={['works', work.id, 'role']}>
                  {squash(work.role)}
                </Mark>
                {work.period?.start ? (
                  <>
                    {' '}
                    <Words lang={lang}>since</Words> <When raw={work.period.start} input={input} />
                  </>
                ) : null}
                .
              </span>
            ) : null}
            {present(work.role) && tools.length > 0 ? ' ' : null}
            {tools.length > 0 ? (
              <span>
                <Words lang={lang}>Made with</Words>{' '}
                <AndList input={input} parts={listParts(work.tools, ['works', work.id, 'tools'])} />
                .
              </span>
            ) : null}
          </p>
        ) : null}
      </div>
      {cover ? (
        <div className="sg-best__media" data-sg-rise="support">
          <MediaFigure placed={cover} ctx={ctx} eager sizes="(min-width: 48rem) 50vw, 100vw" />
        </div>
      ) : null}
    </PanelShell>
  );
}
