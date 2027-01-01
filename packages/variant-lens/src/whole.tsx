import type { ReactNode } from 'react';

/** The longest hyphenated word a title keeps on one line, in letters. */
const LONGEST = 16;

/** Whether a title keeps this word on one line: a short hyphenated one, such as "two-decade-old". */
export const kept = (word: string): boolean =>
  /[\p{L}\p{N}]-[\p{L}\p{N}]/u.test(word) && word.length <= LONGEST;

/** A title's words, each short hyphenated one whole: a line ends inside it only where it can't hold it. */
export const wholeWords = (title: string): ReactNode =>
  title.includes('-')
    ? title.split(/(\s+)/u).map((word, at) =>
        kept(word) ? (
          <span key={at} className="lens-whole">
            {word}
          </span>
        ) : (
          word
        ),
      )
    : title;
