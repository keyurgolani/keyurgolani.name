import {
  DERIVED_ATTRIBUTE,
  FIELD_ATTRIBUTE,
  ITEM_ATTRIBUTE,
  RECORD_ROOTS,
  fieldAddress,
  parseFieldAddress,
  referenceIndexed,
  type AddressSegment,
} from '@portfolio/variant-contract/field-address';
import type { SweepPage } from './sweep-pages';
import { MARK_PROBLEM_KINDS, plainInline, type Authored } from './sweep-text';

// The mark sweep (Studio v1.1, §5.4.2), the content sweep's twin: it reads a marked render's
// text runs with the markers around each, and finds what's wrong with a page's markers against
// the authored strings. Every authored string a page shows sits inside its own field marker,
// every marker holds the text of the field it names, word for word where it's one run of text
// unless the kit marks it derived (so Studio's show at once never shows what the reload
// changes), no field marker sits inside another, every field marker has the item markers its
// address needs, and no marker indexes a list of record ids the public view filters. The reader
// takes react-dom's
// static markup, which writes every attribute in double quotes and escapes five characters;
// nothing else feeds it. mark-sweep-run.test.tsx runs it over every first-party composition.

/** One text run: its text, and the field and item markers around it, outermost first. */
export interface MarkedRun {
  readonly text: string;
  readonly fields: readonly string[];
  /** The `data-studio-item` addresses around it, and `sections[<id>]` for a section's root. */
  readonly items: readonly string[];
}

/** A kind of problem, as a mark ruling names it. */
export type MarkProblemKind = (typeof MARK_PROBLEM_KINDS)[number];
export { MARK_PROBLEM_KINDS };
export interface MarkProblem {
  readonly kind: MarkProblemKind;
  /** The authored string's path, or the marker's address. */
  readonly address: string;
  /** The authored string's field (`work(image-series).summary`), which rulings match; else the address. */
  readonly field: string;
  readonly detail: string;
}

/** One field marker: its address, the text it holds, the items on and above it, the field marker it sits in, and whether the kit marks its text derived. */
interface Marker {
  readonly address: string;
  readonly text: string[];
  readonly items: readonly string[];
  readonly outer: string | null;
  readonly derived: boolean;
}

const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);
/** Elements whose content is no visible text of the page. */
const SKIPPED = new Set(['script', 'style', 'template', 'noscript']);
const ENTITIES: Readonly<Record<string, string>> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#x27;': "'",
};
/** react-dom's five, and the numeric ones the Markdown renderer's HTML writes (`&#39;`). */
const decode = (text: string) =>
  text.replace(/&(?:amp|lt|gt|quot|#x27|#(\d{1,7})|#x([0-9a-f]{1,6}));/gi, (entity, dec, hex) =>
    dec !== undefined
      ? String.fromCodePoint(Number(dec))
      : hex !== undefined
        ? String.fromCodePoint(Number.parseInt(hex, 16))
        : ENTITIES[entity]!,
  );
const squash = (text: string) => text.replace(/[\s ]+/g, ' ').trim();

interface Open {
  readonly name: string;
  readonly field: string | null;
  readonly items: readonly string[];
  readonly marker: Marker | null;
}

/** An open tag's name, attributes and end, from `<` at `start`; null where it isn't one. */
function openTag(
  html: string,
  start: number,
): { name: string; attrs: Map<string, string>; end: number; closed: boolean } | null {
  const name = /^<([A-Za-z][A-Za-z0-9-]*)/.exec(html.slice(start, start + 64))?.[1];
  if (!name) return null;
  const attrs = new Map<string, string>();
  let at = start + 1 + name.length;
  for (;;) {
    while (/\s/.test(html[at] ?? '')) at += 1;
    if (at >= html.length)
      return { name: name.toLowerCase(), attrs, end: html.length, closed: true };
    if (html[at] === '>') return { name: name.toLowerCase(), attrs, end: at + 1, closed: false };
    if (html.startsWith('/>', at))
      return { name: name.toLowerCase(), attrs, end: at + 2, closed: true };
    const key = /^[^\s=/>]+/.exec(html.slice(at, at + 256))?.[0];
    if (!key) {
      at += 1;
      continue;
    }
    at += key.length;
    let value = '';
    if (html[at] === '=') {
      at += 1;
      const quote = html[at];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, at + 1);
        const stop = close === -1 ? html.length : close;
        value = html.slice(at + 1, stop);
        at = stop + 1;
      } else {
        const raw = /^[^\s>]*/.exec(html.slice(at))?.[0] ?? '';
        value = raw;
        at += raw.length;
      }
    }
    attrs.set(key.toLowerCase(), decode(value));
  }
}

