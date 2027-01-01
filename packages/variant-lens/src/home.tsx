import type { ReactElement } from 'react';
import { fieldMark } from '@portfolio/kit';
import {
  navigationModel,
  pageOutline,
  renderSection,
  type BespokeRenderers,
  type HeadingLevel,
  type HomePageProps,
  type SectionFrameProps,
} from '@portfolio/kit/sections';
import type { Section } from '@portfolio/schema';
import { Ask, Lines, type Line } from './ask';
import { Header, Index } from './chrome';
import { indexGroups } from './index-groups';
import { askedOf, bandFits, fitValue, leadOf, startOf } from './lens';
import { uiLangOf } from './parts';
import { Custom, Lede, Now, Quote, ShortList } from './renderers/bands';
import { ChronologyRun } from './renderers/chronology';
import { ClosingBlock, closingOf, Contact, Cta } from './renderers/closing';
import { EvidenceRun } from './renderers/evidence';
import { Github } from './renderers/github';
import { Hero } from './renderers/hero';
import { Practice } from './renderers/practice';
import { WorksRun } from './renderers/works';
import { routed } from './route';

/** Every core kind, each rendered by the composition itself. */
export const RENDERERS = {
  hero: Hero,
  lede: Lede,
  works: WorksRun,
  evidence: EvidenceRun,
  chronology: ChronologyRun,
  practice: Practice,
  now: Now,
  quote: Quote,
  focus: ShortList,
  'fun-facts': ShortList,
  custom: Custom,
  github: Github,
  contact: Contact,
  cta: Cta,
} satisfies BespokeRenderers;

const CLASSES: Readonly<Partial<Record<string, string>>> = {
  hero: 'lens-hero',
  works: 'lens-set',
  evidence: 'lens-set',
  chronology: 'lens-set',
};

/** Each section's frame: the hero apart, each list of records a run of the one grid, the rest bands across it. */
function Frame({ frame, section, children }: SectionFrameProps): ReactElement {
  return (
    <section
      {...frame}
      className={CLASSES[section.kind] ?? 'lens-band'}
      data-fit={fitValue(bandFits(section))}
    >
      {children}
    </section>
  );
}

/**
 * Home: the hero, the question where the record can answer it, one grid of
 * the sections in the owner's order, then the kept path's line, the index
 * and the closing block.
 */
export function HomePage({ input: given }: HomePageProps) {
  const input = routed(given);
  const { portfolio, ids } = input;
  const uiLang = uiLangOf(input);
  const model = navigationModel(pageOutline(input));
  const closing = closingOf(input);
  const { shown, records, reasons, asks } = askedOf(input, closing.ids);
  // Only a page that asks lights anything, so only there does the opening show a lit record.
  const lead = asks ? leadOf(input) : undefined;
  // The page's one h1: a hero that renders first carries it, else the identity's name does.
  const opening = shown[0]?.kind === 'hero' ? shown[0] : undefined;
  const render = (section: Section, level: HeadingLevel) =>
    renderSection(
      section,
      input,
      {
        renderers: {
          ...RENDERERS,
          hero: (props) => <Hero {...props} lead={section === opening ? lead : undefined} />,
        },
        Frame,
      },
      { level },
    );
  const groups = indexGroups(input, model, closing.ids, uiLang);
  // The bands a reason lights, by the titles and links the outline gives them.
  const bands = shown.flatMap((section) => {
    const fits = bandFits(section);
    const place = fits.length > 0 ? model.index.find(({ id }) => id === section.id) : undefined;
    return place?.title !== undefined && place.href !== undefined
      ? [
          {
            title: place.title,
            href: place.href,
            lang: section.lang,
            at: ['sections', section.id] as const,
            fits,
          },
        ]
      : [];
  });
  const lines = reasons.flatMap((lens): Line[] => {
    const first = startOf(lens.id, records, bands);
    return first ? [{ lens, first }] : [];
  });
  return (
    <>
      <Header input={input} model={model} groups={groups} uiLang={uiLang} />
      {/* Focusable, so the host's skip link moves focus here, not only the view. */}
      <main id={ids.main} className="lens-main" tabIndex={-1}>
        {opening ? (
          render(opening, 1)
        ) : (
          <h1 className="lens-name" {...fieldMark(input, 'identity', 'name')}>
            {portfolio.identity.name}
          </h1>
        )}
        {asks ? (
          <>
            <Ask input={input} records={records} reasons={reasons} uiLang={uiLang} />
            <Lines input={input} className="lens-open" lines={lines} uiLang={uiLang} />
          </>
        ) : null}
        <div id={`${ids.prefix}lens--path`} className="lens-field">
          {shown.filter((section) => section !== opening).map((section) => render(section, 2))}
        </div>
      </main>
      {groups.length > 0 || closing.contact ? (
        <footer className="lens-footer">
          {asks ? (
            <Lines input={input} className="lens-close" lines={lines} uiLang={uiLang} />
          ) : null}
          <Index input={input} groups={groups} uiLang={uiLang} />
          <ClosingBlock input={input} closing={closing} asks={asks} />
        </footer>
      ) : null}
    </>
  );
}
