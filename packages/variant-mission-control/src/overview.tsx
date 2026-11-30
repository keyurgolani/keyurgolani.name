import type { CSSProperties, ReactElement } from 'react';
import { derivedMark, fieldMark, itemMark } from '@portfolio/kit';
import { formatFigure, renderContext, RichText } from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { chromeIds, currentRole, dateText, said, type Board, type HomeModel } from './model';
import { Bar } from './wall/panel';
import { CountText, traceAttrs, Words } from './parts';

// The Overview board, the first view: one measured instrument. The anchor
// panel (the name at title size as the page's h1 in its bar, the role line,
// the thesis's first sentence at lede size, the hero's status line and its
// actions), the square readouts, and Latest. The owner's overviewTail, if
// any, follows as ordinary panels. The thesis's first sentence is the
// lede, and its rest the standfirst right under it: one statement,
// continued (MC-M1). The hero's tagline opens About's lede panel. The readouts and Latest summarise
// other boards (K-1's grouping is display only, so the metrics and the
// dated records stay where the map puts them): each links where its
// record is.

/** The boards that hold the sections named, in the wall's order. */
const boardsHolding = (model: HomeModel, sections: ReadonlySet<string>): readonly Board[] =>
  model.boards.filter((board) => board.sections.some((section) => sections.has(section.id)));

/** Links to each board, joined as a list in words: "Work, Writing and Record". */
function BoardLinks({ boards, uiLang }: { boards: readonly Board[]; uiLang: 'en' | undefined }) {
  return (
    <>
      {boards.map((board, index) => (
        <span key={board.id}>
          {index === 0 ? null : (
            <Words lang={uiLang}>{index === boards.length - 1 ? ' and ' : ', '}</Words>
          )}
          <a className="mc-link" href={board.href} lang={board.lang}>
            {board.label}
          </a>
        </span>
      ))}
    </>
  );
}

/** The anchor panel: its bar holds the h1; its body holds the thesis's and the hero's frames. */
export function Anchor({
  input,
  model,
  parts,
  span,
}: {
  input: VariantRenderInput;
  model: HomeModel;
  parts: { thesis: ReactElement | null; hero: ReactElement | null };
  span: number;
}) {
  const ids = chromeIds(input.ids.prefix);
  const { identity } = input.portfolio;
  const meta = (
    [
      [identity.pronouns, 'pronouns'],
      [identity.location, 'location'],
    ] as const
  ).filter(
    (item): item is readonly [string, 'pronouns' | 'location'] =>
      typeof item[0] === 'string' && item[0].trim() !== '',
  );
  // The role line's entry: the current role, else the identity's tagline stands for it.
  const current = currentRole(input);
  return (
    <div className="mc-panel mc-anchor" data-span={span}>
      <header className="mc-bar mc-anchor__bar">
        <h1 className="mc-name" id={ids.name} {...fieldMark(input, 'identity', 'name')}>
          {identity.name}
        </h1>
        {meta.length > 0 ? (
          <p className="mc-bar__meta">
            {meta.map(([item, key]) => (
              <span key={item} {...fieldMark(input, 'identity', key)}>
                {item}
              </span>
            ))}
          </p>
        ) : null}
      </header>
      <div className="mc-anchor__body">
        {model.role ? (
          <p className="mc-role" {...(current ? itemMark(input, 'chronology', current.id) : {})}>
            <span
              {...(current
                ? fieldMark(input, 'chronology', current.id, 'title')
                : fieldMark(input, 'identity', 'tagline'))}
            >
              {model.role.title}
            </span>
            {model.role.organization ? (
              <>
                <Words lang={model.uiLang}>{' at '}</Words>
                <span
                  className="mc-role__org"
                  {...(current ? fieldMark(input, 'chronology', current.id, 'organization') : {})}
                >
                  {model.role.organization}
                </span>
              </>
            ) : null}
          </p>
        ) : null}
        {/* With no hero and no thesis on the Overview, no part draws the lede: the anchor does (N5). */}
        {!model.ledeInPart && model.lede ? (
          <p className="mc-lede">
            {/* With no part on the Overview, the lede is the identity's tagline. */}
            <RichText
              source={model.lede}
              inline
              input={input}
              field={
                model.lede === identity.tagline
                  ? fieldMark(input, 'identity', 'tagline')
                  : undefined
              }
            />
          </p>
        ) : null}
        {parts.thesis}
        {parts.hero}
      </div>
    </div>
  );
}

/** The square readouts: each metric's figure and the first clause of what it counts, linking to its record. */
/**
 * A readout's figure, its length in characters handed to the stylesheet: a figure too long for its
 * square is set small enough to fit it, and only such a figure.
 */
function Figure({ text }: { text: string }) {
  return (
    <span className="mc-num" style={{ '--layout-figure-length': text.length } as CSSProperties}>
      {text}
    </span>
  );
}

/**
 * A readout's label's field: its statement where the first clause is all of it (derived where its
 * stop drops), else its title. A clause cut from a longer statement is unmarked.
 */