/** Where a skipped element's content ends: past its own close tag, nesting counted. */
function skipTo(html: string, name: string, from: number): number {
  const tags = new RegExp(`<(/?)${name}(?=[\\s/>])[^>]*>`, 'gi');
  tags.lastIndex = from;
  let depth = 1;
  for (let match = tags.exec(html); match; match = tags.exec(html)) {
    depth += match[1] ? -1 : match[0].endsWith('/>') ? 0 : 1;
    if (depth === 0) return match.index + match[0].length;
  }
  return html.length;
}

/** A page's runs, field markers and item markers' addresses, in one pass. */
function read(html: string): { runs: MarkedRun[]; markers: Marker[]; items: Set<string> } {
  const runs: MarkedRun[] = [];
  const markers: Marker[] = [];
  const itemAddresses = new Set<string>();
  const stack: Open[] = [];
  const text = (raw: string) => {
    const run = squash(decode(raw));
    if (!run) return;
    runs.push({
      text: run,
      fields: stack.flatMap(({ field }) => (field === null ? [] : [field])),
      items: stack.at(-1)?.items ?? [],
    });
    for (const { marker } of stack) marker?.text.push(run);
  };
  let at = 0;
  while (at < html.length) {
    const lt = html.indexOf('<', at);
    const stop = lt === -1 ? html.length : lt;
    if (stop > at) text(html.slice(at, stop));
    if (lt === -1) break;
    if (html.startsWith('<!--', lt)) {
      const close = html.indexOf('-->', lt + 4);
      at = close === -1 ? html.length : close + 3;
      continue;
    }
    if (html[lt + 1] === '/' || html[lt + 1] === '!' || html[lt + 1] === '?') {
      const close = html.indexOf('>', lt);
      const end = close === -1 ? html.length : close + 1;
      if (html[lt + 1] === '/') {
        const name = html
          .slice(lt + 2, end - 1)
          .trim()
          .toLowerCase();
        const open = stack.map((entry) => entry.name).lastIndexOf(name);
        if (open !== -1) stack.length = open;
      }
      at = end;
      continue;
    }
    const tag = openTag(html, lt);
    if (!tag) {
      text('<');
      at = lt + 1;
      continue;
    }
    at = tag.end;
    if (SKIPPED.has(tag.name)) {
      if (!tag.closed) at = skipTo(html, tag.name, at);
      continue;
    }
    const above = stack.at(-1)?.items ?? [];
    const section = tag.attrs.get('data-section-id');
    const item = tag.attrs.get(ITEM_ATTRIBUTE);
    if (item) itemAddresses.add(item);
    const items = [
      ...above,
      ...(section ? [fieldAddress('sections', section)] : []),
      ...(item ? [item] : []),
    ];
    const field = tag.attrs.get(FIELD_ATTRIBUTE) ?? null;
    let marker: Marker | null = null;
    if (field !== null) {
      const outer = [...stack].reverse().find((entry) => entry.marker)?.marker?.address ?? null;
      marker = {
        address: field,
        text: [],
        items,
        outer,
        derived: tag.attrs.has(DERIVED_ATTRIBUTE),
      };
      markers.push(marker);
    }
    if (!tag.closed && !VOID.has(tag.name)) stack.push({ name: tag.name, field, items, marker });
  }
  return { runs, markers, items: itemAddresses };
}

/** Each text run of a marked render, with the field and item markers around it. */
export function markedRuns(html: string): readonly MarkedRun[] {
  return read(html).runs;
}

/** Each field marker of a marked render, in document order: its address and the text it holds. */
export function fieldMarkers(html: string): readonly { address: string; text: string }[] {
  return read(html).markers.map(({ address, text }) => ({ address, text: squash(text.join(' ')) }));
}

