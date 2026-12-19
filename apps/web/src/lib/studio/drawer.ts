import { labelOf } from './content-shape';
import type { FieldGroup } from './fields';
import type { PlacedFinding } from './findings';

// The Content drawer's model (Studio v1.1, §5.4.1): the portfolio's field groups as the drawer
// lists them. You first (the document, its identity and its page metadata), then Works, then
// Evidence and Chronology (every record's home, the Phase 2 review's I3), then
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

/** What names a record or an item in one line: its title, its name, else what it says. */
function nameOf(item: unknown): string {
  if (typeof item === 'string') return oneLine(item);
  if (!isRecord(item)) return '';
  for (const key of ['title', 'name', 'label', 'statement']) {
    const value = item[key];
    if (typeof value === 'string' && value.trim() !== '') return oneLine(value);
  }
  return '';
}

/** The first three of `names`, as one line, "…" when more follow. */
const firstThree = (names: readonly string[]): string => {
  const shown = names.filter((name) => name !== '');
  return shown.length > 3 ? `${shown.slice(0, 3).join(', ')}…` : oneLine(shown.join(', '));
};

/** The first three records' names in the list `key` names (`ids` picks and orders them), as one line. */
function firstTitles(data: unknown, key: string, ids?: readonly unknown[]): string {
  const records = isRecord(data) && Array.isArray(data[key]) ? data[key] : [];
  const picked = ids
    ? ids.flatMap((id) => records.filter((record) => isRecord(record) && record.id === id))
    : records;
  return firstThree(picked.map(nameOf));
}

/**
 * What a section lists, in one line (the Phase 2 review's M9): the first records a works,
 * evidence or chronology section names, a practice part's first groups, a list's first lines.
 */
function listedSummary(section: Record<string, unknown>, data: unknown): string {
  const items = Array.isArray(section.items) ? section.items : undefined;
  switch (section.kind) {
    case 'works':
    case 'evidence':
      return items ? firstTitles(data, section.kind, items) : '';
    case 'chronology':
      return firstTitles(data, 'chronology', items);
    case 'practice': {
      const practice = isRecord(data) && isRecord(data.practice) ? data.practice : {};
      const part = typeof section.part === 'string' ? practice[section.part] : undefined;
      return Array.isArray(part) ? firstThree(part.map(nameOf)) : '';
    }
    case 'focus':
    case 'fun-facts':
    case 'custom':
      return items ? firstThree(items.map(nameOf)) : '';
    default:
      return '';
  }
}

/** A section's kind, from its group's facts. */
const kindOf = (group: FieldGroup): string =>
  group.facts.find(({ label }) => label === 'Kind')?.value ?? '';

/** A section's id, from its group's facts, or null when it has none. */
const idOf = (group: FieldGroup): string | null => {
  const id = group.facts.find(({ label }) => label === 'Stable id')?.value;
  return id && id !== 'none' ? id : null;
};

/**
 * What a visitor reads first in a section, by its kind; its subtitle; what it lists; else its
 * kind in words.
 */
