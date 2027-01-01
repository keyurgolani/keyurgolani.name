/*
 * How a run's cards sit in the grid's twelve columns. The server measures each
 * record in lines, near enough, and picks the rows, in order, that take the
 * least room with the least of it blank. On a wide window: two halves, three
 * thirds, four quarters, a half beside two quarters, or a half two rows tall
 * beside quarters, halves or both. On a middle one, a tablet on its side or a
 * small laptop: halves, thirds, or a half two or three rows tall beside
 * halves. On either, a record with a list that no neighbour matches takes the
 * page's width, its list beside what it is. A narrower window lays the cards
 * out itself.
 */

/** A record as the rows weigh it. */
export interface Weighed {
  readonly title: number;
  /** Every other letter its card shows. */
  readonly letters: number;
  /** The letters of those in its list, where it has one list. */
  readonly listed: number;
  /** The list items its card shows, each of which starts a line. */
  readonly items: number;
  /** How many records it cites, each under a rule or a gap of its own. */
  readonly cited: number;
  /** Whether a word of it needs half the grid. */
  readonly long: boolean;
}

/** Where a card sits: how many of the twelve columns, and how many rows. */
export interface Place {
  readonly span: 3 | 4 | 6 | 12;
  readonly rows: 1 | 2 | 3;
}

type Span = Exclude<Place['span'], 12>;

/** The letters a line holds at each width, in a card's title and in its text. */
interface Lines {
  readonly title: Readonly<Record<Span, number>>;
  readonly text: Readonly<Record<Span, number>>;
}

const WIDE: Lines = { title: { 3: 18, 4: 26, 6: 30 }, text: { 3: 26, 4: 38, 6: 58 } };
const MIDDLE: Lines = { title: { 3: 14, 4: 20, 6: 28 }, text: { 3: 20, 4: 29, 6: 46 } };

/** The most lines a quarter or a third holds before it reads as a strip. */
const TALL = 16;

/** A card's height in lines, its padding included. */
const heightOf = (record: Weighed, span: Span, lines: Lines): number =>
  3 +
  1.3 * Math.ceil(record.title / lines.title[span]) +
  Math.ceil(record.letters / lines.text[span]) +
  record.items / 2 +
  1.5 * record.cited;

/** The height of a card the page's width: the taller of its halves, what the record is and its list beside it. */
const fullHeightOf = (record: Weighed, lines: Lines): number =>
  Math.max(
    heightOf({ ...record, letters: record.letters - record.listed, items: 0 }, 6, lines),
    2 + Math.ceil(record.listed / lines.text[6]) + record.items / 2,
  );

/** The fewest list items that fill a card's second half. */
const LIST = 3;

/** One way to fill a stretch of the grid with the next few records. */
interface Shape {
  readonly places: readonly (Place & { readonly span: Span })[];
  /** Its cards' heights, to the stretch's own. */
  readonly height: (heights: readonly number[]) => number;
}

const one = (...spans: Span[]): Shape => ({
  places: spans.map((span) => ({ span, rows: 1 })),
  height: (heights) => Math.max(...heights),
});

/** A half as many rows tall as the halves beside it. */
const beside = (rows: 2 | 3): Shape => ({
  places: [
    { span: 6, rows },
    ...Array.from({ length: rows }, () => ({ span: 6, rows: 1 }) as const),
  ],
  height: ([tall = 0, ...rest]) =>
    Math.max(
      tall,
      rest.reduce((sum, each) => sum + each, 0),
    ),
});

const SHAPES: readonly Shape[] = [
  one(6, 6),
  one(4, 4, 4),
  one(3, 3, 3, 3),
  one(6, 3, 3),
  one(3, 3, 6),
  {
    places: [
      { span: 6, rows: 2 },
      { span: 3, rows: 1 },
      { span: 3, rows: 1 },
      { span: 3, rows: 1 },
      { span: 3, rows: 1 },
    ],
    height: ([wide = 0, a = 0, b = 0, c = 0, d = 0]) =>
      Math.max(wide, Math.max(a, b) + Math.max(c, d)),
  },
  {
    places: [
      { span: 6, rows: 2 },
      { span: 3, rows: 1 },
      { span: 3, rows: 1 },
      { span: 6, rows: 1 },
    ],
    height: ([wide = 0, a = 0, b = 0, c = 0]) => Math.max(wide, Math.max(a, b) + c),
  },
  {
    places: [
      { span: 6, rows: 2 },
      { span: 6, rows: 1 },
      { span: 3, rows: 1 },
      { span: 3, rows: 1 },
    ],
    height: ([wide = 0, a = 0, b = 0, c = 0]) => Math.max(wide, a + Math.max(b, c)),
  },
  beside(2),
  one(6),
];

const MIDDLE_SHAPES: readonly Shape[] = [one(6, 6), one(4, 4, 4), beside(2), beside(3), one(6)];

interface Plan {
  readonly cost: number;
  readonly places: readonly Place[];
}

/** Each record's place, in order, on a wide window or a middle one. */
export function placesOf(
  records: readonly Weighed[],
  window: 'wide' | 'middle' = 'wide',
): readonly Place[] {
  const [lines, shapes] = window === 'wide' ? [WIDE, SHAPES] : [MIDDLE, MIDDLE_SHAPES];
  // The best plan from each record on, from the last back to the first.
  const best: Plan[] = [];
  best[records.length] = { cost: 0, places: [] };
  for (let from = records.length - 1; from >= 0; from -= 1) {
    const record = records[from]!;
    // A record alone in its run has a place of its own.
    if (record.items >= LIST && record.listed > 0 && records.length > 1) {
      const rest = best[from + 1]!;
      best[from] = {
        cost: 12 * fullHeightOf(record, lines) + rest.cost,
        places: [{ span: 12, rows: 1 }, ...rest.places],
      };
    }
    for (const { places, height } of shapes) {
      const rest = best[from + places.length];
      if (rest === undefined) continue;
      const heights = places.map(({ span }, index) =>
        heightOf(records[from + index]!, span, lines),
      );
      const tall = height(heights);
      const inked = places.reduce((sum, { span }, index) => sum + span * heights[index]!, 0);
      const strips = places.reduce((sum, { span }, index) => {
        if (span === 6) return sum;
        return sum + (records[from + index]!.long ? 1000 : 4 * Math.max(0, heights[index]! - TALL));
      }, 0);
      const cost = 12 * tall + 0.8 * (12 * tall - inked) + 3 * strips + rest.cost;
      if (cost < (best[from]?.cost ?? Number.POSITIVE_INFINITY))
        best[from] = { cost, places: [...places, ...rest.places] };
    }
  }
  return best[0]!.places;
}
