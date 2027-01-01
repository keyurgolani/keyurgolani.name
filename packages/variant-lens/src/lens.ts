import {
  looseDateOrder,
  type ChronologyEntry,
  type Evidence,
  type Section,
  type Work,
} from '@portfolio/schema';
import {
  anchorSection,
  chronologyOf,
  evidenceOf,
  isRoutedWork,
  isSignature,
  present,
  sectionRenders,
  worksOf,
  type RoutedWork,
} from '@portfolio/kit/sections';
import type { VariantRenderInput } from '@portfolio/variant-contract';

// The lens: which reasons the page offers, which records fit each, and where
// each path starts. Everything here reads what a record is and how the owner
// curated it, never its words. No markup.

/** The reasons a reader can give for coming. */
export type LensId = 'hire' | 'talk' | 'read';

export interface LensReason {
  readonly id: LensId;
  /** The reason as the control shows it: it breaks before its last word alone, so on a phone it and its count take two lines. */
  readonly label: string;
  /** The reason as the stage line names it: "records lit for <noun>". */
  readonly noun: string;
  /** The opening words of a path's own line, before the first thing to read on it. */
  readonly close: string;
}

export const LENSES: readonly LensReason[] = [
  { id: 'hire', label: 'To\u00a0hire', noun: 'hiring', close: 'You came to hire. Start with' },
  {
    id: 'talk',
    label: 'To\u00a0book\u00a0a talk',
    noun: 'a talk',
    close: 'You came to book a talk. Start with',
  },
  { id: 'read', label: 'To\u00a0read', noun: 'reading', close: 'You came to read. Start with' },
];

/** One reason a record fits a lens, in a few fixed words: 18 letters at most, so they stand on a card's rim on one line. */
export interface Fit {
  readonly lens: LensId;
  readonly why: string;
}

/** Why a work that nothing else recommends fits a hire, and a read: it has a page of its own. */
const HAS_STUDY = 'Has a case study';
const IS_STUDY = 'A case study';

/** "An" before a number read as eight, eleven, eighteen, or eighty and what follows it. */
const article = (minutes: number) => (/^(?:8|11$|18$)/.test(String(minutes)) ? 'An' : 'A');

/** Every lens a work fits, from its medium and the owner's curation. */
export function workFits(work: Work, input: VariantRenderInput): readonly Fit[] {
  const fits: Fit[] = [];
  if (isSignature(work, input)) fits.push({ lens: 'hire', why: 'The signature work' });
  else if (input.portfolio.featured.includes(work.id))
    fits.push({ lens: 'hire', why: 'Featured work' });
  else if (work.caseStudy !== undefined) fits.push({ lens: 'hire', why: HAS_STUDY });
  if (work.medium === 'audio-video')
    fits.push({ lens: 'talk', why: 'To hear or watch' }, { lens: 'read', why: 'To hear or watch' });
  else if (work.medium === 'writing')
    fits.push({
      lens: 'read',
      why:
        work.readingTimeMinutes !== undefined
          ? `${article(work.readingTimeMinutes)} ${work.readingTimeMinutes}-minute read`
          : 'Writing',
    });
  else if (work.medium === 'research') fits.push({ lens: 'read', why: 'Research' });
  else if (work.caseStudy !== undefined) fits.push({ lens: 'read', why: IS_STUDY });
  return fits;
}

/** Why a work's own card is lit on its own page; none where all there is to say is that it has one. */
export const studyWhy = (work: Work, input: VariantRenderInput): string | undefined =>
  workFits(work, input).find(({ why }) => why !== HAS_STUDY && why !== IS_STUDY)?.why;

const EVIDENCE_FITS: Partial<Record<Evidence['type'], readonly Fit[]>> = {
  metric: [{ lens: 'hire', why: 'A figure' }],
  testimonial: [
    { lens: 'hire', why: 'A testimonial' },
    { lens: 'talk', why: 'A testimonial' },
  ],
  award: [{ lens: 'hire', why: 'An award' }],
  patent: [{ lens: 'hire', why: 'A patent' }],
  client: [{ lens: 'hire', why: 'A client' }],
  talk: [
    { lens: 'talk', why: 'A talk given' },
    { lens: 'read', why: 'A talk' },
  ],
  press: [
    { lens: 'talk', why: 'In the press' },
    { lens: 'read', why: 'In the press' },
  ],
  publication: [{ lens: 'read', why: 'A publication' }],
  recording: [{ lens: 'read', why: 'A recording' }],
};

/** Every lens a piece of evidence fits, from its type. */
export const evidenceFits = ({ type }: Pick<Evidence, 'type'>): readonly Fit[] =>
  EVIDENCE_FITS[type] ?? [];

const CHRONOLOGY_FITS: Partial<Record<ChronologyEntry['kind'], readonly Fit[]>> = {
  milestone: [{ lens: 'hire', why: 'A milestone' }],
  event: [{ lens: 'talk', why: 'An event' }],
  project: [{ lens: 'read', why: 'A project' }],
};

/** How many of the latest roles, or of the latest studies where there is no role, fit a hire: a path that lit the whole record would lead nowhere. */
const RECENT = 2;

/** Whether an entry still runs: it has no end, or one that says so. */
const isOpen = ({ period: { end } }: ChronologyEntry): boolean =>
  end === undefined || looseDateOrder(end) === Number.POSITIVE_INFINITY;

const startOrder = ({ period }: ChronologyEntry): number => looseDateOrder(period.start) ?? 0;