function sectionSummary(group: FieldGroup, section: unknown, data: unknown): string {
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
  const listed = isRecord(section) ? listedSummary(section, data) : '';
  return oneLine(first || valueOf(group, 'subtitle') || listed || kindWords(kind || 'section'));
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
  // A section's items, named for what they are (the Phase 2 review's M9), never "Items".
  const items = (label: string): DrawerList => ({ pointer: `/sections/${at}/items`, label });
  switch (section.kind) {
    case 'hero':
      return [own('ctas')];
    case 'works':
      return [items('Works')];
    case 'evidence':
      return firstEvidence ? [items('Evidence'), list('/proof')] : [items('Evidence')];
    case 'chronology':
      // A chronology section with no items of its own shows every entry.
      return section.items === undefined
        ? [{ pointer: '/chronology', label: 'Entries' }]
        : [items('Entries')];
    case 'focus':
      return [items('Areas')];
    case 'fun-facts':
      return [items('Facts')];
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
  const entries = entriesByGroup(groups, placed, data);
  // A finding in a list's row counts on the entry whose list holds that row (§5.4.5): Featured's
  // on Works, a piece of evidence's on the section that names it. A finding whose item is gone
  // stays where the document's own notes are.
  const homes = new Map<PlacedFinding, string>();
  for (const finding of placed) {
    const { view } = finding;
    if (view.finding.document !== 'portfolio' || typeof view.finding.pointer !== 'string') continue;
    if (finding.group === '' && view.at?.group !== 'document') continue;
    const home = rowFor(entries, view.finding.pointer, data);
    if (home) homes.set(finding, home.entry);
  }
  if (homes.size === 0) return entries;
  return entries.map((entry) => ({
    ...entry,
    findings: [
      ...entry.findings.filter((finding) => (homes.get(finding) ?? entry.key) === entry.key),
      ...[...homes]
        .filter(([finding, key]) => key === entry.key && !entry.findings.includes(finding))
        .map(([finding]) => finding),
    ],
  }));
}

/** The entries, each with the findings placed in its own groups. */
function entriesByGroup(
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
    // Every record has a home of its own (the Phase 2 review's I3): evidence and chronology entries
    // no section names, private ones among them, are reached and removed here.
    {
      key: 'evidence',
      name: 'Evidence',
      summary: firstTitles(data, 'evidence'),
      groups: [],
      anchor: null,
      findings: [],
      lists: [list('/evidence')],
    },
    {
      key: 'chronology',
      name: 'Chronology',
      summary: firstTitles(data, 'chronology'),
      groups: [],
      anchor: null,
      findings: [],
      lists: [list('/chronology')],
    },
  ];
  for (const group of groups) {
    if (!group.key.startsWith('section:') && !group.key.startsWith('section#')) continue;
    const at = Number(group.pointer.slice('/sections/'.length));
    const section = sections[at];
    entries.push({
      key: group.key,
      name: valueOf(group, 'title') || kindWords(kindOf(group) || 'section'),
      summary: sectionSummary(group, section, data),
      groups: [group],
      anchor: idOf(group),
      findings: placed.filter((finding) => finding.group === group.pointer),
      lists: isRecord(section) ? sectionLists(section, at, at === firstEvidence) : [],
    });
  }
  return entries;
}

/** Where a finding is among an entry's list rows: its entry, its deepest row, and every row to open. */
export interface RowPlace {
  readonly entry: string;
  /** The row nested deepest that holds it. */
  readonly row: string;
  /** Each row that opens on the way to it, the outermost first. */
  readonly rows: readonly string[];
}

/** A JSON pointer's raw segments. */
const segments = (pointer: string): string[] => (pointer === '' ? [] : pointer.slice(1).split('/'));

const isIndex = (segment: string | undefined): segment is string =>
  segment !== undefined && /^\d+$/.test(segment);

/** The rows inside an item at `item`, down to `pointer`: each place a list's index is. */
function rowsWithin(item: string, pointer: string): string[] {
  const rest = segments(pointer).slice(segments(item).length);
  const rows: string[] = [];
  let at = item;
  for (const segment of rest) {
    at = `${at}/${segment}`;
    if (isIndex(segment)) rows.push(at);
  }
  return rows;
}

/** The entries that are a record list's own home: rows there come after a section's. */
export const RECORD_HOMES: ReadonlySet<string> = new Set(['evidence', 'chronology']);

/** The list that holds each kind of record a section names. */
const RECORDS: Readonly<Record<string, string>> = {
  works: 'works',
  evidence: 'evidence',
  chronology: 'chronology',
};

/**
 * The row a finding at `pointer` is in, nested deepest: a row of one of an entry's lists, or of
 * a list inside it; for a record a section names (works, evidence, chronology), the section's
 * row, then the rows inside the record. A record's own list (Works') comes before a section that
 * names it. Null when no list holds it.
 */
