import {
  hrefFor,
  MediaFigure,
  placedImage,
  renderContext,
  type SectionOf,
  type SectionRendererProps,
} from '@portfolio/kit/sections';
import { derivedMark, fieldMark, itemMark, Mark } from '@portfolio/kit';
import { linkLabel, outbound, present } from '../model';
import { linkMarks, Phrase, Port, Prose, Ui, When, words } from '../parts';

// The About sheet's forms and the general notes (brief §5.4, step 7): the
// lede as a specification, Now as a revision cloud with its delta tag,
// focus as open items, fun facts as flag notes, a quotation referenced, a
// custom section as a general note. Prose is in the body role (SC-M5).

type AboutKind = 'lede' | 'now' | 'focus' | 'fun-facts' | 'quote' | 'custom' | 'cta' | 'contact';
type Props<K extends AboutKind> = SectionRendererProps<SectionOf<K>>;

export function LedeRenderer({ section, input }: Props<'lede'>) {
  // On a phone the lede keeps its first paragraph and folds the rest behind
  // their count, a phone fold like Fig. 1's depth: open in the markup,
  // closed at load below 48rem, no control past a phone (P2 page length).
  const { t, lang } = words(input);
  const parts = section.body.split(/\n\s*\n/).filter((part) => part.trim() !== '');
  if (parts.length < 2)
    return (
      <Prose
        source={section.body}
        input={input}
        className="sx-spec"
        field={fieldMark(input, 'sections', section.id, 'body')}
      />
    );
  // The first paragraph is the body's head, derived; the rest, its body's too, derived (I5).
  return (
    <div className="sx-lede-run">
      <Prose
        source={parts[0]!}
        input={input}
        className="sx-spec"
        field={derivedMark(input, 'sections', section.id, 'body')}
      />
      <details className="sx-run-on" open data-sx-fold="lede">
        <summary className="sx-run-on__sum" data-type-role="label">
          <Ui lang={lang}>{t.moreParagraphs(parts.length - 1)}</Ui>
        </summary>
        <Prose
          source={parts.slice(1).join('\n\n')}
          input={input}
          className="sx-spec"
          field={derivedMark(input, 'sections', section.id, 'body')}
        />
      </details>
    </div>
  );
}

export function NowRenderer({ section, input }: Props<'now'>) {
  const { t, lang } = words(input);
  return (
    <div className="sx-cloud">
      {present(section.asOf) ? (
        <p className="sx-delta" data-type-role="label">
          <span className="sx-delta__mark" aria-hidden="true" />
          <Ui lang={lang}>{t.revisedOn}</Ui> <When raw={section.asOf} input={input} />
        </p>
      ) : null}
      <Prose
        source={section.body}
        input={input}
        field={fieldMark(input, 'sections', section.id, 'body')}
      />
    </div>
  );
}

/** A list section's present items, each with its own index. */
const presentItems = (items: readonly string[]) =>
  items.map((item, index) => ({ item, index })).filter(({ item }) => present(item));

export function FocusRenderer({ section, input }: Props<'focus'>) {
  return (
    <ul className="sx-holds" role="list" data-type-role="body">
      {presentItems(section.items).map(({ item, index }, i) => (
        <li key={i}>
          <Phrase
            source={item}
            input={input}
            field={fieldMark(input, 'sections', section.id, 'items', index)}
          />
        </li>
      ))}
    </ul>
  );
}

export function FunFactsRenderer({ section, input }: Props<'fun-facts'>) {
  return (
    <ol className="sx-flags" role="list" data-type-role="body">
      {presentItems(section.items).map(({ item, index }, i) => (
        <li key={i}>
          <span className="sx-flag" aria-hidden="true">
            {i + 1}
          </span>
          <span>
            <Phrase
              source={item}
              input={input}
              field={fieldMark(input, 'sections', section.id, 'items', index)}
            />
          </span>
        </li>
      ))}
    </ol>
  );
}

export function QuoteRenderer({ section, input }: Props<'quote'>) {
  const by = [section.attribution, section.source].filter(present);
  return (
    <figure className="sx-quote">
      <blockquote data-type-role="quote">
        <p>
          <Phrase
            source={section.text}
            input={input}
            field={fieldMark(input, 'sections', section.id, 'text')}
          />
        </p>
      </blockquote>
      {by.length ? (
        <figcaption data-type-role="body-compact">
          {present(section.attribution) ? (
            <Mark input={input} at={['sections', section.id, 'attribution']}>
              {section.attribution}
            </Mark>
          ) : null}
          {present(section.attribution) && present(section.source) ? ', ' : null}
          {present(section.source) ? (
            section.sourceUrl ? (
              <Port
                href={hrefFor(section.sourceUrl, input)}
                marks={fieldMark(input, 'sections', section.id, 'source')}
              >
                {section.source}
              </Port>
            ) : (
              <cite {...fieldMark(input, 'sections', section.id, 'source')}>{section.source}</cite>
            )
          ) : null}
        </figcaption>
      ) : null}
    </figure>
  );
}

