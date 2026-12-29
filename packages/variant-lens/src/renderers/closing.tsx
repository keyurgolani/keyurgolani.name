import { Fragment, type ReactNode } from 'react';
import { derivedMark, fieldMark, itemMark, Mark } from '@portfolio/kit';
import type { Link } from '@portfolio/schema';
import {
  footerOutline,
  hrefFor,
  LinkText,
  present,
  renderContext,
  renderSection,
  sameTarget,
  sectionRenders,
  type FooterLink,
  type FooterOutline,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import {
  Head,
  labelMark,
  LinkRow,
  linksAt,
  SectionHead,
  Why,
  type Address,
  type RowLink,
} from '../parts';

/** What the closing block shows: the contact section, and the call to action merged into it. */
export interface Closing {
  readonly footer: FooterOutline;
  readonly contact: SectionOf<'contact'> | undefined;
  readonly cta: SectionOf<'cta'> | undefined;
  /** The ids of both, which the page and its index leave to the block. */
  readonly ids: ReadonlySet<string>;
}

export function closingOf(input: VariantRenderInput): Closing {
  const { sections } = input.portfolio;
  const footer = footerOutline(input);
  const contact = sections.find(
    (section): section is SectionOf<'contact'> =>
      section.kind === 'contact' && sectionRenders(section, input),
  );
  const cta = contact
    ? sections.find(
        (section): section is SectionOf<'cta'> =>
          section.kind === 'cta' && section.id === footer.cta?.id,
      )
    : undefined;
  return {
    footer,
    contact,
    cta,
    ids: new Set([contact, cta].flatMap((section) => (section ? [section.id] : []))),
  };
}

/** The sites whose links are often a bare handle, which says nothing of where it leads. */
const SITES: Readonly<Record<string, string>> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  linkedin: 'LinkedIn',
  instagram: 'Instagram',
};

const siteOf = ({ platform }: Link) => SITES[platform?.toLowerCase() ?? ''];

/** A way in with its site's name before the handle, unless the owner's words have it already. */
function named(link: Link): Link {
  const site = siteOf(link);
  return site === undefined ||
    !present(link.label) ||
    link.label.toLowerCase().includes(site.toLowerCase())
    ? link
    : { ...link, label: `${site} ${link.label}` };
}

/** The address as a way in of its own. */
const mailWay = (input: VariantRenderInput, { href, text }: FooterLink): RowLink => ({
  link: { platform: 'email', url: href, label: text },
  marks: fieldMark(input, 'identity', 'email'),
});

/** The contact record's links, or without any, the portfolio's, and where they're written. */
function waysOf({ portfolio: { contact, links } }: VariantRenderInput) {
  return contact?.links?.length
    ? { links: contact.links, at: ['contact', 'links'] as const, own: true }
    : { links, at: ['links'] as const, own: false };
}

/**
 * The ways the block lists, those footerOutline() kept: it keeps them in
 * order, each target once, and none an action or the address reaches.
 */
function keptWays(input: VariantRenderInput, footer: FooterOutline): readonly RowLink[] {
  const { links, at, own } = waysOf(input);
  const kept = own ? (footer.contact?.links ?? []) : footer.links;
  let next = 0;
  return links.flatMap((link, index) => {
    if (kept[next]?.href !== hrefFor(link.url, input)) return [];
    next += 1;
    return [
      {
        link: named(link),
        item: itemMark(input, ...at, index),
        // A site's name may join the owner's words there.
        marks: siteOf(link)
          ? present(link.label)
            ? derivedMark(input, ...at, index, 'label')
            : {}
          : labelMark(input, link, ...at, index),
      },
    ];
  });
}

/** The letters of an address a phone's card holds on one line a step over the text, in the widest face. */
const SHORT_ADDRESS = 22;

/** Words folded into the block's message, and the field they're written in. */
interface Piece {
  readonly text: string;
  readonly at: Address;
}

/** The owner's words on one line however their source wraps, since the message shows only the line breaks this block puts in. */
const piece = (text: string | undefined, ...at: Address): Piece[] =>
  present(text) ? [{ text: text.replace(/\s+/g, ' ').trim(), at }] : [];

/** The message: its lines, each the owner's passages in a row. */
function Message({
  input,
  lines,
}: {
  readonly input: VariantRenderInput;
  readonly lines: readonly (readonly Piece[])[];
}) {
  const held = lines.filter((line) => line.length > 0);
  if (held.length === 0) return null;
  return (
    <p className="pf-message">
      {input.marks
        ? held.map((line, row) => (
            <Fragment key={row}>
              {row > 0 ? '\n' : null}
              {line.map(({ text, at }, index) => (
                <Fragment key={index}>
                  {index > 0 ? ' ' : null}
                  <Mark input={input} at={at} derived>
                    {text}
                  </Mark>
                </Fragment>
              ))}
            </Fragment>
          ))
        : held.map((line) => line.map(({ text }) => text).join(' ')).join('\n')}
    </p>
  );
}

/** The call to action's actions, the primary one first. */
function Actions({ section, input, level }: SectionRendererProps<SectionOf<'cta'>>) {
  const ctx = renderContext(input, section, level);
  const actions = (['primaryAction', 'secondaryAction'] as const).flatMap((key) => {
    const link = section[key];
    return link ? [{ key, link }] : [];
  });
  return actions.length > 0 ? (
    <ul className="pf-actions" role="list">
      {actions.map(({ key, link }) => (
        <li key={key}>
          <LinkText
            link={link}
            ctx={ctx}
            className={key === 'primaryAction' ? 'pf-action' : 'pf-action pf-action--quiet'}
            marks={labelMark(input, link, 'sections', section.id, key)}
          />
        </li>
      ))}
    </ul>
  ) : null;
}