/** Text as the sweep compares it: Markdown to its words, lower case, punctuation as spaces, padded. */
function wordsOf(text: string): string {
  const plain = plainInline(
    text.replace(/^[ \t]*(?:#{1,6}|>|[-*+]|\d+[.)])[ \t]+/gm, '').replace(/\n+/g, ' '),
  );
  const words = plain
    .toLocaleLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, ' ')
    .trim();
  return words ? ` ${words} ` : '';
}

/** Media documents and placements: alt text and captions a click doesn't edit (§5.4.2). */
const LEFT_OUT = /(?:\.(?:cover|avatar|logo|ogImage)(?=[.[]|$)|\.media\[|^media(?=[.[]|$))/;

/** One item marker the field's address needs, and whether it's the field's record. */
interface Needed {
  readonly address: string;
  readonly record: boolean;
}

/** The item markers a field's address needs: each index's owner, and its record off the record's own page. */
function itemsNeeded(segments: readonly AddressSegment[], workId: string | null): Needed[] {
  const needed: Needed[] = [];
  const [root, id] = segments;
  if ((RECORD_ROOTS as readonly string[]).includes(String(root)) && segments.length > 2) {
    if (!(root === 'works' && id === workId)) {
      needed.push({ address: fieldAddress(root!, id!), record: true });
    }
  }
  for (let end = 1; end < segments.length; end += 1) {
    if (typeof segments[end - 1] === 'number') {
      needed.push({ address: fieldAddress(...segments.slice(0, end)), record: false });
    }
  }
  return needed;
}

/**
 * Whether the item markers on and above a field give it `needed`: that very item, or, for a list
 * item, an item marker inside it, whose address names it (a flattened list draws no element for
 * its group). A record needs a marker of its own.
 */
const gives = (items: readonly string[], { address, record }: Needed) =>
  items.some(
    (item) =>
      item === address ||
      (!record &&
        item.startsWith(address) &&
        (item[address.length] === '.' || item[address.length] === '[')),
  );

const clip = (text: string) => (text.length > 60 ? `${text.slice(0, 57)}…` : text);

/**
 * A value's first sentence: up to its first full stop, question or exclamation mark (Latin,
 * Arabic or Devanagari) before a space, closing Markdown or quotes between, or its first CJK stop,
 * as the compositions cut it.
 */
const firstSentence = (text: string) =>
  /^[\s\S]*?(?:[.!?؟۔।](?=[*_~`"'\u2019\u201d)\]]*(?:\s|$))|[。！？])/u.exec(text.trim())?.[0] ??
  text;

/** A value's sentences, each as the sweep compares text, as firstSentence() cuts the first. */
function sentencesOf(text: string): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest !== '') {
    const sentence = firstSentence(rest);
    const words = wordsOf(sentence);
    if (words) out.push(words);
    if (sentence.length >= rest.length) break;
    rest = rest.slice(sentence.length).trim();
  }
  return out;
}

/**
 * Whether `text` is one of a value's sentences, as a part of the owner's prose counts: it ends at
 * a stop, and it's more than an abbreviation's or a number's ("Vol." "1." "Dr."), two words or six
 * letters at least (a CJK sentence has no spaces).
 */
function aSentence(text: string, sentences: readonly string[]): boolean {
  const words = wordsOf(text);
  if (!sentences.includes(words)) return false;
  if (!/[.!?。！？؟۔।]["'’”)\]]*$/u.test(text.trim())) return false;
  return words.trim().split(' ').length >= 2 || words.replace(/ /g, '').length >= 6;
}

/** What's wrong with a page's markers against the authored strings it might show. */
export function markProblems(
  page: SweepPage,
  strings: readonly Authored[],
  options: {
    /** A section's kind by its id, from the page's portfolio: a reference list's own test. */
    readonly sectionKind?: (id: string) => string | undefined;
  } = {},
): readonly MarkProblem[] {
  const { runs, markers, items } = read(page.html);
  const sectionKind = options.sectionKind ?? (() => undefined);
  const checked = strings.filter(({ path }) => !LEFT_OUT.test(path));
  const byPath = new Map(checked.map((item) => [item.path, item]));
  const problems: MarkProblem[] = [];
  const bare = runs
    .filter(({ fields }) => fields.length === 0)
    .map((run) => ({ text: run.text, words: wordsOf(run.text) }));
  const count = (padded: string) => padded.trim().split(' ').length;
  for (const item of checked) {
    const words = wordsOf(item.text);
    if (!words) continue;
    const short = words.replace(/ /g, '').length <= 3;
    // One or two words count only in a run of at most three words more, so a tag that is also a
    // word of a paragraph never counts as shown there; three words or more count anywhere. Where
    // the composition's own word repeats a short value (a Contact link), its page rules it.
    const few = count(words) <= 2 ? count(words) + 3 : Number.POSITIVE_INFINITY;
    const hit = bare.find((run) =>
      short ? run.words === words : run.words.includes(words) && count(run.words) <= few,
    );
    if (hit) {
      problems.push({
        kind: 'unmarked',
        address: item.path,
        field: item.field,
        detail: `shown unmarked in "${clip(hit.text)}"`,
      });
      continue;
    }
    // A part of the owner's prose, at least a sentence or three words, shown on its own (a
    // thesis's rest after its first sentence, a later paragraph): a click there edits the field
    // too, so it's marked with the field's address, derived (the Phase 3 review's I5).
    const part = bare.find(
      (run) =>
        run.words !== '' &&
        run.words !== words &&
        words.includes(run.words) &&
        (count(run.words) >= 3 || aSentence(run.text, sentencesOf(item.text))),
    );
    if (part) {
      problems.push({
        kind: 'unmarked',
        address: item.path,
        field: item.field,
        detail: `a part shown unmarked in "${clip(part.text)}"`,
      });
    }
  }
  for (const address of items) {
    const list = referenceIndexed(parseFieldAddress(address) ?? [], sectionKind);
    if (list !== null) {
      problems.push({
        kind: 'reference',
        address,
        field: address,
        detail: `indexes ${list}, which the public view filters: mark the record by its id`,
      });
    }
  }
  for (const marker of markers) {
    const segments = parseFieldAddress(marker.address);
    const item = byPath.get(marker.address);
    const field = item?.field ?? marker.address;
    if (marker.outer !== null) {
      problems.push({
        kind: 'nested',
        address: marker.address,
        field,
        detail: `inside ${marker.outer}`,
      });
    }
    if (segments === null) {
      problems.push({ kind: 'mismatch', address: marker.address, field, detail: "doesn't parse" });
      continue;
    }
    if (LEFT_OUT.test(marker.address)) continue;
    const list = referenceIndexed(segments, sectionKind);
    if (list !== null) {
      problems.push({
        kind: 'reference',
        address: marker.address,
        field,
        detail: `indexes ${list}, which the public view filters: mark the record by its id`,
      });
    }
    const missing = itemsNeeded(segments, page.workId).filter(
      (needed) => !gives(marker.items, needed),
    );
    if (missing.length > 0) {
      problems.push({
        kind: 'no-item',
        address: marker.address,
        field,
        detail: `no item marker for ${missing.map(({ address }) => address).join(', ')}`,
      });
    }
    if (!item) {
      problems.push({
        kind: 'mismatch',
        address: marker.address,
        field,
        detail: 'names no authored string',
      });
      continue;
    }
    const value = wordsOf(item.text);
    const head = value.trim().slice(0, 24).trim();
    const held = wordsOf(marker.text.join(' '));
    // It holds the value's first 24 characters, or its whole text starts the value, word for word,
    // as the value's first sentence or three words at least (a thesis's first sentence, under 24
    // characters, set as the page's headline).
    const starts =
      held !== '' &&
      value.startsWith(held) &&
      (count(held) >= 3 || held === wordsOf(firstSentence(item.text)));
    // A derived marker may hold a later part of the value, as much as a sentence or three words:
    // the rest of the owner's prose, which a click edits whole (the Phase 3 review's I5).
    const part =
      marker.derived &&
      held !== '' &&
      value.includes(held) &&
      (count(held) >= 3 || aSentence(marker.text.join(' '), sentencesOf(item.text)));
    if (head && !held.includes(head) && !starts && !part) {
      problems.push({
        kind: 'mismatch',
        address: marker.address,
        field,
        detail: `holds "${clip(squash(marker.text.join(' ')))}"`,
      });
      continue;
    }
    // One run of text is what Studio's show at once swaps: it's the value word for word, or the
    // kit marks it derived, and show waits for the reload there.
    if (marker.text.length === 1 && !marker.derived && marker.text[0] !== squash(item.text)) {
      problems.push({
        kind: 'verbatim',
        address: marker.address,
        field,
        detail: `holds "${clip(marker.text[0]!)}", not its value word for word: mark it derived`,
      });
    }
  }
  return problems;
}

/**
 * A marked render with its marks taken out: every `data-studio-` attribute dropped and each Mark
 * span (`data-studio-mark`) unwrapped, its children kept. A preview render stripped so is its
 * public render byte for byte (the review's I5): marks-strip.test.tsx holds every composition to
 * it. Reads react-dom's static markup, whose attributes are double-quoted.
 */
export function stripMarks(html: string): string {
  let out = '';
  /** Each open span's: whether it's a Mark, whose close tag goes too. */
  const spans: boolean[] = [];
  const tag = /<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let last = 0;
  for (let match = tag.exec(html); match; match = tag.exec(html)) {
    out += html.slice(last, match.index);
    last = tag.lastIndex;
    const [whole, close, name, attributes] = match;
    if (name!.toLowerCase() === 'span') {
      if (close) {
        if (!spans.pop()) out += whole;
        continue;
      }
      const mark = /\sdata-studio-mark=""/.test(attributes!);
      if (!attributes!.trimEnd().endsWith('/')) spans.push(mark);
      if (mark) continue;
    }
    out += whole.replace(/\sdata-studio-[a-z-]+="[^"]*"/g, '');
  }
  return out + html.slice(last);
}
