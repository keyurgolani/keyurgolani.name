import type { ReactNode } from 'react';
import type { Link } from '@portfolio/schema';
import { derivedMark, fieldMark, itemMark, Mark } from '@portfolio/kit';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import {
  DateText,
  deeper,
  Heading,
  present,
  renderContext,
  renderSection,
  RichText,
  sectionRenders,
  type SectionFrameProps,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { overviewOf, splitThesis, statementClass } from '../model';
import {
  Button,
  Dot,
  formatAddress,
  handleOf,
  linkMarks,
  linkWords,
  Out,
  TileHead,
} from '../parts';

// The identity tiles: the hero plate, which carries the practice thesis as
// its display line, the About prose, the dated Now note, the focus list,
// the facts, the pull quote, the contact ledger, and the call to action.

/** The sections that render, in reading order. */
const rendering = (input: VariantRenderInput) =>
  input.portfolio.sections.filter((section) => sectionRenders(section, input));

/** The thesis inside the hero's plate: a frame with no chrome of its own. */
function ThesisFrame({ frame, children }: SectionFrameProps) {
  return (
    <section {...frame} className="sb-hero__thesis">
      {children}
    </section>
  );
}

/** The thesis as the hero sets it: its first sentence at display size, and the rest as the lede. */
function HeroThesis({ section, input, level }: SectionRendererProps<SectionOf<'practice'>>) {
  const thesis = input.portfolio.practice?.thesis;
  if (section.part !== 'thesis' || !present(thesis)) return null;
  const { display, rest } = splitThesis(thesis);
  return (
    <>
      {present(section.title) ? (
        <Heading
          level={level}
          className="sb-hidden"
          field={fieldMark(input, 'sections', section.id, 'title')}
        >
          {section.title}
        </Heading>
      ) : null}
      {display !== undefined ? (
        <p
          className="sb-hero__display"
          {...(rest === undefined && display === thesis
            ? fieldMark(input, 'practice', 'thesis')
            : derivedMark(input, 'practice', 'thesis'))}
        >
          {display}
        </p>
      ) : null}
      {rest !== undefined ? (
        <RichText
          source={rest}
          input={input}
          className={display !== undefined ? 'sb-hero__lede' : 'sb-hero__standfirst'}
          // The rest after the first sentence is the thesis's, derived (the review's I5): a click
          // on it edits the thesis. The thesis whole is its own field's.
          field={
            display !== undefined
              ? derivedMark(input, 'practice', 'thesis')
              : rest !== thesis
                ? derivedMark(input, 'practice', 'thesis')
                : fieldMark(input, 'practice', 'thesis')
          }
        />
      ) : null}
    </>
  );
}

/** The thesis as the hero's plate sets it: its renderer and frame, for renderSection(). */
export const IN_HERO = { renderers: { practice: HeroThesis }, Frame: ThesisFrame } as const;

export function Hero({ section, input, level }: SectionRendererProps<SectionOf<'hero'>>) {
  const ctx = renderContext(input, section, level);
  const { identity } = input.portfolio;
  const sections = rendering(input);
  const overview = overviewOf(sections, input);
  const leads = overview.hero?.id === section.id;
  const thesis = leads ? overview.thesis : undefined;
  const lede = sections.some((each) => each.kind === 'lede');
  const name = present(section.name) ? section.name : identity.name;
  // The hero's own tagline is its lede, unless the thesis took that place
  // and an About tile is there to open with it.
  const tagline = present(section.tagline) && !(thesis && lede) ? section.tagline : undefined;
  // With no thesis and no tagline of its own, the identity's tagline is the plate's display line
  // (thesis first): the first view leads with a statement, never the name alone.
  const statement =
    leads && !thesis && tagline === undefined && present(identity.tagline)
      ? identity.tagline
      : undefined;
  const ctas = section.ctas ?? [];
  const own = (...at: AddressSegment[]) => fieldMark(input, 'sections', section.id, ...at);
  return (
    <>
      <div className="sb-hero__head">
        <Heading
          level={level}
          className={
            leads && !thesis && tagline === undefined && statement === undefined
              ? `sb-hero__name ${statementClass(name)}`
              : 'sb-hero__name'
          }
          field={present(section.name) ? own('name') : fieldMark(input, 'identity', 'name')}
        >
          {name}
        </Heading>
        {leads && present(identity.tagline) && statement === undefined ? (
          <p className="sb-hero__role" {...fieldMark(input, 'identity', 'tagline')}>
            {identity.tagline}
          </p>
        ) : null}
        {leads && present(identity.pronouns) ? (
          <p className="sb-hero__pronouns" {...fieldMark(input, 'identity', 'pronouns')}>
            {identity.pronouns}
          </p>
        ) : null}
        {present(section.title) ? (
          <p className="sb-hero__pronouns" {...own('title')}>
            {section.title}
          </p>
        ) : null}
      </div>
      <div className="sb-hero__body">
        {thesis ? renderSection(thesis, input, IN_HERO, { level: deeper(level) }) : null}
        {tagline !== undefined ? (
          <p className={thesis ? 'sb-hero__lede' : statementClass(tagline)} {...own('tagline')}>
            {tagline}
          </p>
        ) : null}
        {statement !== undefined ? (
          <p className={statementClass(statement)} {...fieldMark(input, 'identity', 'tagline')}>
            {statement}
          </p>
        ) : null}
        {present(section.subtagline) ? (
          <p className="sb-hero__now" {...own('subtagline')}>
            {section.subtagline}
          </p>
        ) : null}
      </div>
      {ctas.length > 0 ? (
        <div className="sb-hero__foot">
          <ul className="sb-hero__actions" role="list">
            {ctas.map((cta, index) => (
              <li key={index} {...itemMark(input, 'sections', section.id, 'ctas', index)}>
                <Button
                  url={cta.url}
                  ctx={ctx}
                  tone={index === 0 ? 'strong' : 'ghost'}
                  marks={own('ctas', index, 'label')}
                >
                  {cta.label}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

/** The thesis anywhere but the hero: the practice's one paragraph, set as a standfirst. */
export function ThesisTile({ section, input, level }: SectionRendererProps<SectionOf<'practice'>>) {
  const thesis = input.portfolio.practice?.thesis;
  if (!present(thesis)) return null;
  return (
    <>
      <TileHead
        title={section.title}
        subtitle={section.subtitle}
        of={{ input, id: section.id }}
        level={level}
      />
      <RichText
        source={thesis}
        input={input}
        className="sb-standfirst"
        field={fieldMark(input, 'practice', 'thesis')}
      />
    </>
  );
}

/** The About prose: the owner's words, opening with the hero's tagline when the thesis took its place. */
export function Lede({ section, input, level }: SectionRendererProps<SectionOf<'lede'>>) {
  const sections = rendering(input);
  const overview = overviewOf(sections, input);
  const first = sections.find((each) => each.kind === 'lede')?.id === section.id;
  const hero = overview.hero?.kind === 'hero' ? overview.hero : undefined;
  const standfirst =
    first && overview.thesis && hero && present(hero.tagline) ? hero.tagline : undefined;
  return (
    <>
      <TileHead
        title={section.title}
        subtitle={section.subtitle}
        of={{ input, id: section.id }}
        level={level}
      />
      {standfirst !== undefined && hero ? (
        // The hero's tagline, set in About: its item goes with it.
        <p
          className="sb-standfirst"
          {...fieldMark(input, 'sections', hero.id, 'tagline')}
          {...itemMark(input, 'sections', hero.id)}
        >
          {standfirst}
        </p>
      ) : null}
      <RichText
        source={section.body}
        input={input}
        className="sb-prose"
        field={fieldMark(input, 'sections', section.id, 'body')}
      />
    </>
  );
}

/**
 * The Now note: dated, with a live dot. `lead` sets under its head, before
 * its words: on home, the hero's standfirst and now line for a phone (E1).
 */
export function Now({
  section,
  input,
  level,
  lead,
}: SectionRendererProps<SectionOf<'now'>> & { readonly lead?: ReactNode }) {
  const ctx = renderContext(input, section, level);
  return (
    <>
      <TileHead
        title={section.title}
        subtitle={section.subtitle}
        of={{ input, id: section.id }}
        level={level}
        aside={
          section.asOf !== undefined ? (
            <p className="sb-now__when">
              <Dot />
              <DateText raw={section.asOf} ctx={ctx} />
            </p>
          ) : undefined
        }
      />
      {lead}
      <RichText
        source={section.body}
        input={input}
        className="sb-now__body"
        field={fieldMark(input, 'sections', section.id, 'body')}
      />
    </>
  );
}

/** What the author is putting energy into: a short ruled list, each item at title size. */
export function Focus({ section, input, level }: SectionRendererProps<SectionOf<'focus'>>) {
  const items = section.items.flatMap((item, index) => (present(item) ? [{ item, index }] : []));
  return (
    <>
      <TileHead
        title={section.title}
        subtitle={section.subtitle}
        of={{ input, id: section.id }}
        level={level}
      />
      <ul className="sb-focus" role="list">
        {items.map(({ item, index }) => (
          <li key={index} {...fieldMark(input, 'sections', section.id, 'items', index)}>
            {item}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Playful facts, each with a ring for a bullet. */
export function FunFacts({ section, input, level }: SectionRendererProps<SectionOf<'fun-facts'>>) {
  const items = section.items.flatMap((item, index) => (present(item) ? [{ item, index }] : []));
  return (
    <>
      <TileHead
        title={section.title}
        subtitle={section.subtitle}
        of={{ input, id: section.id }}
        level={level}
      />
      <ul className="sb-rings" role="list">
        {items.map(({ item, index }) => (
          <li key={index} {...fieldMark(input, 'sections', section.id, 'items', index)}>
            {item}
          </li>
        ))}
      </ul>
    </>
  );
}

/** A pull quote at board size, with whoever said it and where. */
export function Quote({ section, input, level }: SectionRendererProps<SectionOf<'quote'>>) {
  const ctx = renderContext(input, section, level);
  return (
    <>
      <TileHead
        title={section.title}
        subtitle={section.subtitle}
        of={{ input, id: section.id }}
        level={level}
      />
      <figure className="sb-pull">
        <blockquote>
          <p>
            {'“'}
            <Mark input={input} at={['sections', section.id, 'text']}>
              {section.text}
            </Mark>
            {'”'}
          </p>
        </blockquote>
        {present(section.attribution) || present(section.source) ? (
          <figcaption>
            {present(section.attribution) ? (
              <span
                className="sb-pull__who"
                {...fieldMark(input, 'sections', section.id, 'attribution')}
              >
                {section.attribution}
              </span>
            ) : null}
            {present(section.attribution) && present(section.source) ? ' ' : null}
            {present(section.source) ? (
              <cite {...fieldMark(input, 'sections', section.id, 'source')}>
                {present(section.sourceUrl) ? (
                  <Out url={section.sourceUrl} ctx={ctx}>
                    {section.source}
                  </Out>
                ) : (
                  section.source
                )}
              </cite>
            ) : null}
          </figcaption>
        ) : null}
      </figure>
    </>
  );
}

/**
 * The ways to get in touch, as the contact section lists them: the
 * identity's email, unless a link already points at it, then the contact
 * record's links, else the portfolio's.
 */
export function contactLinks(input: VariantRenderInput): readonly Link[] {
  return contactEntries(input).map(({ link }) => link);
}

/** contactLinks' links, each with the list item it is: none for the identity's email. */
function contactEntries(
  input: VariantRenderInput,
): readonly { readonly link: Link; readonly at?: readonly AddressSegment[] }[] {
  const { identity, links: portfolioLinks, contact } = input.portfolio;
  const own = Boolean(contact?.links?.length);
  const links = (own ? contact!.links! : portfolioLinks).map((link, index) => ({
    link,
    at: own ? (['contact', 'links', index] as const) : (['links', index] as const),
  }));
  const email = present(identity.email) ? identity.email.trim() : undefined;
  const mailto = email !== undefined ? `mailto:${email}` : undefined;
  return mailto !== undefined &&
    !links.some(({ link }) => link.url.toLowerCase() === mailto.toLowerCase())
    ? [{ link: { platform: 'email', url: mailto, label: email } }, ...links]
    : links;
}

/** The contact ledger: the message, the email at title size, and a ruled row a link. */
export function Contact({ section, input, level }: SectionRendererProps<SectionOf<'contact'>>) {
  const ctx = renderContext(input, section, level);
  const message = input.portfolio.contact?.message;
  const links = contactEntries(input);
  const [first, ...rest] = links;
  const lead = first?.link.url.startsWith('mailto:') ? first : undefined;
  const ledger = lead ? rest : links;
  // A link's name: its own label's or platform's, the identity's email's for the one made from it.
  const nameMarks = (entry: (typeof links)[number]) =>
    entry.at ? linkMarks(input, entry.link, entry.at) : fieldMark(input, 'identity', 'email');
  return (
    <>
      <TileHead
        title={section.title}
        subtitle={section.subtitle}
        of={{ input, id: section.id }}
        level={level}
      />
      {present(message) ? (
        <p className="sb-contact__message" {...fieldMark(input, 'contact', 'message')}>
          {message}
        </p>
      ) : null}
      {lead ? (
        <p className="sb-contact__mail" {...(lead.at ? itemMark(input, ...lead.at) : {})}>
          <Out
            url={lead.link.url}
            ctx={ctx}
            {...(lead.at ? {} : { marks: fieldMark(input, 'identity', 'email') })}
          >
            {formatAddress(lead.link.url)}
          </Out>
        </p>
      ) : null}
      {ledger.length > 0 ? (
        <ul className="sb-contact__links" role="list">
          {ledger.map((entry, index) => {
            const { link } = entry;
            const words = linkWords(link);
            const handle = handleOf(link.url);
            return (
              <li key={index} {...(entry.at ? itemMark(input, ...entry.at) : {})}>
                <Out url={link.url} ctx={ctx}>
                  <span className="sb-contact__name" {...nameMarks(entry)}>
                    {words}
                  </span>
                  {/* The handle, unless it says what the name already does. */}
                  {handle.toLowerCase() !== words.toLowerCase() ? (
                    <span className="sb-contact__where">{handle}</span>
                  ) : null}
                </Out>
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
}

/** The call to action: a poster on the accent, its title at board size and its two actions. */
export function Cta({ section, input, level }: SectionRendererProps<SectionOf<'cta'>>) {
  const ctx = renderContext(input, section, level);
  const actions = (
    [
      ['primaryAction', section.primaryAction],
      ['secondaryAction', section.secondaryAction],
    ] as const
  ).flatMap(([key, action]) => (action ? [{ ...action, key }] : []));
  return (
    <>
      {present(section.title) ? (
        <Heading
          level={level}
          className="sb-poster__title"
          field={fieldMark(input, 'sections', section.id, 'title')}
        >
          {section.title}
        </Heading>
      ) : null}
      <div className="sb-poster__foot">
        {present(section.description) ? (
          <p
            className="sb-poster__text"
            {...fieldMark(input, 'sections', section.id, 'description')}
          >
            {section.description}
          </p>
        ) : null}
        {actions.length > 0 ? (
          <ul className="sb-poster__actions" role="list">
            {actions.map((action, index) => (
              <li key={index}>
                <Button
                  url={action.url}
                  ctx={ctx}
                  tone={index === 0 ? 'strong' : 'ghost'}
                  marks={fieldMark(input, 'sections', section.id, action.key, 'label')}
                >
                  {action.label}
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </>
  );
}