function readoutMarks(input: VariantRenderInput, readout: { id: string; label?: string }) {
  const record = input.portfolio.evidence.find((each) => each.id === readout.id);
  if (!record || readout.label === undefined) return {};
  if (said(record.statement)) {
    const whole = record.statement.replace(/\s+/g, ' ').trim();
    if (readout.label === whole) return fieldMark(input, 'evidence', record.id, 'statement');
    return readout.label === whole.replace(/[.!?]$/, '')
      ? derivedMark(input, 'evidence', record.id, 'statement')
      : {};
  }
  return fieldMark(input, 'evidence', record.id, 'title');
}

/** A Latest item's record: its item, and the field its title shows. */
function latestMarks(input: VariantRenderInput, id: string) {
  const work = input.portfolio.works.find((each) => each.id === id);
  if (work) {
    return { item: itemMark(input, 'works', id), text: fieldMark(input, 'works', id, 'title') };
  }
  const record = input.portfolio.evidence.find((each) => each.id === id);
  if (!record) return { item: {}, text: {} };
  return {
    item: itemMark(input, 'evidence', id),
    text: fieldMark(input, 'evidence', id, record.title !== undefined ? 'title' : 'statement'),
  };
}

export function Readouts({
  input,
  model,
  span,
}: {
  input: VariantRenderInput;
  model: HomeModel;
  span: number;
}) {
  const found = model.readouts;
  if (!found) return null;
  const ids = chromeIds(input.ids.prefix);
  const ctx = renderContext(input, { id: found.section.id, title: found.section.title }, 2);
  const [ledger] = boardsHolding(model, new Set([found.section.id]));
  return (
    <section
      className="mc-panel mc-readouts"
      data-span={span}
      aria-labelledby={ids.readoutsTitle}
      data-count={found.readouts.length}
    >
      {/* The squares summarise a metric section that renders in full on its own board, under
          the owner's title. So the title shows once, there: this bar is the readouts', and
          the panel's foot routes to that ledger, on the band's last line beside Latest's. */}
      <Bar
        level={2}
        id={ids.readoutsTitle}
        title={<Words lang={model.uiLang}>Readouts</Words>}
        meta={
          <CountText
            count={{ n: found.readouts.length, one: 'metric', many: 'metrics' }}
            uiLang={model.uiLang}
          />
        }
      />
      <ul className="mc-readouts__grid">
        {found.readouts.map((readout) => (
          <li
            key={readout.id}
            className="mc-readout"
            lang={readout.lang}
            {...traceAttrs(readout.id, model)}
            {...itemMark(input, 'evidence', readout.id)}
          >
            <a className="mc-readout__link" href={readout.href}>
              {readout.label ? (
                <span className="mc-readout__label" {...readoutMarks(input, readout)}>
                  {readout.label}
                </span>
              ) : null}
              <span className="mc-readout__figure">
                {readout.value !== undefined ? (
                  <Figure text={formatFigure(readout.value, ctx)} />
                ) : null}
                {readout.unit ? <span className="mc-readout__unit">{readout.unit}</span> : null}
              </span>
            </a>
          </li>
        ))}
      </ul>
      {ledger ? (
        <p className="mc-panel__foot">
          <a className="mc-link" href={`#${input.ids.prefix}${found.section.id}`}>
            <Words lang={model.uiLang}>Ledger on </Words>
            <span lang={ledger.lang}>{ledger.label}</span>
          </a>
        </p>
      ) : null}
    </section>
  );
}

/** Latest: the newest dated records, as many as the control allows, and how many there are in all. */
export function Latest({
  input,
  model,
  span,
}: {
  input: VariantRenderInput;
  model: HomeModel;
  span: number;
}) {
  if (model.latestShown === 0) return null;
  const ids = chromeIds(input.ids.prefix);
  const shown = model.latest.slice(0, model.latestShown);
  // The rest are on whichever boards hold them, each linked: not one board for all.
  const rest = boardsHolding(
    model,
    new Set(model.latest.slice(shown.length).map((item) => item.section)),
  );
  return (
    <section className="mc-panel mc-latest" data-span={span} aria-labelledby={ids.latestTitle}>
      <Bar
        level={2}
        id={ids.latestTitle}
        title={<Words lang={model.uiLang}>Latest</Words>}
        meta={
          <span className="mc-count">
            <span className="mc-num">{shown.length}</span> <Words lang={model.uiLang}>of</Words>{' '}
            <span className="mc-num">{model.latest.length}</span>{' '}
            <Words lang={model.uiLang}>dated records</Words>
          </span>
        }
      />
      <ol className="mc-latest__list">
        {shown.map((item) => (
          <li
            key={item.id}
            className="mc-latest__item"
            {...traceAttrs(item.id, model)}
            {...latestMarks(input, item.id).item}
          >
            <p className="mc-latest__when">
              <time className="mc-num" dateTime={item.date}>
                {dateText(item.date, input.portfolio.locale)}
              </time>{' '}
              <Words lang={model.uiLang}>{item.kind}</Words>
            </p>
            <a
              className="mc-latest__title"
              href={item.href}
              lang={item.lang}
              {...latestMarks(input, item.id).text}
            >
              {item.title}
            </a>
          </li>
        ))}
      </ol>
      {rest.length > 0 ? (
        <p className="mc-panel__foot">
          <Words lang={model.uiLang}>The rest on </Words>
          <BoardLinks boards={rest} uiLang={model.uiLang} />
        </p>
      ) : null}
    </section>
  );
}
