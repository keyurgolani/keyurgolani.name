import type { PublicView } from '@portfolio/schema';

// The sweeps' reading of what the owner wrote and what a page shows (moved from the content
// sweep, content-sweep.test.tsx, as they were): every authored string in a view, with where it
// came from; a render's text as Flux's content test reads it; and the rulings a composition's
// quality unit gives, contentRuled for the content sweep and marksRuled for the mark sweep
// (mark-sweep-run.test.tsx).

/**
 * Fields that carry no visible words: ids, URLs, dates, enums, numbers and
 * flags (Flux's list, less the media placements, whose captions and alt
 * text are words, a testimonial's source, and a metric's unit).
 */
const NOT_WORDS = new Set([
  'id',
  'url',
  'href',
  'slug',
  'asset',
  'kind',
  'type',
  'medium',
  'part',
  'visibility',
  'lang',
  'locale',
  'direction',
  'schemaVersion',
  'src',
  'start',
  'end',
  'publishedAt',
  'releasedAt',
  'presentedAt',
  'receivedAt',
  'grantedAt',
  'filedAt',
  'takenAt',
  'asOf',
  'extensions',
  'thread',
  'branchesFrom',
  'mergesInto',
  'focalPoint',
  'fit',
  'organizationUrl',
  'pdfUrl',
  'slidesUrl',
  'videoUrl',
  'audioUrl',
  'sourceUrl',
  'username',
  'value',
  'key',
  'featured',
  'archived',
  'status',
  'format',
  'platform',
  'durationMinutes',
  'durationSeconds',
  'readingTimeMinutes',
  'stars',
  'year',
  'show',
  'timeZone',
  'iconName',
  'metric',
  'filter',
  'limit',
  'ids',
  'sort',
  'layout',
  // A GitHub section's repository names are references the snapshot resolves.
  'featuredRepos',
  'excludeRepos',
]);

/** Fields that hold references to records when they're a list or a map, and words when they're text. */
const REFERENCE_LISTS = new Set(['evidence', 'works', 'related', 'relations']);

/** The portfolio's top-level lists of record ids. */
const TOP_REFERENCES = new Set(['signature', 'featured', 'proof', 'archive']);

/** The record collections, each with its singular name and the field its records are told apart by. */
const COLLECTIONS: Readonly<Record<string, readonly [string, string]>> = {
  works: ['work', 'medium'],
  evidence: ['evidence', 'type'],
  chronology: ['chronology', 'kind'],
  media: ['media', 'kind'],
};

/** A section kind whose items are references to records, not words. */
const REFERENCE_ITEMS = new Set(['works', 'evidence', 'chronology']);

/** One authored string: where it is, its field, and its text. */
export interface Authored {
  /** Its place in the portfolio, by record id: `works[harbors].media[1].caption`. */
  readonly path: string;
  /** Its field, by collection and kind, without ids or indices: `work(image-series).media.caption`. */
  readonly field: string;
  readonly text: string;
}

function walk(value: unknown, at: string, field: string, out: Authored[]): void {
  if (typeof value === 'string') {
    if (value.trim()) out.push({ path: at, field, text: value });
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, `${at}[${index}]`, field, out));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value)) {
    if (NOT_WORDS.has(key)) continue;
    if (REFERENCE_LISTS.has(key) && typeof item !== 'string') continue;
    walk(item, `${at}.${key}`, `${field}.${key}`, out);
  }
}

/** Every authored string in a portfolio, with where it came from. */
export function authored(portfolio: PublicView['portfolio']): Authored[] {
  const out: Authored[] = [];
  for (const [key, value] of Object.entries(portfolio as unknown as Record<string, unknown>)) {
    if (NOT_WORDS.has(key) || TOP_REFERENCES.has(key)) continue;
    if (key === 'sections' && Array.isArray(value)) {
      for (const section of value as Record<string, unknown>[]) {
        const kind = String(section.kind);
        const own = Object.fromEntries(
          Object.entries(section).filter(
            ([name]) => !(name === 'items' && REFERENCE_ITEMS.has(kind)),
          ),
        );
        walk(own, `sections[${String(section.id)}]`, `section(${kind})`, out);
      }
      continue;
    }
    const collection = COLLECTIONS[key];
    if (collection && Array.isArray(value)) {
      const [singular, by] = collection;
      (value as Record<string, unknown>[]).forEach((record, index) => {
        // A media asset's source is a file path, not words.
        const own = Object.fromEntries(
          Object.entries(record).filter(([name]) => !(key === 'media' && name === 'source')),
        );
        const id = typeof record.id === 'string' ? record.id : String(index);
        walk(own, `${key}[${id}]`, `${singular}(${String(record[by] ?? '-')})`, out);
      });
      continue;
    }
    walk(value, key, key, out);
  }
  return out;
}