/** A call to action under its own heading. */
export function Cta({ section, input, level }: SectionRendererProps<SectionOf<'cta'>>) {
  return (
    <>
      <SectionHead section={section} ctx={renderContext(input, section, level)} />
      {present(section.description) ? (
        <p className="pf-message" {...fieldMark(input, 'sections', section.id, 'description')}>
          {section.description}
        </p>
      ) : null}
      <Actions section={section} input={input} level={level} />
    </>
  );
}

/** The contact record's own message. */
const contactMessage = (input: VariantRenderInput) => {
  const message = input.portfolio.contact?.message;
  return present(message) ? (
    <p className="pf-message" {...fieldMark(input, 'contact', 'message')}>
      {message}
    </p>
  ) : null;
};

/** A contact section by itself: its message, the address unless a link has it, and the ways in. */
export function Contact({ section, input, level }: SectionRendererProps<SectionOf<'contact'>>) {
  const { email } = footerOutline(input);
  const { links, at } = waysOf(input);
  const mailed = links.some(({ url }) => url.toLowerCase() === email?.href.toLowerCase());
  const ctx = renderContext(input, section, level);
  return (
    <>
      <SectionHead section={section} ctx={ctx} />
      {contactMessage(input)}
      <LinkRow
        links={[
          ...(email && !mailed ? [mailWay(input, email)] : []),
          ...linksAt(input, links, ...at),
        ]}
        ctx={ctx}
      />
    </>
  );
}

/**
 * The page's one closing block, its two sections each in a frame of its own
 * so both anchors land:
 * - the contact section's frame holds it all;
 * - inside, the call to action leads, under one heading, the contact's title
 *   or else its own, and one message, opening on its title when the heading
 *   didn't take it, then its description with the contact's message folded
 *   in; then its actions, the primary one set apart, with the address beside
 *   them as text when an action mails it;
 * - then every other way to get in touch, quieter, each place once.
 * A call to action in another language than the contact keeps its own heading
 * and message, a level down, after the contact's.
 * It answers every reason, so where the page asks for one it stands lit from
 * the start, and says so on the head of its rim.
 */
export function ClosingBlock({
  input,
  closing: { footer, contact, cta },
  asks,
  uiLang,
}: {
  readonly input: VariantRenderInput;
  readonly closing: Closing;
  readonly asks: boolean;
  readonly uiLang: 'en' | undefined;
}) {
  if (!contact) return null;
  const { email } = footer;
  const merged = cta !== undefined && cta.lang === contact.lang;
  // An action mails the address when it reaches it, a subject it presets or not.
  const mailed = [footer.cta?.primary, footer.cta?.secondary].some(
    (action) => action && email && sameTarget(action.href, email.href),
  );
  const ways = keptWays(input, footer);
  // The address as the block shows it, whether the owner gave it as theirs or among the ways in.
  const mail =
    email?.text ?? ways.find(({ link }) => link.platform?.toLowerCase() === 'email')?.link.label;

  const ask = cta
    ? renderSection(
        cta,
        input,
        {
          renderers: {
            cta: (props) => (
              <>
                {merged ? <MergedHead contact={contact} {...props} /> : <Cta {...props} />}
                {merged ? <Actions {...props} /> : null}
                {email && mailed ? (
                  <p className="lens-closing__address" {...fieldMark(input, 'identity', 'email')}>
                    {email.text}
                  </p>
                ) : null}
              </>
            ),
          },
          Frame: ({ frame, children }) => (
            <section {...frame} className="lens-closing__ask">
              {children}
            </section>
          ),
        },
        { level: merged ? 2 : 3 },
      )
    : null;

  return renderSection(
    contact,
    input,
    {
      renderers: {
        contact: ({ section, level }) => {
          const ctx = renderContext(input, section, level);
          return (
            <>
              {merged ? (
                ask
              ) : (
                <>
                  <SectionHead section={section} ctx={ctx} />
                  {contactMessage(input)}
                </>
              )}
              <LinkRow
                links={[...(email && !mailed ? [mailWay(input, email)] : []), ...ways]}
                ctx={ctx}
              />
              {merged ? null : ask}
              {asks ? <Why uiLang={uiLang}>Whatever brings you here</Why> : null}
            </>
          );
        },
      },
      Frame: ({ frame, children }) => (
        <section
          {...frame}
          className={asks ? 'lens-closing lens-lit' : 'lens-closing'}
          // An address of a phone line's length is set a step larger there.
          data-address={present(mail) && mail.length <= SHORT_ADDRESS ? 'short' : undefined}
        >
          {children}
        </section>
      ),
    },
    { level: 2 },
  );
}

/**
 * The block's one heading and one message. The contact's title is the
 * heading, the words the hero's link and the Contact destination promise,
 * and the call to action's title opens the message on a line of its own, so
 * every title the owner wrote shows and none is a second heading.
 */
function MergedHead({
  section: cta,
  contact,
  input,
  level,
}: SectionRendererProps<SectionOf<'cta'>> & { readonly contact: SectionOf<'contact'> }): ReactNode {
  const own = ['sections', cta.id] as const;
  const from = (key: 'title' | 'subtitle') =>
    present(contact[key])
      ? { text: contact[key], at: ['sections', contact.id, key] }
      : { text: cta[key], at: [...own, key] };
  const opening = (key: 'title' | 'subtitle') =>
    present(contact[key]) ? piece(cta[key], ...own, key) : [];
  return (
    <>
      <Head input={input} level={level} title={from('title')} subtitle={from('subtitle')} />
      <Message
        input={input}
        lines={[
          opening('title'),
          opening('subtitle'),
          [
            ...piece(cta.description, ...own, 'description'),
            ...piece(input.portfolio.contact?.message, 'contact', 'message'),
          ],
        ]}
      />
    </>
  );
}
