import type { SectionRenderer, SectionOf } from '@portfolio/kit/sections';
import { anchorSection, hrefFor, navigationModel, pageOutline } from '@portfolio/kit/sections';
import { controlsOf, cwdOf, DIRECTORIES, proofLines, thesisOf } from '../model';
import { derivedMark, fieldMark, itemMark, Mark } from '@portfolio/kit';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';
import { external, Link, Ps1, Sr, uiLangOf, Words } from '../parts';
import { promptOf } from '../model';

// whoami (hero): printed as neofetch would. The output's first line is the
// thesis (SH-M1, N5), the page's h1 with the owner's name as its visible
// prefix, the hero's lines as # comments under it; then a box rule, the
// identity as key and value facts with the curation proof, the owner's
// actions as whiptail buttons, and a tab completion of the five directories. No greeting comment (SH-M1: the
// thesis leads; the hero's greeting is ruled out in the quality unit).

/**
 * A proof line's words in a preview render: its record's title (derived where set plain) or its
 * statement's first sentence; a metric's words from its key are the composition's.
 */
function proofWords(
  line: ReturnType<typeof proofLines>[number],
  input: Parameters<SectionRenderer<SectionOf<'hero'>>>[0]['input'],
) {
  const entry = input.portfolio.evidence.find((one) => one.id === line.id);
  if (!entry || !line.words) return line.words;
  const key =
    line.words === entry.title || (entry.type !== 'metric' && entry.title !== undefined)
      ? 'title'
      : entry.type !== 'metric' && entry.statement !== undefined
        ? 'statement'
        : undefined;
  if (key === undefined || (entry.type === 'metric' && line.words !== entry.title))
    return line.words;
  return (
    <Mark input={input} at={['evidence', line.id, key]} derived={line.words !== entry[key]}>
      {line.words}
    </Mark>
  );
}

