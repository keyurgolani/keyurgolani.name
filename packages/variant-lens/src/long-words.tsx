/*
 * What a very long word or record does to the layout. The tagline steps down
 * the type scale only where its longest word, in the face the visitor's
 * browser draws, is wider than the line (styles.css, "The tagline's fit"):
 * the browser measures hidden copies of the words. A record whose title or facts
 * hold a word the narrowest column can't takes two columns, which the server
 * has to settle, so there the letters are counted. So does a long record,
 * which one column would draw as a thin strip of short lines.
 */
import type { ReactElement } from 'react';
import { kept, wholeWords } from './whole';

/** A character of the scripts written without spaces: a line may break between any two of them. */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
    .source;
const LETTER = /[\p{L}\p{M}]/u.source;

/** An unbroken run of at least so many letters, in a script that spaces its words. */
const runOf = (letters: number) => new RegExp(`(?:(?!${UNSPACED})${LETTER}){${letters},}`, 'u');

/** A word of so many letters is wider than the narrowest column in a fixed-width face, in a title or at the body's size. */
const LONG = runOf(18);

/** Any shorter word long enough to be weighed. */
const WORDS = new RegExp(runOf(11).source, 'gu');

/** How wide a word is in letters of a middling width, as the widest face, a proportional one, draws them. */
const weightOf = (word: string): number =>
  [...word].reduce(
    (sum, letter) => sum + (/[mwMW]/.test(letter) ? 1.5 : /[fijlrtI]/.test(letter) ? 0.6 : 1),
    0,
  );

/** The widest title's word, so weighed, the narrowest column holds in that face. */
const HOLDS = 14.6;

/** The fields that hold no words the page shows, such as an address or an id. */
const NOT_WORDS = /^(?:id|slug|lang|doi|file|src|.*ids?|.*url)$/i;

/** Whether any text of a record, at any depth, holds a long word. */
function holdsLong(value: unknown): boolean {
  if (typeof value === 'string') return !value.includes('://') && LONG.test(value);
  if (Array.isArray(value)) return value.some(holdsLong);
  if (value === null || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, item]) => !NOT_WORDS.test(key) && holdsLong(item));
}

/** Whether a record takes two columns, where there are two, to hold a long word whole. */
export const longWorded = (record: { readonly title?: string | undefined }): boolean =>
  (record.title?.match(WORDS) ?? []).some((word) => weightOf(word) > HOLDS) || holdsLong(record);

/** How many letters of a record's own words the page shows, at any depth. */
export function lettersOf(value: unknown): number {
  if (typeof value === 'string') return value.includes('://') ? 0 : value.length;
  if (Array.isArray(value)) return value.reduce<number>((sum, item) => sum + lettersOf(item), 0);
  if (value === null || typeof value !== 'object') return 0;
  return Object.entries(value).reduce(
    (sum, [key, item]) => sum + (NOT_WORDS.test(key) ? 0 : lettersOf(item)),
    0,
  );
}

/** About 15 lines of the narrowest column: past this a card is a thin strip of short lines. */
const LENGTHY = 360;

/** Whether a record takes two columns, where there are two, for its length. */
export const lengthy = (record: unknown): boolean => lettersOf(record) >= LENGTHY;

/** Where a line of the tagline may break: at a space (a no-break space is not one), after a hyphen or a dash, and in those scripts. */
const BREAKS = new RegExp(
  `[\\t\\n\\f\\r \\u1680\\u2000-\\u2006\\u2008-\\u200b\\u205f\\u3000]+|(?<=\\p{L}-)(?=\\p{L})|(?<=.[\\u2010\\u2013\\u2014])|(?<=${UNSPACED})|(?=${UNSPACED})`,
  'u',
);

/** The longest part, in characters, every face holds on a phone at the tagline's own size, so it isn't measured. */
const HELD = 11;

/** The longest a part is measured at: one longer breaks where the line ends. */
const LONGEST = 24;

/** The sizes the tagline is measured at, largest first: its own, then the step under it on a phone. */
const SIZES = ['own', 'next'] as const;

/** The tagline, in its fit when a word of it may be wider than a phone. */
export function TaglineFit({ text }: { readonly text: string }): ReactElement {
  // A short hyphenated word keeps to one line, so it is measured whole. A no-break space parts nothing.
  const words = text
    .split(/[^\S\u00a0\u2007\u202f]+/u)
    .flatMap((word) => (kept(word) ? [word] : word.split(BREAKS)));
  const parts = [...new Set(words)].filter((part) => [...part].length <= LONGEST);
  if (!parts.some((part) => [...part].length > HELD)) return <>{wholeWords(text)}</>;
  const set = <span className="lens-fit__text">{wholeWords(text)}</span>;
  return SIZES.reduceRight<ReactElement>((inner, size) => {
    const probe = (
      <span
        className="lens-fit__probe"
        data-size={size}
        data-parts={parts.join('\n')}
        aria-hidden="true"
      />
    );
    return (
      <span className="lens-fit" data-size={size}>
        <span className="lens-fit__room">
          <span className="lens-fit__line">{inner}</span>
          {probe}
        </span>
        {probe}
      </span>
    );
  }, set);
}
