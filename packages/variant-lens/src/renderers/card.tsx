import type { ReactNode } from 'react';
import { fitValue, type Fit } from '../lens';
import { lettersOf } from '../long-words';
import { uiDirOf } from '../parts';
import { placesOf, type Place } from '../rows';

/** Where a card stands on a wide window, and on a middle one. */
export interface Places {
  readonly wide: Place;
  readonly middle: Place;
}

/**
 * One card of the grid: a record's own entry, and on the head of its rim why
 * it fits each lens it fits, which shows only while that lens is on.
 */
export function Card({
  fits,
  wide,
  place,
  figure,
  uiLang,
  children,
}: {
  readonly fits: readonly Fit[];
  /** Two columns where there are two; 'word' when only a long word asks for them, so its title stays its neighbours' size. */
  readonly wide: boolean | 'word';
  readonly place: Places | undefined;
  /** In a run of figures with one given as a word or two: which of them this is, since they share one size. */
  readonly figure?: 'words' | 'number' | undefined;
  readonly uiLang: 'en' | undefined;
  readonly children: ReactNode;
}) {
  return (
    <li
      className={wide ? 'lens-rec lens-rec--wide' : 'lens-rec'}
      data-wide={wide === 'word' ? 'word' : undefined}
      data-fit={fitValue(fits.map(({ lens }) => lens))}
      data-span={place?.wide.span}
      data-rows={place?.wide.rows}
      data-middle={place?.middle.span}
      data-middle-rows={place?.middle.rows}
      data-figure={figure}
    >
      <ul className="lens-rec__entry" role="list">
        {children}
      </ul>
      {fits.map((fit) => (
        <p
          key={fit.lens}
          className="lens-rec__why"
          data-for={fit.lens}
          data-type-role="label"
          lang={uiLang}
        >
          <span className="lens-rec__tag" dir={uiDirOf(uiLang)}>
            For you
          </span>
          <span dir={uiDirOf(uiLang)}>{fit.why}</span>
        </p>
      ))}
    </li>
  );
}

/** Each record's place in the grid, from what its card shows. */
export function placesFor(
  records: readonly {
    readonly title?: string | undefined;
    readonly highlights?: readonly unknown[] | undefined;
    readonly achievements?: readonly unknown[] | undefined;
    readonly awards?: readonly unknown[] | undefined;
    readonly evidence?: readonly unknown[] | undefined;
  }[],
  shows: (index: number) => unknown,
  long: (index: number) => boolean,
): readonly Places[] {
  const weighed = records.map((record, index) => {
    const title = record.title?.length ?? 0;
    const lists = [record.highlights, record.achievements].filter((list) => list?.length);
    return {
      title,
      letters: Math.max(0, lettersOf(shows(index)) - title),
      // Two lists have no one place beside the rest, so they count as its text.
      listed: lists.length === 1 && !record.awards?.length ? lettersOf(lists[0]) : 0,
      items: lists.reduce((sum, list) => sum + (list?.length ?? 0), 0),
      cited: record.evidence?.length ?? 0,
      long: long(index),
    };
  });
  const middle = placesOf(weighed, 'middle');
  return placesOf(weighed).map((wide, index) => ({ wide, middle: middle[index]! }));
}