export const Whoami: SectionRenderer<SectionOf<'hero'>> = ({ section, input, level }) => {
  const { portfolio } = input;
  const { identity } = portfolio;
  const uiLang = uiLangOf(input);
  const thesis = thesisOf(input);
  const name = (section.name ?? identity.name).trim();
  const Heading = `h${level}` as 'h1';
  const headingId = `${input.ids.prefix}${section.id}--h`;
  const proof = proofLines(input);
  // The hero's tagline, subtitle and subtagline print as # comment lines directly under the
  // thesis, the tagline unless it is the thesis, each once: whoami's own output, not a stack
  // of free paragraphs.
  const noted = [
    [thesis.source === 'hero' ? undefined : section.tagline, 'tagline'],
    [section.subtitle, 'subtitle'],
    [section.subtagline, 'subtagline'],
  ] as const;
  const notes = noted
    .filter(
      ([text], i, all) =>
        text !== undefined &&
        text.trim() !== '' &&
        text !== thesis.text &&
        all.findIndex(([one]) => one === text) === i,
    )
    .map(([text, key]) => ({ text: text!, key }));
  // The headline's source: the thesis's first sentence, the hero's tagline, the identity's, or the name.
  const thesisAt: readonly AddressSegment[] =
    thesis.source === 'thesis'
      ? ['practice', 'thesis']
      : thesis.source === 'hero'
        ? ['sections', section.id, 'tagline']
        : thesis.source === 'tagline'
          ? ['identity', 'tagline']
          : ['identity', 'name'];
  const thesisValue =
    thesis.source === 'thesis'
      ? portfolio.practice?.thesis
      : thesis.source === 'hero'
        ? section.tagline
        : thesis.source === 'tagline'
          ? identity.tagline
          : identity.name;
  const thesisMarks =
    thesis.text === thesisValue ? fieldMark(input, ...thesisAt) : derivedMark(input, ...thesisAt);
  const nameAt: readonly AddressSegment[] =
    section.name !== undefined ? ['sections', section.id, 'name'] : ['identity', 'name'];
  const nameMarks =
    name === (section.name ?? identity.name)
      ? fieldMark(input, ...nameAt)
      : derivedMark(input, ...nameAt);
  const model = navigationModel(pageOutline(input));
  const directories = DIRECTORIES.flatMap((id) => model.primary.filter((d) => d.id === id));
  const { prompt } = controlsOf(input);
  return (
    <div className="sh-who">
      <Heading className="sh-who__h" id={headingId}>
        {thesis.source === 'name' ? (
          <span className="sh-who__thesis" {...nameMarks}>
            {name}
          </span>
        ) : (
          <>
            <span className="sh-who__name">
              <Mark input={input} at={nameAt} derived={name !== (section.name ?? identity.name)}>
                {name}
              </Mark>
              <Sr>: </Sr>
            </span>
            <span className="sh-who__thesis" {...thesisMarks}>
              {thesis.text}
            </span>
          </>
        )}
      </Heading>
      {notes.length > 0 ? (
        <div className="sh-who__notes">
          {notes.map(({ text, key }, i) => (
            <p key={i} className="sh-sub">
              <span className="sh-cmt__hash" aria-hidden="true">
                #{' '}
              </span>
              <Mark input={input} at={['sections', section.id, key]}>
                {text}
              </Mark>
            </p>
          ))}
        </div>
      ) : null}
      <p className="sh-who__rule" aria-hidden="true" />
      <div className="sh-who__split">
        <dl className="sh-kv">
          {identity.tagline && thesis.source !== 'tagline' ? (
            <div>
              <dt>
                <Words lang={uiLang}>tagline</Words>
              </dt>
              <dd {...fieldMark(input, 'identity', 'tagline')}>{identity.tagline}</dd>
            </div>
          ) : null}
          {identity.pronouns ? (
            <div>
              <dt>
                <Words lang={uiLang}>pronouns</Words>
              </dt>
              <dd {...fieldMark(input, 'identity', 'pronouns')}>{identity.pronouns}</dd>
            </div>
          ) : null}
          {identity.location ? (
            <div>
              <dt>
                <Words lang={uiLang}>location</Words>
              </dt>
              <dd {...fieldMark(input, 'identity', 'location')}>{identity.location}</dd>
            </div>
          ) : null}
          {identity.email ? (
            <div>
              <dt>
                <Words lang={uiLang}>mail</Words>
              </dt>
              <dd>
                <a
                  href={`mailto:${identity.email.trim()}`}
                  {...(identity.email.trim() === identity.email
                    ? fieldMark(input, 'identity', 'email')
                    : derivedMark(input, 'identity', 'email'))}
                >
                  {identity.email.trim()}
                </a>
              </dd>
            </div>
          ) : null}
          {proof.length > 0 ? (
            <div>
              <dt>
                <Words lang={uiLang}>proof</Words>
              </dt>
              <dd>
                <ul className="sh-kv__list sh-kv__list--rows">
                  {proof.map((line) => {
                    const home = anchorSection({ id: line.id }, input);
                    const body = (
                      <>
                        {line.figure ? <b className="sh-fig">{line.figure}</b> : null}
                        {line.figure && line.words ? ' ' : null}
                        {proofWords(line, input)}
                        {line.year ? <span className="sh-faint"> {line.year}</span> : null}
                      </>
                    );
                    return (
                      <li key={line.id} {...itemMark(input, 'evidence', line.id)}>
                        {home ? <a href={hrefFor(`#${home.id}`, input)}>{body}</a> : body}
                      </li>
                    );
                  })}
                </ul>
              </dd>
            </div>
          ) : null}
          {portfolio.links.length > 0 ? (
            <div>
              <dt>
                <Words lang={uiLang}>links</Words>
              </dt>
              <dd>
                <ul className="sh-kv__list">
                  {portfolio.links.map((link, index) => (
                    <li key={link.url} {...itemMark(input, 'links', index)}>
                      <Link
                        url={link.url}
                        input={input}
                        marks={
                          link.label !== undefined ? fieldMark(input, 'links', index, 'label') : {}
                        }
                      >
                        {link.label ?? link.platform ?? link.url}
                      </Link>
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          ) : null}
        </dl>
        <div className="sh-who__pitch">
          {section.ctas && section.ctas.length > 0 ? (
            <ul className="sh-btns">
              {section.ctas.map((cta, i) => (
                <li key={cta.url} {...itemMark(input, 'sections', section.id, 'ctas', i)}>
                  <a
                    className={i === 0 ? 'sh-btn sh-btn--primary' : 'sh-btn'}
                    href={hrefFor(cta.url, input)}
                  >
                    <span className="sh-btn__ang" aria-hidden="true">
                      &lt;
                    </span>
                    <span
                      className="sh-btn__label"
                      {...fieldMark(input, 'sections', section.id, 'ctas', i, 'label')}
                    >
                      {cta.label}
                    </span>
                    {external(cta.url) ? <span aria-hidden="true">{' ↗'}</span> : null}
                    <span className="sh-btn__ang" aria-hidden="true">
                      &gt;
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          {directories.length > 0 ? (
            <div className="sh-complete">
              <p aria-hidden="true">
                <Ps1 prompt={promptOf(input)} cwd="~" style={prompt} /> cd{' '}
                <span className="sh-faint">⇥</span>
              </p>
              <nav aria-label="Directories" lang={uiLang}>
                <ul>
                  {directories.map((destination) => (
                    <li key={destination.id}>
                      <a href={destination.href} lang={destination.lang}>
                        {cwdOf(destination.id, model).slice(2)}/
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
