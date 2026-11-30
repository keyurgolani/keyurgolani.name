// What the composition's own pieces share: its own ids, and the language
// of the words it adds. Browser-safe, so the controller reads the same ids
// the server writes.
import { Fragment, type ReactNode } from 'react';
import {
  COPY_ATTRIBUTE,
  Mark,
  MARK_ATTRIBUTE,
  markProps,
  type MarkInput,
} from '@portfolio/kit/studio-marks';
import type { AddressSegment } from '@portfolio/variant-contract/field-address';

/**
 * The id of one of the composition's own elements. Two hyphens: no content
 * id has them, so no section or record can take one.
 */
export const ownId = (prefix: string, name: string) => `${prefix}hc--${name}`;

/** `en` when the portfolio isn't in English, for the words the composition adds, such as Index. */
export function uiLang(locale: string): 'en' | undefined {
  return /^en(?:-|$)/i.test(locale) ? undefined : 'en';
}

/**
 * An English phrase the composition builds round the portfolio's own words, as "Next:" and a scene's
 * name: in a portfolio in another language it reads left to right whatever the page's direction,
 * and the portfolio's words inside it, isolated (Own), keep theirs.
 */
export function Phrase({ lang, children }: { lang: 'en' | undefined; children: ReactNode }) {
  return lang ? <span dir="ltr">{children}</span> : <>{children}</>;
}

/** The portfolio's own words inside a Phrase, isolated in their own direction. */
export function Own({ lang, children }: { lang: 'en' | undefined; children: ReactNode }) {
  return lang ? <bdi>{children}</bdi> : <>{children}</>;
}

/** A word or phrase the composition adds, marked English in a portfolio in another language. */
export function Words({ lang, children }: { lang: 'en' | undefined; children: string }) {
  // Isolated left to right as well, so in a right-to-left page its punctuation stays where it reads.
  return lang ? (
    <span lang={lang} dir="ltr">
      {children}
    </span>
  ) : (
    <>{children}</>
  );
}

/** The chapters' numerals, as the bars, the scrubber, and the credits set them. */
const NUMERALS = ['I', 'II', 'III', 'IV', 'V'] as const;
export const numeralOf = (chapter: number): string => NUMERALS[chapter] ?? String(chapter + 1);

/** The year a raw date names, `2022` from `2022-01`, or none. */
export function yearOf(raw: string | undefined): string | undefined {
  return raw === undefined ? undefined : /^(\d{4})/.exec(String(raw))?.[1];
}

/** A text's first sentence, and what follows it, so a scene can lead with its own words. */
export function firstSentence(text: string): { lead: string; rest?: string } {
  const match = /^([\s\S]+?[.!?])\s+([\s\S]+)$/.exec(text.trim());
  return match ? { lead: match[1]!, rest: match[2]!.trim() } : { lead: text.trim() };
}

/** What a scene is called, and whether those are the composition's own words. */
export interface TitleMark {
  readonly title: string;
  /** The title without the composition's ", continued", for a reel's later part. */
  readonly base: string;
  /** The whole title is the composition's word: Opening, Timeline, a chapter's name. */
  readonly own: boolean;
  /** A reel's later part, whose title ends in the composition's ", continued". */
  readonly continued: boolean;
  /** Its owner's words' field address, in a preview render (Studio's click to edit); none in a public one. */
  readonly field?: string | null;
  /** The item that field is in, where the title shows outside it. */
  readonly item?: string | null;
}

/**
 * A title's words in a span of their field's marks, where the mark names one (a preview render);
 * as they are otherwise. Browser-safe, for the controller's copies too.
 */
function Marked({
  mark,
  children,
  copy = false,
}: {
  mark: TitleMark;
  children: string;
  copy?: boolean;
}) {
  if (!mark.field) return <>{children}</>;
  return (
    <span
      {...{ [MARK_ATTRIBUTE]: '' }}
      {...markProps(mark.field, mark.item ?? null)}
      {...(copy ? { [COPY_ATTRIBUTE]: '' } : {})}
    >
      {children}
    </span>
  );
}

/**
 * A scene's title, its English words marked in a portfolio in another language. With `copy`, a
 * repeat the page shows only while its control has focus or the pointer (the minimap's
 * tooltip): marked a copy, which Studio shows text in but never stops on (the Phase 3 review's I2).
 */
export function SceneTitle({
  mark,
  lang,
  copy = false,
}: {
  mark: TitleMark;
  lang: 'en' | undefined;
  copy?: boolean;
}) {
  if (mark.own) return <Words lang={lang}>{mark.title}</Words>;
  if (mark.continued) {
    return (
      <>
        <Marked mark={mark} copy={copy}>
          {mark.base}
        </Marked>
        <Words lang={lang}>, continued</Words>
      </>
    );
  }
  return (
    <Marked mark={mark} copy={copy}>
      {mark.title}
    </Marked>
  );
}

/** Fields joined by a separator: one string in a public render, each field in its Mark in a preview one. */
export function Joined({
  input,
  parts,
  separator = ', ',
  blanks = false,
}: {
  input: MarkInput;
  parts: ReadonlyArray<
    readonly [text: string | undefined, at: readonly AddressSegment[] | undefined]
  >;
  separator?: string;
  /** Keep blank parts, as a plain `join()` does; else they're left out, as `filter(present)` does. */
  blanks?: boolean;
}): ReactNode {
  const shown = parts.filter(
    (part): part is readonly [string, readonly AddressSegment[] | undefined] =>
      typeof part[0] === 'string' && (blanks || part[0].trim() !== ''),
  );
  if (!input.marks) return shown.map(([text]) => text).join(separator);
  return shown.map(([text, at], index) => (
    <Fragment key={index}>
      {index > 0 ? separator : null}
      {at ? (
        <Mark input={input} at={at}>
          {text}
        </Mark>
      ) : (
        text
      )}
    </Fragment>
  ));
}

/** A field after a separator (`, field`): one string in a public render, the field in its Mark in a preview one. */
export function After({
  input,
  separator,
  text,
  at,
}: {
  input: MarkInput;
  separator: string;
  text: string;
  at: readonly AddressSegment[];
}): ReactNode {
  if (!input.marks) return `${separator}${text}`;
  return (
    <>
      {separator}
      <Mark input={input} at={at}>
        {text}
      </Mark>
    </>
  );
}
