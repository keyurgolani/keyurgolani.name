import { labelOf } from './content-shape';
import type { BoundField, FieldGroup } from './fields';
import type { PlacedFinding } from './findings';

// The Content drawer's model (Studio v1.1, §5.4.1): the portfolio's field groups as the drawer
// lists them. You first (the document, its identity and its page metadata), then Works, then
// each section in page order, each with one line of what a visitor reads there first, its
// most-used fields first, its findings, and its place in the URL: #content for the list,
// #content/<entry> for one entry open, #content/file for Edit as file. Each entry holds the lists
// it shows (§5.4.5): links under You; works, the signature and the curation lists under Works; a
// section's own lists and the records it renders under that section. Framework-free.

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
  /** The lists it shows, and the record fields that go with them, in the order it shows them. */
  readonly lists: readonly DrawerList[];
}

/** A list an entry shows (or a record's field beside one: the signature, a part's thesis). */
export interface DrawerList {
  /** Where it is in the portfolio document, whether or not the document holds it yet. */
  readonly pointer: string;
  readonly label: string;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Better words for a list than its field's name, where an entry shows it. */
const LIST_LABELS: Readonly<Record<string, string>> = {
  ctas: 'Calls to action',
  featuredRepos: 'Featured repositories',
  excludeRepos: 'Left-out repositories',
  primaryAction: 'Main action',
  secondaryAction: 'Second action',
};

const list = (pointer: string, key = pointer.slice(pointer.lastIndexOf('/') + 1)): DrawerList => ({
  pointer,
  label: LIST_LABELS[key] ?? labelOf(key),
});

/** A section's own lists, and the records it renders, by its kind. */
function sectionLists(
  section: Record<string, unknown>,
  at: number,
  firstEvidence: boolean,
): DrawerList[] {
  const own = (key: string) => list(`/sections/${at}/${key}`);
  switch (section.kind) {
    case 'hero':
      return [own('ctas')];
    case 'works':
      return [own('items')];
    case 'evidence':
      return firstEvidence ? [own('items'), list('/proof')] : [own('items')];
    case 'chronology':
      // A chronology section with no items of its own shows every entry.
      return section.items === undefined ? [list('/chronology')] : [own('items')];
    case 'focus':
    case 'fun-facts':
    case 'custom':
      return [own('items')];
    case 'github':
      return [own('featuredRepos'), own('excludeRepos')];
    case 'practice':
      return typeof section.part === 'string' ? [list(`/practice/${section.part}`)] : [];
    case 'contact':
      return [list('/contact/message'), list('/contact/links')];
    case 'cta':
      return [own('primaryAction'), own('secondaryAction')];
    default:
      return [];
  }
}

/**
 * The entries the drawer lists, from the working text's field groups and the placed findings,
 * with the lists each shows from the working text's `data`.
 */
export function drawerEntries(
  groups: readonly FieldGroup[],
  placed: readonly PlacedFinding[],
  data: unknown,
): readonly DrawerEntry[] {
  const byKey = new Map(groups.map((group) => [group.key, group]));
  const you = ['document', 'identity', 'meta'].flatMap((key) => {
    const group = byKey.get(key);
    return group ? [group] : [];
  });
  const youPointers = new Set(you.map(({ pointer }) => pointer));
  const works = groups.filter(({ key }) => key.startsWith('work:') || key.startsWith('work#'));
  const titles = works.map((group) => valueOf(group, 'title')).filter((title) => title !== '');
  const sections = isRecord(data) && Array.isArray(data.sections) ? data.sections : [];
  const firstEvidence = sections.findIndex(
    (section) => isRecord(section) && section.kind === 'evidence',
  );
  const entries: DrawerEntry[] = [
    {
      key: 'you',
      name: 'You',
      summary: oneLine(valueOf(byKey.get('identity'), 'name')),
      groups: you,
      anchor: null,
      findings: placed.filter(({ group }) => youPointers.has(group)),
      lists: [list('/links')],
    },
    {
      key: 'works',
      name: 'Works',
      summary: titles.length > 3 ? `${titles.slice(0, 3).join(', ')}…` : oneLine(titles.join(', ')),
      groups: [],
      anchor: 'work',
      findings: placed.filter(({ group }) => group.startsWith('/works/')),
      lists: [
        list('/works'),
        list('/signature'),
        list('/featured'),
        list('/archive'),
        // The proof strip is the first evidence section's, else Works'.
        ...(firstEvidence < 0 ? [list('/proof')] : []),
      ],
    },
  ];
  for (const group of groups) {
    if (!group.key.startsWith('section:') && !group.key.startsWith('section#')) continue;
    const at = Number(group.pointer.slice('/sections/'.length));
    const section = sections[at];
    entries.push({
      key: group.key,
      name: valueOf(group, 'title') || kindWords(kindOf(group) || 'section'),
      summary: sectionSummary(group),
      groups: [group],
      anchor: idOf(group),
      findings: placed.filter((finding) => finding.group === group.pointer),
      lists: isRecord(section) ? sectionLists(section, at, at === firstEvidence) : [],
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