export function rowFor(
  entries: readonly DrawerEntry[],
  pointer: string,
  data: unknown,
): RowPlace | null {
  let best: { entry: string; list: string } | null = null;
  for (const entry of entries) {
    // A record's own entry (Evidence, Chronology) is its home only when no section names it.
    if (RECORD_HOMES.has(entry.key)) continue;
    for (const { pointer: list } of entry.lists) {
      if (!pointer.startsWith(`${list}/`) || !isIndex(segments(pointer)[segments(list).length]))
        continue;
      if (!best || list.length > best.list.length) best = { entry: entry.key, list };
    }
  }
  if (best) {
    const first = `${best.list}/${segments(pointer)[segments(best.list).length]}`;
    const rows = [first, ...rowsWithin(first, pointer)];
    return { entry: best.entry, row: rows.at(-1)!, rows };
  }
  // A record a section names: its row in the first section that names it; else its own entry's.
  const [kind, index] = segments(pointer);
  if (!kind || !RECORDS[kind] || !isIndex(index) || !isRecord(data)) return null;
  const home = (): RowPlace | null => {
    const entry = entries.find(({ key }) => key === kind && RECORD_HOMES.has(key));
    if (!entry) return null;
    const first = `/${kind}/${index}`;
    const rows = [first, ...rowsWithin(first, pointer)];
    return { entry: entry.key, row: rows.at(-1)!, rows };
  };
  const records = data[kind];
  const record = Array.isArray(records) ? records[Number(index)] : undefined;
  const id = isRecord(record) && typeof record.id === 'string' ? record.id : null;
  if (!id || !Array.isArray(data.sections)) return home();
  const item = `/${kind}/${index}`;
  for (const entry of entries) {
    for (const { pointer: list } of entry.lists) {
      const match = /^\/sections\/(\d+)\/items$/.exec(list);
      if (!match) continue;
      const section = data.sections[Number(match[1])];
      if (!isRecord(section) || RECORDS[String(section.kind)] !== kind) continue;
      const at = Array.isArray(section.items) ? section.items.indexOf(id) : -1;
      if (at < 0) continue;
      const rows = [`${list}/${at}`, ...rowsWithin(item, pointer)];
      return { entry: entry.key, row: rows.at(-1)!, rows };
    }
  }
  return home();
}

/** Whether `pointer` is `holder` or inside it. */
const within = (pointer: string, holder: string) =>
  pointer === holder || pointer.startsWith(`${holder}/`);

/**
 * The entry `pointer` is in (Studio v1.1, §5.4.2): the one whose field group or list holds it,
 * the deepest; the document's own fields by their own pointers, since the document's group is
 * every pointer's. Null when no entry holds it.
 */
export function entryOf(entries: readonly DrawerEntry[], pointer: string): string | null {
  let best: { readonly key: string; readonly depth: number } | null = null;
  const consider = (key: string, holder: string) => {
    if (within(pointer, holder) && (!best || holder.length > best.depth)) {
      best = { key, depth: holder.length };
    }
  };
  for (const entry of entries) {
    for (const group of entry.groups) {
      if (group.pointer !== '') consider(entry.key, group.pointer);
      else for (const field of group.fields) consider(entry.key, field.pointer);
    }
    for (const list of entry.lists) consider(entry.key, list.pointer);
  }
  return (best as { readonly key: string } | null)?.key ?? null;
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

/** A field inside a list item, for Find a field: list-rows.ts's itemFields() lists them. */
export interface ItemField {
  readonly entry: string;
  readonly pointer: string;
  readonly label: string;
  readonly value: string;
  /** Its row's summary, which a result reads as its place. */
  readonly place: string;
  /** Each row that opens on the way to it, the outermost first. */
  readonly rows: readonly string[];
}

/** A field Find a field found: its entry, the field, its place as read, and the rows to open. */
export interface FoundField {
  readonly entry: string;
  readonly pointer: string;
  readonly label: string;
  readonly place: string;
  readonly rows: readonly string[];
}

/**
 * Find a field: the fields whose label and value hold every word of `query`, each word the
 * start of one of theirs, in the drawer's order, with the entry each is in; an entry's own
 * fields first, then the fields inside its lists' items, each placed by its row.
 */
export function findFields(
  entries: readonly DrawerEntry[],
  query: string,
  items: readonly ItemField[] = [],
): readonly FoundField[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const matches = (label: string, value: string) => {
    const own = `${label} ${value}`.toLowerCase().split(/[^\p{L}\p{N}]+/u);
    return words.every((word) => own.some((each) => each.startsWith(word)));
  };
  const found: FoundField[] = [];
  for (const entry of entries) {
    for (const group of entry.groups) {
      for (const field of group.fields) {
        if (!matches(field.spec.label, field.value)) continue;
        found.push({
          entry: entry.key,
          pointer: field.pointer,
          label: field.spec.label,
          place: entry.name,
          rows: [],
        });
        if (found.length >= FIND_MAX) return found;
      }
    }
    for (const item of items) {
      if (item.entry !== entry.key || !matches(item.label, item.value)) continue;
      found.push({
        entry: item.entry,
        pointer: item.pointer,
        label: item.label,
        place: item.place,
        rows: item.rows,
      });
      if (found.length >= FIND_MAX) return found;
    }
  }
  return found;
}
