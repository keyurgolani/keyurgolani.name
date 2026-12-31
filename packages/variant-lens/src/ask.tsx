import { fieldMark, itemMark } from '@portfolio/kit';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { litBy, type LensReason, type PathRecord, type Start } from './lens';
import { Directed, uiDirOf } from './parts';
import { wholeWords } from './whole';

/**
 * The lens question, the label of its group of reasons, which dock under the
 * top of the window as the page scrolls. Choosing one stages a path: the records that fit
 * light where they stand, and the stage line, how many lit, Keep and Clear,
 * takes the question's place, so the bar keeps its size and stays docked.
 * The stage comes before the reasons in the markup as it does on screen, so
 * after Clear, which hides itself, the next Tab lands on them. Native form
 * state only: Clear is the form's reset, and method="dialog" outside a
 * dialog never navigates.
 */
export function Ask({
  input,
  records,
  reasons,
  uiLang,
}: {
  readonly input: VariantRenderInput;
  readonly records: readonly PathRecord[];
  readonly reasons: readonly LensReason[];
  readonly uiLang: 'en' | undefined;
}) {
  const p = input.ids.prefix;
  const question = `${p}lens--question`;
  const dir = uiDirOf(uiLang);
  return (
    <form
      className="lens-ask"
      method="dialog"
      autoComplete="off"
      aria-labelledby={question}
      lang={uiLang}
    >
      {/*
       * The question is English: in a page in another language each of its
       * lines reads left to right, as an inner run, so the bar keeps the
       * page's layout and its reasons run in the page's direction.
       */}
      <div className="lens-ask__lead">
        <span id={question} className="lens-ask__question" data-type-role="title">
          <Directed dir={dir}>What brings you here?</Directed>
        </span>
        <div className="lens-stage">
          <div className="lens-stage__notes" aria-live="polite">
            {reasons.map((lens) => (
              <p key={lens.id} className="lens-stage__note" data-for={lens.id}>
                {/*
                 * How many lit, and the way to the first of them: they keep their places
                 * through the grid, which may be far from the reader. One English run, "3 of
                 * 12 records lit for hiring", "3 of 12 lit" where the bar is short of room.
                 */}
                <a
                  className="lens-stage__go"
                  href={
                    records.find(({ fits }) => fits.includes(lens.id))?.href ?? `#${p}lens--path`
                  }
                >
                  <span dir={dir}>
                    <b className="lens-stage__count" data-type-role="numeric">
                      {`${litBy(records, lens.id)} `}
                    </b>
                    of {records.length} <span className="lens-long">records </span>lit
                    <span className="lens-long"> for {lens.noun}</span>
                    <span className="lens-spoken">. Go to the first</span>
                  </span>
                </a>
              </p>
            ))}
          </div>
          <div className="lens-stage__keeps">
            {reasons.map((lens) => (
              <label key={lens.id} className="lens-keep" data-for={lens.id}>
                <input
                  className="lens-keep__input"
                  type="checkbox"
                  name={`${p}lens--keep-${lens.id}`}
                  value={lens.id}
                />
                <span className="lens-keep__off" dir={dir}>
                  Keep<span className="lens-long"> this path</span>
                </span>
                <span className="lens-keep__on" dir={dir}>
                  Kept
                </span>
              </label>
            ))}
          </div>
          <button type="reset" className="lens-clear" data-ui-slot="action" data-emphasis="quiet">
            <span data-ui-slot="action.label" dir={dir}>
              Clear
            </span>
          </button>
        </div>
      </div>
      <div className="lens-ask__reasons" role="radiogroup" aria-labelledby={question}>
        {reasons.map((lens) => (
          <label key={lens.id} className="lens-reason">
            <input
              className="lens-reason__input"
              type="radio"
              name={`${p}lens--reason`}
              value={lens.id}
            />
            <span className="lens-reason__text" data-type-role="label" dir={dir}>
              {lens.label}{' '}
              <span className="lens-reason__count" data-type-role="numeric">
                {litBy(records, lens.id)}
              </span>
            </span>
          </label>
        ))}
      </div>
    </form>
  );
}

/** A path's line: its reason, and the first thing to read on it. */
export interface Line {
  readonly lens: LensReason;
  readonly first: Start;
}

/** A line for each path: under the question once its reason is chosen, and at the page's end once it's kept. */
export function Lines({
  input,
  className,
  lines,
  uiLang,
}: {
  readonly input: VariantRenderInput;
  readonly className: 'lens-open' | 'lens-close';
  readonly lines: readonly Line[];
  readonly uiLang: 'en' | undefined;
}) {
  if (lines.length === 0) return null;
  return (
    <div className={className}>
      {lines.map(({ lens, first }) => (
        <p
          key={lens.id}
          className={`${className}__line`}
          data-for={lens.id}
          data-type-role={className === 'lens-close' ? 'headline' : undefined}
        >
          {/*
           * The line is English, one run left to right in a page in another
           * language, the title it names after its words; the title, the
           * owner's, keeps its own direction.
           */}
          <Directed dir={uiDirOf(uiLang)}>
            <span lang={uiLang}>{lens.close}</span>{' '}
            <a
              href={first.href}
              lang={first.lang}
              dir={uiLang ? 'auto' : undefined}
              {...itemMark(input, ...first.at)}
              {...fieldMark(input, ...first.at, 'title')}
            >
              {wholeWords(first.title)}
            </a>
          </Directed>
        </p>
      ))}
    </div>
  );
}
