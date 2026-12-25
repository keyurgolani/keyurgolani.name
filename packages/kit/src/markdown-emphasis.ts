import type { Tokenizer, Tokens } from 'marked';

// marked's emphasis and strikethrough tokenizers, emStrong and del, with
// their closer searches walking the text's delimiter runs instead of reading
// the text (#10).
//
// marked looks for an opener's closer by running the closer expression
// (emStrongRDelimAst after *, emStrongRDelimUnd after _, delRDelim after ~)
// from the opener on, and when the opener never closes it does the same from
// the next one. It stops at the last run that could close anything, so
// openers with nothing after them to close cost little, but one such run at
// the end of a field has it read the rest of the text once an opener: the
// openers times the length.
//
// That search only ever stops at a run. Every alternative that captures a run
// takes the one character before it, the run, and a look at the character
// after it, and the ones between runs take the text up to the character
// before the next run. So a run's match is the same from every opener whose
// search reaches it. Here each text's runs are found and matched once, by
// marked's own expressions, and an opener's search walks the runs after it,
// keeping marked's counts of what's still open, so every token is the one
// marked makes. An expression of another shape, as another marked might have,
// leaves the text to marked's own tokenizer.
//
// The counting is marked 18.4.2's, step for step, and
// markdown-emphasis.test.ts holds the tokens to the installed marked's.

const STAR = 0x2a;
const UNDERSCORE = 0x5f;
const TILDE = 0x7e;

/** The runs of one delimiter in a text, in order. */
interface Runs {
  readonly starts: number[];
  readonly ends: number[];
  /** Where the character before each run starts: two code units back for a surrogate pair. */
  readonly leads: number[];
  /** The closer expression's group a match at that character captures the run in, 1 to 6, or 0 for none. */
  readonly groups: number[];
}

interface Delimiters {
  readonly star: Runs;
  readonly underscore: Runs;
  readonly tilde: Runs;
}

/** What each closer expression starts with, and what takes the text between its runs. */
const SHAPES = {
  star: { first: '^[^_*]*?__[^_*]*?\\*[^_*]*?(?=__)|', between: '|[^*]+(?=[^*])|' },
  underscore: { first: '^[^_*]*?\\*\\*[^_*]*?_[^_*]*?(?=\\*\\*)|', between: '|[^_]+(?=[^_])|' },
  tilde: { first: '^[^~]+(?=[^~])|', between: '' },
} as const;

/** Each closer expression's sticky copy, or null when it isn't the shape this search reads. */
const stickies = new WeakMap<RegExp, RegExp | null>();

function stickyOf(expression: RegExp, shape: (typeof SHAPES)[keyof typeof SHAPES]) {
  let sticky = stickies.get(expression);
  if (sticky === undefined) {
    const { source, flags } = expression;
    sticky =
      source.startsWith(shape.first) && source.includes(shape.between)
        ? new RegExp(source, `${flags.replace(/[gy]/g, '')}y`)
        : null;
    stickies.set(expression, sticky);
  }
  return sticky;
}

/** The delimiters of each text a lexer has searched, by lexer: it lexes many texts, and returns to each. */
const searched = new WeakMap<object, Map<string, Delimiters | null>>();

const isHigh = (unit: number) => unit >= 0xd800 && unit <= 0xdbff;
const isLow = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;

/** Where the code point before `start` begins. */
const leadOf = (text: string, start: number) =>
  start >= 2 && isLow(text.charCodeAt(start - 1)) && isHigh(text.charCodeAt(start - 2))
    ? start - 2
    : start - 1;

/** The group of `match` that holds a run, 0 when none does. */
function groupOf(match: RegExpExecArray | null): number {
  if (!match) return 0;
  for (let group = 1; group < match.length; group++) if (match[group]) return group;
  return 0;
}

/**
 * Each run's group, from `sticky`'s match at the character before it: false
 * when a match is anything but that character and the whole run.
 */
function matched(text: string, runs: Runs, sticky: RegExp): boolean {
  for (let i = 0; i < runs.starts.length; i++) {
    const start = runs.starts[i]!;
    const lead = runs.leads[i]!;
    let group = 0;
    if (lead >= 0) {
      sticky.lastIndex = lead;
      const match = sticky.exec(text);
      group = groupOf(match);
      if (match && (!group || match[0].length !== runs.ends[i]! - lead)) return false;
      if (match && match[group]!.length !== runs.ends[i]! - start) return false;
    }
    runs.groups.push(group);
  }
  return true;
}