export function CustomRenderer({ section, input }: Props<'custom'>) {
  return (
    <div className="sx-note-block">
      {present(section.body) ? (
        <Prose
          source={section.body}
          input={input}
          field={fieldMark(input, 'sections', section.id, 'body')}
        />
      ) : null}
      {section.items?.length ? (
        <ul className="sx-items" role="list">
          {section.items.map((item, i) => (
            <li key={i} {...itemMark(input, 'sections', section.id, 'items', i)}>
              <p
                data-type-role="title"
                {...fieldMark(input, 'sections', section.id, 'items', i, 'title')}
              >
                {item.title}
              </p>
              {present(item.summary) ? (
                <Prose
                  source={item.summary}
                  input={input}
                  field={fieldMark(input, 'sections', section.id, 'items', i, 'summary')}
                />
              ) : null}
              {(item.media ?? []).map((placement, m) => {
                const placed = placedImage(placement, input, undefined);
                return placed || present(placement.caption) ? (
                  <figure key={m} className="sx-photo">
                    {placed ? (
                      <MediaFigure
                        placed={{ ...placed, caption: undefined }}
                        ctx={renderContext(input, { id: section.id, title: undefined }, 3)}
                        sizes="(min-width: 64rem) 33vw, 100vw"
                        inline
                      />
                    ) : null}
                    {present(placement.caption) ? (
                      <figcaption data-type-role="body-compact">
                        <Phrase
                          source={placement.caption}
                          input={input}
                          field={fieldMark(
                            input,
                            'sections',
                            section.id,
                            'items',
                            i,
                            'media',
                            m,
                            'caption',
                          )}
                        />
                      </figcaption>
                    ) : null}
                  </figure>
                ) : null;
              })}
              {item.links?.length ? (
                <p className="sx-links" data-type-role="body-compact">
                  {item.links.map((link, l) => (
                    <Port
                      key={link.url}
                      href={hrefFor(link.url, input)}
                      marks={linkMarks(input, link, [
                        'sections',
                        section.id,
                        'items',
                        i,
                        'links',
                        l,
                      ])}
                    >
                      {linkLabel(link)}
                    </Port>
                  ))}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function CtaRenderer({ section, input }: Props<'cta'>) {
  return (
    <div className="sx-request">
      {present(section.description) ? (
        <p data-type-role="body">
          <Phrase
            source={section.description}
            input={input}
            field={fieldMark(input, 'sections', section.id, 'description')}
          />
        </p>
      ) : null}
      {section.primaryAction || section.secondaryAction ? (
        <p className="sx-actions">
          {section.primaryAction ? (
            <a
              className="sx-btn sx-btn--primary"
              href={hrefFor(section.primaryAction.url, input)}
              data-type-role="label"
              {...fieldMark(input, 'sections', section.id, 'primaryAction', 'label')}
            >
              {section.primaryAction.label}
            </a>
          ) : null}
          {section.secondaryAction ? (
            <a
              href={hrefFor(section.secondaryAction.url, input)}
              data-out={outbound(section.secondaryAction.url) ? '' : undefined}
              data-type-role="body"
              {...fieldMark(input, 'sections', section.id, 'secondaryAction', 'label')}
            >
              {section.secondaryAction.label}
            </a>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

export function ContactRenderer({ input }: Props<'contact'>) {
  const { contact, identity, links } = input.portfolio;
  const email = present(identity.email) ? identity.email.trim() : undefined;
  const all = [...(contact?.links ?? []), ...links];
  const seen = new Set<string>();
  const shown = all.filter((link) => !seen.has(link.url) && (seen.add(link.url), true));
  // Where a listed link is written: the contact record's, else the portfolio's.
  const linkAt = (link: (typeof all)[number]) => {
    const own = (contact?.links ?? []).indexOf(link);
    return own >= 0
      ? (['contact', 'links', own] as const)
      : (['links', links.indexOf(link)] as const);
  };
  return (
    <div className="sx-end">
      {present(contact?.message) ? (
        <p data-type-role="body">
          <Phrase
            source={contact.message}
            input={input}
            field={fieldMark(input, 'contact', 'message')}
          />
        </p>
      ) : null}
      {email ? (
        <p className="sx-end__mail" data-type-role="headline">
          <a href={`mailto:${email}`} {...fieldMark(input, 'identity', 'email')}>
            {email.includes('@') ? (
              <>
                {email.slice(0, email.indexOf('@') + 1)}
                <wbr />
                {email.slice(email.indexOf('@') + 1)}
              </>
            ) : (
              email
            )}
          </a>
        </p>
      ) : null}
      {shown.length ? (
        <ul className="sx-end__links" role="list" data-type-role="body-compact">
          {shown.map((link) => (
            <li key={link.url}>
              <Port href={hrefFor(link.url, input)} marks={linkMarks(input, link, linkAt(link))}>
                {linkLabel(link)}
              </Port>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
