import { fieldMark, itemMark } from '@portfolio/kit';
import { languageDirection } from '@portfolio/schema';
import type {
  Destination,
  NavigationModel,
  OutlineSection,
  OutlineWork,
} from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import { uiDirOf, type Marks } from './parts';

// What the index and the Menu list, from the kit's navigation model. No markup.

/** A link in the index. */
export interface IndexEntry {
  readonly key: string;
  readonly text: string;
  readonly href: string;
  readonly lang?: string;
  readonly dir?: 'ltr' | 'rtl';
  /** Where the owner's words are written; none on the composition's own. */
  readonly marks?: Marks;
}

/** One group of the index: a head that links where its destination does, and its sections. */
export interface IndexGroup {
  readonly head: IndexEntry;
  readonly entries: readonly IndexEntry[];
}

type MarkInput = Pick<VariantRenderInput, 'marks'>;

const titleMarks = (input: MarkInput, collection: string, id: string): Marks => ({
  ...itemMark(input, collection, id),
  ...fieldMark(input, collection, id, 'title'),
});

/** The titled sections' entries. */
const entriesOf = (sections: readonly OutlineSection[], input: MarkInput): IndexEntry[] =>
  sections.flatMap(({ id, title, href, lang, dir }) =>
    title !== undefined && href !== undefined
      ? [
          {
            key: id,
            text: title,
            href,
            ...(lang !== undefined ? { lang } : {}),
            ...(dir !== undefined ? { dir } : {}),
            marks: titleMarks(input, 'sections', id),
          },
        ]
      : [],
  );

/** A work's entry: its title to its own page. */
const workEntry = ({ id, title, href, lang }: OutlineWork, input: MarkInput): IndexEntry => ({
  key: id,
  text: title,
  href,
  ...(lang !== undefined ? { lang } : {}),
  marks: titleMarks(input, 'works', id),
});

/** A destination's own link, its label to its first section. */
const destinationEntry = ({ id, label, href, lang }: Destination): IndexEntry => ({
  key: id,
  text: label,
  href,
  ...(lang !== undefined ? { lang, dir: languageDirection(lang) } : {}),
});

/** A head in the composition's own words. */
const ownHead = (
  key: string,
  text: string,
  href: string,
  uiLang: 'en' | undefined,
): IndexEntry => ({
  key,
  text,
  href,
  ...(uiLang ? { lang: uiLang, dir: uiDirOf(uiLang) } : {}),
});

/**
 * The home index, grouped: each destination's head links where the
 * destination does, then every titled section of it, the first too, in the
 * chrome's order. A destination whose one section has its own name is its
 * head alone, and sections the closing block shows aren't listed again: a
 * destination left with none drops out. Titled sections no destination
 * takes, such as a custom one, follow under More.
 */
export function indexGroups(
  input: MarkInput,
  model: NavigationModel,
  closing: ReadonlySet<string>,
  uiLang: 'en' | undefined,
): readonly IndexGroup[] {
  const grouped = new Set<string>();
  const groups: IndexGroup[] = [];
  for (const destination of model.primary) {
    for (const section of destination.sections) grouped.add(section.id);
    const listed = destination.sections.filter((section) => !closing.has(section.id));
    if (listed.length === 0) continue;
    const lands = listed.some(({ href }) => href === destination.href);
    const head = {
      ...destinationEntry(destination),
      href: lands ? destination.href : listed[0]!.href!,
    };
    const titled = entriesOf(listed, input);
    groups.push({
      head,
      entries: titled.length === 1 && titled[0]!.text === head.text ? [] : titled,
    });
  }
  const rest = entriesOf(
    model.index.filter((section) => !grouped.has(section.id) && !closing.has(section.id)),
    input,
  );
  // One such section is its own head, in the owner's words: "More" names a group, not one place.
  if (rest.length === 1) groups.push({ head: { ...rest[0]!, key: 'more' }, entries: [] });
  else if (rest.length > 1)
    groups.push({ head: ownHead('more', 'More', rest[0]!.href, uiLang), entries: rest });
  return groups;
}

/**
 * The index as the Menu shows it, under the destinations it already lists: a
 * group that's a destination's link alone goes, since the Menu's own links
 * reach it, and a More left alone is its sections under their own titles.
 */
export function menuGroups(
  model: NavigationModel,
  groups: readonly IndexGroup[],
): readonly IndexGroup[] {
  const reached = new Set(model.primary.map(({ href }) => href));
  const left = groups.filter(({ head, entries }) => entries.length > 0 || !reached.has(head.href));
  const [only] = left;
  return left.length === 1 && only!.head.key === 'more' && only!.entries.length > 0
    ? only!.entries.map((entry) => ({ head: entry, entries: [] }))
    : left;
}

/** The case study after this one, round to the first, when there's another. */
export function nextWork({ works }: NavigationModel): OutlineWork | undefined {
  const at = works.findIndex(({ current }) => current);
  return at >= 0 && works.length > 1 ? works[(at + 1) % works.length] : undefined;
}

/** A case study's short index: the destinations, then every other work with its own page, but the one the page leads to next. */
export function studyGroups(
  input: MarkInput,
  model: NavigationModel,
  uiLang: 'en' | undefined,
): readonly IndexGroup[] {
  const next = nextWork(model);
  const works = model.works.filter(({ current }) => !current);
  const others = works.filter(({ id }) => id !== next?.id);
  return [
    ...model.primary.map((destination) => ({ head: destinationEntry(destination), entries: [] })),
    ...(others.length > 0
      ? [
          {
            head: ownHead(
              'works',
              'All work',
              model.primary.find(({ id }) => id === 'work')?.href ?? works[0]!.href,
              uiLang,
            ),
            entries: others.map((work) => workEntry(work, input)),
          },
        ]
      : []),
  ];
}
