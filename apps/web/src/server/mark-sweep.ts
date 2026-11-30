import {
  FIELD_ATTRIBUTE,
  ITEM_ATTRIBUTE,
  RECORD_ROOTS,
  fieldAddress,
  parseFieldAddress,
  type AddressSegment,
} from '@portfolio/variant-contract/field-address';
import type { SweepPage } from './sweep-pages';
import { plainInline, type Authored } from './sweep-text';

// The mark sweep (Studio v1.1, §5.4.2), the content sweep's twin: it reads a marked render's
// text runs with the markers around each, and finds what's wrong with a page's markers against
// the authored strings. Every authored string a page shows sits inside its own field marker,
// every marker holds the text of the field it names, no field marker sits inside another, and
// every field marker has the item markers its address needs. The reader takes react-dom's
// static markup, which writes every attribute in double quotes and escapes five characters;
// nothing else feeds it. mark-sweep-run.test.tsx runs it over every first-party composition.

/** One text run: its text, and the field and item markers around it, outermost first. */
export interface MarkedRun {
  readonly text: string;
  readonly fields: readonly string[];
  /** The `data-studio-item` addresses around it, and `sections[<id>]` for a section's root. */
  readonly items: readonly string[];
}

export type MarkProblemKind = 'unmarked' | 'mismatch' | 'nested' | 'no-item';

export interface MarkProblem {
  readonly kind: MarkProblemKind;
  /** The authored string's path, or the marker's address. */
  readonly address: string;
  /** The authored string's field (`work(image-series).summary`), which rulings match; else the address. */
  readonly field: string;
  readonly detail: string;
}

/** One field marker: its address, the text it holds, the items on and above it, and the field marker it sits in. */
interface Marker {
  readonly address: string;
  readonly text: string[];
  readonly items: readonly string[];
  readonly outer: string | null;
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

/** A page's runs and field markers, in one pass. */
function read(html: string): { runs: MarkedRun[]; markers: Marker[] } {
  const runs: MarkedRun[] = [];
  const markers: Marker[] = [];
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
    const items = [
      ...above,
      ...(section ? [fieldAddress('sections', section)] : []),
      ...(item ? [item] : []),
    ];
    const field = tag.attrs.get(FIELD_ATTRIBUTE) ?? null;
    let marker: Marker | null = null;
    if (field !== null) {
      const outer = [...stack].reverse().find((entry) => entry.marker)?.marker?.address ?? null;
      marker = { address: field, text: [], items, outer };
      markers.push(marker);
    }
    if (!tag.closed && !VOID.has(tag.name)) stack.push({ name: tag.name, field, items, marker });
  }
  return { runs, markers };
}

/** Each text run of a marked render, with the field and item markers around it. */
export function markedRuns(html: string): readonly MarkedRun[] {
  return read(html).runs;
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

/** What's wrong with a page's markers against the authored strings it might show. */
export function markProblems(
  page: SweepPage,
  strings: readonly Authored[],
): readonly MarkProblem[] {
  const { runs, markers } = read(page.html);
  const checked = strings.filter(({ path }) => !LEFT_OUT.test(path));
  const byPath = new Map(checked.map((item) => [item.path, item]));
  const problems: MarkProblem[] = [];
  const bare = runs
    .filter(({ fields }) => fields.length === 0)
    .map((run) => ({ text: run.text, words: wordsOf(run.text) }));
  const count = (padded: string) => padded.trim().split(' ').length;
  /** The fields the page shows in a marker of their own. */
  const marked = new Set(markers.map(({ address }) => address));
  for (const item of checked) {
    const words = wordsOf(item.text);
    if (!words) continue;
    const short = words.replace(/ /g, '').length <= 3;
    // One or two words count only in a run of at most three words more, so a tag that is also a
    // word of a paragraph never counts as shown there; three words or more count anywhere. And
    // one or two words the page already shows in their own marker don't count again where they
    // repeat: there they're the composition's own word, a Contact link or a Fig. 1.1.
    if (count(words) <= 2 && marked.has(item.path)) continue;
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
    // It holds the value's first 24 characters, or its whole text starts the value, word for word
    // (a thesis's first sentence, under 24 characters, set as the page's headline).
    if (head && !held.includes(head) && !(held !== '' && value.startsWith(held))) {
      problems.push({
        kind: 'mismatch',
        address: marker.address,
        field,
        detail: `holds "${clip(squash(marker.text.join(' ')))}"`,
      });
    }
  }
  return problems;
}