/** Every lens an entry of the chronology fits: a role or a study only while it's among the latest, the ones that still run first. */
export function chronologyFits(entry: ChronologyEntry, input: VariantRenderInput): readonly Fit[] {
  if (entry.kind !== 'role' && entry.kind !== 'study') return CHRONOLOGY_FITS[entry.kind] ?? [];
  const { chronology } = input.portfolio;
  const lead = chronology.some(({ kind }) => kind === 'role') ? 'role' : 'study';
  const latest = chronology
    .filter(({ kind }) => kind === lead)
    .sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || startOrder(b) - startOrder(a))
    .slice(0, RECENT);
  if (!latest.some(({ id }) => id === entry.id)) return [];
  if (entry.kind === 'study') return [{ lens: 'hire', why: 'A recent study' }];
  return [{ lens: 'hire', why: isOpen(entry) ? 'A current role' : 'A recent role' }];
}

/** What a whole section fits, when it isn't a list of records: a practice's services book a talk. */
export function bandFits(section: Section): readonly LensId[] {
  if (section.kind !== 'practice') return [];
  if (section.part === 'services') return ['talk'];
  if (section.part === 'skills' || section.part === 'tools') return ['hire'];
  return [];
}

/** The lenses named, each once, as one `data-fit` value. */
export const fitValue = (lenses: readonly LensId[]): string | undefined =>
  lenses.length > 0 ? [...new Set(lenses)].join(' ') : undefined;

/** Evidence a reader can start with: something to read, hear or look up, not a figure, a client, or another person's words. */
const READABLE = new Set<Evidence['type']>([
  'talk',
  'press',
  'publication',
  'recording',
  'patent',
  'award',
]);

/** Where a path starts: a record or a section by its title. */
export interface Start {
  readonly title: string;
  readonly href: string;
  /** Its own language, or its section's; none in the portfolio's. */
  readonly lang?: string | undefined;
  /** The record or the section the title is written in. */
  readonly at: readonly [collection: string, id: string];
}

/** One card of the grid: the lenses it fits, and where its record stands, which the first card that shows it holds. */
export interface PathRecord {
  readonly href: string | undefined;
  readonly fits: readonly LensId[];
  /** What a path can start with; none for a record nobody can start with. */
  readonly start: Start | undefined;
}

/** The grid's cards in the order shown: a record two sections list lights twice, so it counts twice. */
function pathRecords(input: VariantRenderInput, shown: readonly Section[]): PathRecord[] {
  const cardOf = (
    section: Section,
    collection: string,
    record: {
      readonly id: string;
      readonly title?: string | undefined;
      readonly lang?: string | undefined;
    },
    fits: readonly Fit[],
    readable = true,
  ): PathRecord => {
    const { id, title, lang = section.lang } = record;
    const href = anchorSection(record, input) ? `#${input.ids.prefix}${id}` : undefined;
    return {
      href,
      fits: fits.map(({ lens }) => lens),
      start:
        readable && present(title) && href !== undefined
          ? { title, href, lang, at: [collection, id] }
          : undefined,
    };
  };
  return shown.flatMap((section) => {
    if (section.kind === 'works')
      return worksOf(section, input).map((work) =>
        cardOf(section, 'works', work, workFits(work, input)),
      );
    if (section.kind === 'evidence')
      return evidenceOf(section, input).map((entry) =>
        cardOf(section, 'evidence', entry, evidenceFits(entry), READABLE.has(entry.type)),
      );
    if (section.kind === 'chronology')
      return chronologyOf(section, input).map((entry) =>
        cardOf(section, 'chronology', entry, chronologyFits(entry, input)),
      );
    return [];
  });
}

/** How many of the cards fit a reason. */
export const litBy = (records: readonly PathRecord[], lens: LensId): number =>
  records.filter(({ fits }) => fits.includes(lens)).length;

/** The fewest cards a reason lights: under this it isn't a path. */
const PATH = 3;

/** What the page asks, and what can answer it. */
export interface Asked {
  /** The home page's sections in its order, but those the closing block shows. */
  readonly shown: readonly Section[];
  readonly records: readonly PathRecord[];
  /** The reasons enough records fit. */
  readonly reasons: readonly LensReason[];
  /** Whether the page asks: one reason is no choice, so with fewer than two the grid stays unlit. */
  readonly asks: boolean;
}

export function askedOf(input: VariantRenderInput, closing: ReadonlySet<string>): Asked {
  const shown = input.portfolio.sections.filter(
    (section) => !closing.has(section.id) && sectionRenders(section, input),
  );
  const records = pathRecords(input, shown);
  const reasons = LENSES.filter(({ id }) => litBy(records, id) >= PATH);
  return { shown, records, reasons, asks: reasons.length > 1 };
}

/**
 * The first thing to read on a path: a work, a chronology entry, a talk or a
 * paper, or where the path lights none, the first band it lights, such as the
 * services that book a talk. None where it lights only figures, clients and
 * testimonials.
 */
export function startOf(
  lens: LensId,
  records: readonly PathRecord[],
  bands: readonly (Start & { readonly fits: readonly LensId[] })[],
): Start | undefined {
  return (
    records.find(({ fits, start }) => start !== undefined && fits.includes(lens))?.start ??
    bands.find(({ fits }) => fits.includes(lens))
  );
}

/** The work the opening shows, and why it lights for a hire, as its card in the grid says it. */
export interface Lead {
  readonly work: RoutedWork;
  readonly why: string;
}

/** The owner's signature work, or the first of the featured ones, that has a page of its own. */
export function leadOf(input: VariantRenderInput): Lead | undefined {
  const { works, featured } = input.portfolio;
  const work = [
    works.find((each) => isSignature(each, input)),
    ...featured.map((id) => works.find((each) => each.id === id)),
  ].find((each): each is RoutedWork => each !== undefined && isRoutedWork(each));
  const why = work && workFits(work, input)[0]?.why;
  return work && why !== undefined ? { work, why } : undefined;
}
