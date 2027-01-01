import { Fragment, type ReactNode } from 'react';
import { fieldMark, itemMark, Mark } from '@portfolio/kit';
import type { Link } from '@portfolio/schema';
import {
  Heading,
  hrefFor,
  LinkText,
  MediaFigure,
  PeriodText,
  placedMedia,
  present,
  renderContext,
  RichText,
  sameTarget,
  type RenderContext,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import { routeHref } from '@portfolio/variant-contract';
import type { Lead } from '../lens';
import { TaglineFit } from '../long-words';
import {
  Directed,
  Facts,
  guestLang,
  labelMark,
  recordContext,
  said,
  shown,
  uiDirOf,
  Why,
  type Marks,
} from '../parts';
import { wholeWords } from '../whole';

/** The letters of a summary the opening's card shows: past this it is a passage, not a line. */
const LINE = 180;

/** One of the hero's calls to action. */
interface Action {
  readonly node: ReactNode;
  readonly item: Marks;
  /** Whether it leads to the page of the work the opening shows. */
  readonly told: boolean;
}

/**
 * The work the page leads with, beside the headline on a wide window and
 * under it on paper: its record's card, lit as it is once a path is on, with
 * the way to its page.
 */
function LeadCard({
  lead: { work, why },
  way,
  ctx: around,
}: {
  readonly lead: Lead;
  /** The owner's own action that leads there, where one does. */
  readonly way: Action | undefined;
  /** The hero's own: the card's own words are in it, and the record's in the work's. */
  readonly ctx: RenderContext;
}) {
  const { input, uiLang } = around;
  const at = ['works', work.id] as const;
  const lang = guestLang(around, work);
  const ctx = recordContext(around, { id: work.id, lang });
  return (
    <div className="lens-lead lens-lit" {...itemMark(input, ...at)}>
      <Why uiLang={uiLang}>{why}</Why>
      <div lang={lang}>
        <p
          className="lens-lead__title"
          data-type-role="title"
          {...fieldMark(input, ...at, 'title')}
        >
          {wholeWords(work.title)}
        </p>
        <Facts
          facts={[
            said(input, work.role, ...at, 'role'),
            said(input, work.organization, ...at, 'organization'),
            work.period && shown(<PeriodText period={work.period} ctx={ctx} />),
          ]}
        />
        {present(work.summary) && work.summary.length <= LINE ? (
          <RichText
            source={work.summary}
            className="pf-summary"
            input={input}
            field={fieldMark(input, ...at, 'summary')}
          />
        ) : null}
      </div>
      <p className="lens-lead__on" {...way?.item}>
        {way?.node ?? (
          <a
            className="pf-action"
            href={routeHref(input, { route: 'work', slug: work.slug })}
            lang={uiLang}
          >
            <Directed dir={uiDirOf(uiLang)}>Read the case study</Directed>
          </a>
        )}
      </p>
    </div>
  );
}

/**
 * The opening: the name small, the tagline large, the owner's calls to
 * action, and beside them, where the page asks why the reader came, the work
 * it leads with. An action that leads to that work's page moves to its card
 * where the card shows, so it isn't there twice.
 */
export function Hero({
  section,
  input,
  level,
  lead,
}: SectionRendererProps<SectionOf<'hero'>> & { readonly lead?: Lead | undefined }) {
  const ctx = renderContext(input, section, level);
  const { identity } = input.portfolio;
  /** The hero's own words, else the identity's. */
  const own = (key: 'name' | 'tagline') =>
    present(section[key])
      ? { text: section[key], marks: fieldMark(input, 'sections', section.id, key) }
      : { text: identity[key], marks: fieldMark(input, 'identity', key) };
  const mark = (key: 'title' | 'greeting' | 'subtitle' | 'subtagline') =>
    fieldMark(input, 'sections', section.id, key);
  const name = own('name');
  const tagline = own('tagline');
  const details = (['pronouns', 'location'] as const).filter((key) => present(identity[key]));
  const avatar = placedMedia(identity.avatar, ctx);

  const page = lead && routeHref(input, { route: 'work', slug: lead.work.slug });
  const leads = ({ url }: Link) =>
    page !== undefined && sameTarget(hrefFor(url, input), hrefFor(page, input));
  const actions = (section.ctas ?? []).map((link, index): Action => {
    const at = ['sections', section.id, 'ctas', index] as const;
    return {
      told: leads(link),
      item: itemMark(input, ...at),
      node: (
        <LinkText
          link={link}
          ctx={ctx}
          className="pf-action"
          marks={labelMark(input, link, ...at)}
        />
      ),
    };
  });
  return (
    <>
      <div className="lens-hero__inner">
        {avatar ? (
          <MediaFigure placed={avatar} ctx={ctx} className="pf-avatar" sizes="3rem" inline />
        ) : null}
        {present(section.title) ? (
          <p className="lens-hero__label" data-type-role="label" {...mark('title')}>
            {section.title}
          </p>
        ) : null}
        {present(section.greeting) ? (
          <p className="lens-hero__greeting" {...mark('greeting')}>
            {section.greeting}
          </p>
        ) : null}
        <Heading level={level} className="lens-hero__name" typeRole="label" field={name.marks}>
          {name.text}
        </Heading>
        {present(section.subtitle) ? (
          <p className="lens-hero__subtitle" {...mark('subtitle')}>
            {section.subtitle}
          </p>
        ) : null}
        {present(tagline.text) ? (
          <p className="lens-hero__tagline" data-type-role="display" {...tagline.marks}>
            <TaglineFit text={tagline.text} />
          </p>
        ) : null}
        {present(section.subtagline) ? (
          <p className="lens-hero__subtagline" {...mark('subtagline')}>
            {section.subtagline}
          </p>
        ) : null}
        {details.length > 0 ? (
          <p className="lens-hero__details" data-type-role="caption">
            {input.marks
              ? details.map((key, index) => (
                  <Fragment key={key}>
                    {index > 0 ? ' · ' : null}
                    <Mark input={input} at={['identity', key]}>
                      {identity[key]}
                    </Mark>
                  </Fragment>
                ))
              : details.map((key) => identity[key]).join(' · ')}
          </p>
        ) : null}
        {actions.length > 0 ? (
          <ul
            className={`pf-actions lens-hero__actions${actions.every(({ told }) => told) ? ' lens-hero__told' : ''}`}
            role="list"
          >
            {actions.map(({ node, item, told }, index) => (
              <li key={index} className={told ? 'lens-hero__told' : undefined} {...item}>
                {node}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {lead ? <LeadCard lead={lead} way={actions.find(({ told }) => told)} ctx={ctx} /> : null}
    </>
  );
}