function delimitersOf(tokenizer: Tokenizer, masked: string): Delimiters | null {
  let texts = searched.get(tokenizer.lexer);
  if (!texts) searched.set(tokenizer.lexer, (texts = new Map()));
  let delimiters = texts.get(masked);
  if (delimiters !== undefined) return delimiters;
  const star: Runs = { starts: [], ends: [], leads: [], groups: [] };
  const underscore: Runs = { starts: [], ends: [], leads: [], groups: [] };
  const tilde: Runs = { starts: [], ends: [], leads: [], groups: [] };
  for (let i = 0; i < masked.length;) {
    const unit = masked.charCodeAt(i);
    if (unit !== STAR && unit !== UNDERSCORE && unit !== TILDE) {
      i++;
      continue;
    }
    const runs = unit === STAR ? star : unit === UNDERSCORE ? underscore : tilde;
    let end = i + 1;
    while (end < masked.length && masked.charCodeAt(end) === unit) end++;
    runs.starts.push(i);
    runs.ends.push(end);
    runs.leads.push(leadOf(masked, i));
    i = end;
  }
  const { emStrongRDelimAst, emStrongRDelimUnd, delRDelim } = tokenizer.rules.inline;
  const starSticky = stickyOf(emStrongRDelimAst, SHAPES.star);
  const underscoreSticky = stickyOf(emStrongRDelimUnd, SHAPES.underscore);
  const tildeSticky = stickyOf(delRDelim, SHAPES.tilde);
  delimiters =
    starSticky &&
    underscoreSticky &&
    tildeSticky &&
    matched(masked, star, starSticky) &&
    matched(masked, underscore, underscoreSticky) &&
    matched(masked, tilde, tildeSticky)
      ? { star, underscore, tilde }
      : null;
  texts.set(masked, delimiters);
  return delimiters;
}

