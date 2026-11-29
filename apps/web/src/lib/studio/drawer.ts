import type { BoundField, FieldGroup } from './fields';
import type { PlacedFinding } from './findings';

// The Content drawer's model (Studio v1.1, §5.4.1): the portfolio's field groups as the drawer
// lists them. You first (the document, its identity and its page metadata), then Works, then
// each section in page order, each with one line of what a visitor reads there first, its
// most-used fields first, its findings, and its place in the URL: #content for the list,
// #content/<entry> for one entry open, #content/file for Edit as file. Framework-free.

export interface DrawerEntry {
  /** 'you', 'works', or a section's group key: 'section:<id>', 'section#<n>'. */
  readonly key: string;
  readonly name: string;
  /** One line: what a visitor reads first there, else the kind in words. */
  readonly summary: string;
  readonly groups: readonly FieldGroup[];
  /** What the frame outlines: the section's id, 'work' for works, null for You. */
  readonly anchor: string | null;
  /** The findings placed in its groups and lists (a work's count towards Works). */
  readonly findings: readonly PlacedFinding[];
}

export type ContentRoute =
  | { readonly kind: 'list' }
  | { readonly kind: 'entry'; readonly key: string }
  | { readonly kind: 'file' };

/** How long a summary line runs before it's cut with "…". */
const SUMMARY_MAX = 80;

/** A section kind the owner reads as words: its first letter upper-case, else these. */
const KIND_WORDS: Readonly<Record<string, string>> = {
  cta: 'Call to action',
  github: 'GitHub',
  'fun-facts': 'Fun facts',
};

/** A section kind in words: "Hero", "Fun facts", "GitHub". */
export function kindWords(kind: string): string {
  if (KIND_WORDS[kind]) return KIND_WORDS[kind];
  const spaced = kind.replace(/-/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** `text`'s first line, cut at SUMMARY_MAX with "…" when it runs on, or when lines follow. */
function oneLine(text: string): string {
  const lines = text.split(/\r?\n/);
  const first = (lines[0] ?? '').trim();
  const more = lines.slice(1).some((line) => line.trim() !== '');
  if (first.length > SUMMARY_MAX - 1) return `${first.slice(0, SUMMARY_MAX - 1).trimEnd()}…`;
  return more ? `${first}…` : first;
}

const valueOf = (group: FieldGroup | undefined, key: string): string =>
  group?.fields.find((field) => field.spec.key === key)?.value.trim() ?? '';

/** A section's kind, from its group's facts. */
const kindOf = (group: FieldGroup): string =>
  group.facts.find(({ label }) => label === 'Kind')?.value ?? '';

/** A section's id, from its group's facts, or null when it has none. */
const idOf = (group: FieldGroup): string | null => {
  const id = group.facts.find(({ label }) => label === 'Stable id')?.value;
  return id && id !== 'none' ? id : null;
};

/** What a visitor reads first in a section, by its kind; its subtitle, else its kind in words. */
function sectionSummary(group: FieldGroup): string {
  const kind = kindOf(group);
  const first =
    kind === 'hero'
      ? valueOf(group, 'tagline') || valueOf(group, 'greeting')
      : kind === 'quote'
        ? valueOf(group, 'text')
        : ['lede', 'now', 'custom'].includes(kind)
          ? valueOf(group, 'body')
          : kind === 'cta'
            ? valueOf(group, 'description')
            : '';
  return oneLine(first || valueOf(group, 'subtitle') || kindWords(kind || 'section'));
}

/** The entries the drawer lists, from the working text's field groups and the placed findings. */
export function drawerEntries(
  groups: readonly FieldGroup[],
  placed: readonly PlacedFinding[],
): readonly DrawerEntry[] {
  const byKey = new Map(groups.map((group) => [group.key, group]));
  const you = ['document', 'identity', 'meta'].flatMap((key) => {
    const group = byKey.get(key);
    return group ? [group] : [];
  });
  const youPointers = new Set(you.map(({ pointer }) => pointer));
  const works = groups.filter(({ key }) => key.startsWith('work:') || key.startsWith('work#'));
  const titles = works.map((group) => valueOf(group, 'title')).filter((title) => title !== '');
  const entries: DrawerEntry[] = [
    {
      key: 'you',
      name: 'You',
      summary: oneLine(valueOf(byKey.get('identity'), 'name')),
      groups: you,
      anchor: null,
      findings: placed.filter(({ group }) => youPointers.has(group)),
    },
    {
      key: 'works',
      name: 'Works',
      summary: titles.length > 3 ? `${titles.slice(0, 3).join(', ')}…` : oneLine(titles.join(', ')),
      groups: [],
      anchor: 'work',
      findings: placed.filter(({ group }) => group.startsWith('/works/')),
    },
  ];
  for (const group of groups) {
    if (!group.key.startsWith('section:') && !group.key.startsWith('section#')) continue;
    entries.push({
      key: group.key,
      name: valueOf(group, 'title') || kindWords(kindOf(group) || 'section'),
      summary: sectionSummary(group),
      groups: [group],
      anchor: idOf(group),
      findings: placed.filter((finding) => finding.group === group.pointer),
    });
  }
  return entries;
}

/** An entry's fields: the most-used first, the rest under More fields. */
export function splitFields(group: FieldGroup): {
  readonly first: readonly BoundField[];
  readonly more: readonly BoundField[];
} {
  return {
    first: group.fields.filter(({ spec }) => spec.primary),
    more: group.fields.filter(({ spec }) => !spec.primary),
  };
}

/** Content's route in a URL fragment, with or without its "#"; null when it isn't Content's. */
export function contentRoute(hash: string): ContentRoute | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (raw === 'content') return { kind: 'list' };
  if (!raw.startsWith('content/')) return null;
  const rest = raw.slice('content/'.length);
  if (rest === 'file') return { kind: 'file' };
  if (rest === '') return { kind: 'list' };
  try {
    return { kind: 'entry', key: decodeURIComponent(rest) };
  } catch {
    return { kind: 'list' };
  }
}

/** The fragment, without its "#", that `route` reads from. */
export function contentFragment(route: ContentRoute): string {
  if (route.kind === 'list') return 'content';
  if (route.kind === 'file') return 'content/file';
  return `content/${encodeURIComponent(route.key)}`;
}

/** How many fields Find a field lists at most. */
const FIND_MAX = 20;

/**
 * Find a field: the fields whose label and value hold every word of `query`, each word the
 * start of one of theirs, in the drawer's order, with the entry each is in.
 */
export function findFields(
  entries: readonly DrawerEntry[],
  query: string,
): readonly { entry: string; pointer: string; label: string; place: string }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const found: { entry: string; pointer: string; label: string; place: string }[] = [];
  for (const entry of entries) {
    for (const group of entry.groups) {
      for (const field of group.fields) {
        const own = `${field.spec.label} ${field.value}`.toLowerCase().split(/[^\p{L}\p{N}]+/u);
        if (!words.every((word) => own.some((each) => each.startsWith(word)))) continue;
        found.push({
          entry: entry.key,
          pointer: field.pointer,
          label: field.spec.label,
          place: entry.name,
        });
        if (found.length >= FIND_MAX) return found;
      }
    }
  }
  return found;
}