export const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Inline Markdown as its words (Flux's plainInline). */
export function plainInline(markdown: string): string {
  return squash(
    markdown
      .replace(/`([^`\n]+)`/g, '$1')
      .replace(/!\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
      .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')
      .replace(/\*\*\*(?!\s)(.+?)(?<!\s)\*\*\*/g, '$1')
      .replace(/\*\*(?!\s)(.+?)(?<!\s)\*\*/g, '$1')
      .replace(/\*(?!\s)(.+?)(?<!\s)\*/g, '$1')
      .replace(/(?<![\p{L}\p{N}_])(_{1,3})(?!\s)(.+?)(?<!\s)\1(?![\p{L}\p{N}_])/gu, '$2'),
  );
}

const decode = (text: string) =>
  text
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');

/** A render's visible text, and its alt, aria-label and title attributes, as one string each (Flux's textOf). */
export function textOf(html: string): { text: string; attrs: string } {
  const text = squash(
    decode(
      html
        .replace(/<style[\s\S]*?<\/style>/g, ' ')
        .replace(/<script[\s\S]*?<\/script>/g, ' ')
        .replace(/<[^>]+>/g, ' '),
    ).replace(/\u00a0/g, ' '),
  );
  const attrs = squash(
    decode(
      [...html.matchAll(/\s(?:alt|aria-label|title)="([^"]*)"/g)].map((m) => m[1]).join(' | '),
    ),
  );
  return { text, attrs };
}

/** Text as the match compares it: Markdown reduced to its words, lower case, with no whitespace or punctuation. */
export const norm = (text: string) =>
  plainInline(text)
    .toLocaleLowerCase()
    .replace(/[\s\p{P}]+/gu, '');

/** Pages' text as one string the match searches: each page's text and attributes, apart. */
export const corpusOf = (pages: readonly string[]) =>
  pages
    .map((html) => {
      const { text, attrs } = textOf(html);
      return `${norm(text)}\u0000${norm(attrs)}`;
    })
    .join('\u0000');

/** Whether `corpus` shows `text`: all of it, or a long text's head and tail. */
export function shows(corpus: string, text: string): boolean {
  const words = norm(text);
  if (!words) return true;
  const parts = words.length > 80 ? [words.slice(0, 50), words.slice(-30)] : [words];
  return parts.every((part) => corpus.includes(part));
}

/** What a composition leaves out on purpose: a field pattern, and why. */
export interface ContentRuling {
  readonly field: string;
  readonly reason: string;
  /** A mark ruling's kind of problem, which it alone silences (the mark sweep's kinds). */
  readonly kind?: string;
  /** A mark ruling's one page: "<pair> <route>". */
  readonly on?: string;
}

/** The mark sweep's kinds of problem (mark-sweep.ts), which a mark ruling names one of. */
export const MARK_PROBLEM_KINDS = [
  'unmarked',
  'mismatch',
  'nested',
  'no-item',
  'verbatim',
  'reference',
] as const;

/** A field pattern as a match: `*` any run within one step, `**` any run of steps. */
export function fieldMatcher(pattern: string): RegExp {
  const source = pattern
    .split('**')
    .map((part) =>
      part
        .split('*')
        .map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
        .join('[^.]*'),
    )
    .join('.*');
  return new RegExp(`^${source}$`);
}

/** A reason, as the quality plan's registration check reads one (isReason in tests/quality/lib/checks.ts): a sentence of three words or more. */
const isReason = (text: unknown): boolean =>
  typeof text === 'string' &&
  text.trim() === text &&
  text.length >= 16 &&
  text.split(/\s+/).length >= 3 &&
  /[.!?]$/.test(text);

/** A page a mark ruling holds on: a pair's name and a route, "academic /work/canopy". */
const isPage = (value: unknown): boolean =>
  typeof value === 'string' && /^[a-z0-9-]+ \/\S*$/.test(value);

/** What's wrong with a unit's contentRuled, or the list `name` gives, if anything. */
export function rulingProblems(value: unknown, name = 'contentRuled'): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    return [`${name} is a list of at least one { field, reason }`];
  }
  const problems: string[] = [];
  const seen = new Set<string>();
  value.forEach((item: Record<string, unknown> | null, index) => {
    const at = `${name}[${index}]`;
    if (!item || typeof item !== 'object') {
      problems.push(`${at} is an object, { field, reason }`);
      return;
    }
    // A mark ruling names the kind of problem it silences, and may name the one page it holds
    // on (`on`, "<pair> <route>"); a content ruling does neither.
    const marking = name === 'marksRuled';
    const keys = marking ? ['field', 'kind', 'reason', 'on'] : ['field', 'reason'];
    const unknown = Object.keys(item).filter((key) => !keys.includes(key));
    if (unknown.length > 0) problems.push(`${at} has unknown fields: ${unknown.join(', ')}`);
    if (marking && !(MARK_PROBLEM_KINDS as readonly unknown[]).includes(item.kind)) {
      problems.push(
        `${at}.kind is the kind of problem it rules: unmarked, mismatch, nested, no-item, verbatim or reference`,
      );
    }
    if ('on' in item && marking && !isPage(item.on)) {
      problems.push(`${at}.on names a pair and a route, as "academic /work/canopy"`);
    }
    // An unmarked ruling is a coincidence on one page: without its page it would silence the
    // field everywhere (the fix-pass check's N3).
    if (marking && item.kind === 'unmarked' && !('on' in item)) {
      problems.push(
        `${at}.on names the page an unmarked ruling holds on, as "academic /work/canopy"`,
      );
    }
    const once = `${String(item.field)}${marking ? ` ${String(item.kind)}` : ''}${'on' in item ? ` on ${String(item.on)}` : ''}`;
    if (typeof item.field !== 'string' || item.field.trim() === '') {
      problems.push(`${at}.field is a field pattern`);
    } else if (seen.has(once)) {
      problems.push(`${at}.field ${item.field} is ruled twice`);
    } else seen.add(once);
    if (!isReason(item.reason)) {
      problems.push(`${at}.reason says why the composition leaves the field out, in a sentence`);
    }
  });
  return problems;
}