/** The first index of `runs` whose run ends after `at`, or their length. */
function firstEndingAfter(runs: Runs, at: number): number {
  let low = 0;
  let high = runs.ends.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (runs.ends[middle]! > at) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** The first index at or after `at` that holds one of `each`'s delimiters, or -1. */
function firstDelimiter(each: readonly Runs[], at: number): number {
  let first = -1;
  for (const runs of each) {
    const i = firstEndingAfter(runs, at);
    if (i < runs.starts.length) {
      const index = Math.max(runs.starts[i]!, at);
      if (first < 0 || index < first) first = index;
    }
  }
  return first;
}

/**
 * Where the closer search starts reading runs: past what the expression's
 * first alternative takes at the start of the search, when it takes
 * anything. After *, that's __, text, a lone *, and text up to a __ (after _,
 * the same with the two swapped), with neither delimiter in the text.
 */
function searchStart(
  text: string,
  { star, underscore }: Delimiters,
  from: number,
  afterStar: boolean,
): number {
  const pair = afterStar ? UNDERSCORE : STAR;
  const lone = afterStar ? STAR : UNDERSCORE;
  const isPair = (at: number) =>
    at >= 0 && text.charCodeAt(at) === pair && text.charCodeAt(at + 1) === pair;
  const both = [star, underscore];
  const open = firstDelimiter(both, from);
  if (!isPair(open)) return from;
  const middle = firstDelimiter(both, open + 2);
  if (middle < 0 || text.charCodeAt(middle) !== lone) return from;
  const close = firstDelimiter(both, middle + 1);
  return isPair(close) ? close : from;
}

/** The character before `at`, or '' at the start of the text. */
const charBefore = (text: string, at: number) => (at > 0 ? text.slice(leadOf(text, at), at) : '');

/**
 * marked's emStrong, token for token. `false` hands the text to marked's own
 * when its expressions aren't the shape this reads.
 */
export function emStrong(
  this: Tokenizer,
  src: string,
  maskedSrc: string,
  prevChar = '',
): Tokens.Em | Tokens.Strong | undefined | false {
  const { inline, other } = this.rules;
  // The character after the run, by group: 1 and 2 after *, 3 and 4 after _, the odd ones punctuation.
  const opener = inline.emStrongLDelim.exec(src);
  if (!opener || !(opener[1] || opener[2] || opener[3] || opener[4])) return undefined;
  const mark = opener[0][0]!;
  const star = mark === '*';
  const nextPunctuation = !!(opener[1] || opener[3]);
  const isPunctuation = (char: string) =>
    char === '*' || char === '_' || inline.punctuation.test(char);
  // The run may have started before the opener, its start read as text or
  // used to close a span: what surrounds it is what surrounds the whole run.
  const midRun = prevChar === mark;
  const at = maskedSrc.length - src.length;
  let runStart = at;
  while (runStart > 0 && maskedSrc[runStart - 1] === mark) runStart--;
  const before = charBefore(maskedSrc, runStart);
  const previous = runStart < at ? before : prevChar;
  if (opener[4] && other.unicodeAlphaNumeric.test(previous)) return undefined;
  if (nextPunctuation && previous && !isPunctuation(previous)) return undefined;
  const delimiters = delimitersOf(this, maskedSrc);
  if (!delimiters) return false;
  const runs = star ? delimiters.star : delimiters.underscore;
  const lLength = [...opener[0]].length - 1;
  const runLength = at - runStart + lLength;
  const openerCanClose =
    before.trim() !== '' && (nextPunctuation || (star && !isPunctuation(before)));
  const offset = at + lLength;
  const from = searchStart(maskedSrc, delimiters, offset, star);
  const otherMark = firstDelimiter([star ? delimiters.underscore : delimiters.star], offset);
  let delimTotal = lLength;
  let midDelimTotal = 0;
  let midOpenTotal = 0;
  let midOpenLength = 0;
  for (let i = firstEndingAfter(runs, from); i < runs.starts.length; i++) {
    const group = runs.groups[i]!;
    if (!group) continue;
    const start = runs.starts[i]!;
    let rLength = runs.ends[i]! - start;
    if (group === 3 || group === 4) {
      delimTotal += rLength;
      continue;
    }
    const canOpen = group === 5 || group === 6;
    // A closer that spans opened inside this run use up doesn't pair with the run.
    const closesRun = rLength > delimTotal - lLength;
    // A run the rule of three kept from closing this one opened a span of its
    // own, which a later closer pairs with first, unless the other delimiter
    // came between.
    const closesMid =
      rLength <= midOpenTotal &&
      ((midOpenLength + rLength) % 3 !== 0 || (midOpenLength % 3 === 0 && rLength % 3 === 0)) &&
      (otherMark < 0 || otherMark >= runs.leads[i]!);
    if (
      (canOpen || (openerCanClose && closesRun)) &&
      runLength % 3 &&
      !((runLength + rLength) % 3)
    ) {
      if (midRun && canOpen) return undefined;
      if (closesMid) {
        midDelimTotal -= rLength;
        midOpenTotal -= rLength;
      } else {
        midDelimTotal += rLength;
        if (canOpen) {
          midOpenTotal += rLength;
          midOpenLength = rLength;
        }
      }
      continue;
    }
    if (closesMid && delimTotal <= rLength) return undefined;
    delimTotal -= rLength;
    if (closesRun) midOpenTotal = 0;
    if (delimTotal > 0) continue;
    rLength = Math.min(rLength, rLength + delimTotal + midDelimTotal);
    const raw = src.slice(0, start - at + rLength);
    if (Math.min(lLength, rLength) % 2) {
      const text = raw.slice(1, -1);
      return { type: 'em', raw, text, tokens: this.lexer.inlineTokens(text) };
    }
    const text = raw.slice(2, -2);
    return { type: 'strong', raw, text, tokens: this.lexer.inlineTokens(text) };
  }
  return undefined;
}

/** marked's del, token for token, and `false` as emStrong's. */
export function del(
  this: Tokenizer,
  src: string,
  maskedSrc: string,
  prevChar = '',
): Tokens.Del | undefined | false {
  const { inline } = this.rules;
  const opener = src.startsWith('~') ? inline.delLDelim.exec(src) : null;
  if (!opener) return undefined;
  if (opener[1] && prevChar && !inline.punctuation.test(prevChar)) return undefined;
  const delimiters = delimitersOf(this, maskedSrc);
  if (!delimiters) return false;
  const { tilde } = delimiters;
  const lLength = [...opener[0]].length - 1;
  const at = maskedSrc.length - src.length;
  let delimTotal = lLength;
  for (let i = firstEndingAfter(tilde, at + lLength); i < tilde.starts.length; i++) {
    const group = tilde.groups[i]!;
    const start = tilde.starts[i]!;
    // Only a run as long as the opener's opens or closes with it.
    if (!group || tilde.ends[i]! - start !== lLength) continue;
    if (group === 3 || group === 4) {
      delimTotal += lLength;
      continue;
    }
    delimTotal -= lLength;
    if (delimTotal > 0) continue;
    const raw = src.slice(0, start - at + lLength);
    const text = raw.slice(lLength, -lLength);
    return { type: 'del', raw, text, tokens: this.lexer.inlineTokens(text) };
  }
  return undefined;
}
