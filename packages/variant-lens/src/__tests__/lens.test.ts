import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChronologyEntry, Evidence, Portfolio, Work } from '@portfolio/schema';
import type { VariantRenderInput } from '@portfolio/variant-contract';
import {
  askedOf,
  bandFits,
  chronologyFits,
  evidenceFits,
  leadOf,
  litBy,
  startOf,
  studyWhy,
  workFits,
  type Fit,
  type LensId,
} from '../lens';
import { inputOf, pairOf } from './harness.test';

// The lens: which reasons are offered, which records fit each, and where a
// path starts.

const said = (fits: readonly Fit[]) => fits.map(({ lens, why }) => `${lens}: ${why}`);

/** A portfolio of the records given, one section a kind. */
function inputWith(records: {
  readonly works?: readonly Partial<Work>[];
  readonly evidence?: readonly Partial<Evidence>[];
  readonly chronology?: readonly Partial<ChronologyEntry>[];
  readonly also?: (portfolio: Portfolio) => void;
}): VariantRenderInput {
  return inputOf(
    pairOf('identity-only', (portfolio) => {
      const { works = [], evidence = [], chronology = [], also } = records;
      const ids = (list: readonly { id: string }[]) => list.map(({ id }) => id);
      portfolio.works = works.map(
        (work, at) =>
          ({ id: `work-${at}`, title: `Work ${at}`, medium: 'object', ...work }) as Work,
      );
      portfolio.evidence = evidence.map(
        (entry, at) => ({ id: `proof-${at}`, title: `Proof ${at}`, ...entry }) as Evidence,
      );
      portfolio.chronology = chronology.map(
        (entry, at) =>
          ({
            id: `entry-${at}`,
            title: `Entry ${at}`,
            period: { start: '2020' },
            ...entry,
          }) as ChronologyEntry,
      );
      portfolio.sections = [
        ...(works.length > 0
          ? [{ id: 'the-work', kind: 'works' as const, items: ids(portfolio.works) }]
          : []),
        ...(evidence.length > 0
          ? [{ id: 'the-proof', kind: 'evidence' as const, items: ids(portfolio.evidence) }]
          : []),
        ...(chronology.length > 0
          ? [{ id: 'the-record', kind: 'chronology' as const, items: ids(portfolio.chronology) }]
          : []),
      ];
      also?.(portfolio);
    }),
  );
}

const asked = (input: VariantRenderInput) => askedOf(input, new Set());
const offered = (input: VariantRenderInput): LensId[] => asked(input).reasons.map(({ id }) => id);
const three = <T>(record: T): T[] => [record, record, record];

test("a work fits a hire by the owner's curation, and a talk or a read by its medium", () => {
  const caseStudy = { challenge: 'Hard.' };
  const input = inputWith({
    works: [
      { medium: 'object', caseStudy, slug: 'one' },
      { medium: 'writing', readingTimeMinutes: 7 },
      { medium: 'writing' },
      { medium: 'audio-video' },
      { medium: 'research', caseStudy, slug: 'five' },
      { medium: 'interface' },
    ],
    also: (portfolio) => {
      portfolio.signature = 'work-0';
      portfolio.featured = ['work-1'];
    },
  });
  assert.deepEqual(
    input.portfolio.works.map((work) => said(workFits(work, input))),
    [
      ['hire: The signature work', 'read: A case study'],
      ['hire: Featured work', 'read: A 7-minute read'],
      ['read: Writing'],
      ['talk: To hear or watch', 'read: To hear or watch'],
      ['hire: Has a case study', 'read: Research'],
      [],
    ],
  );
});

test('on its own page a work says why it lights, but never only that it has one', () => {
  const page = { slug: 'its-page', caseStudy: { challenge: 'Hard.' } };
  const why = (work: Partial<Work>, also?: (portfolio: Portfolio) => void) => {
    const input = inputWith({ works: [{ ...page, ...work }], ...(also ? { also } : {}) });
    const [record] = input.portfolio.works;
    return [workFits(record!, input).length, studyWhy(record!, input)];
  };
  // A plain work fits a hire and a read in the grid, both for its page alone.
  assert.deepEqual(why({ medium: 'software' }), [2, undefined]);
  assert.deepEqual(why({ medium: 'research' }), [2, 'Research']);
  assert.deepEqual(
    why({ medium: 'software' }, (portfolio) => {
      portfolio.featured = ['work-0'];
    }),
    [2, 'Featured work'],
  );
});

test('a reading time takes the article its number is read with', () => {
  const read = (readingTimeMinutes: number) => {
    const input = inputWith({ works: [{ medium: 'writing', readingTimeMinutes }] });
    return workFits(input.portfolio.works[0]!, input)[0]!.why.split(' ')[0];
  };
  for (const minutes of [8, 11, 18, 80, 85, 89]) assert.equal(read(minutes), 'An', `${minutes}`);
  for (const minutes of [1, 7, 10, 12, 28, 48, 79, 90, 110, 118, 180])
    assert.equal(read(minutes), 'A', `${minutes}`);
});

test('evidence fits by its type, and a section by the part of the practice it shows', () => {
  assert.deepEqual(said(evidenceFits({ type: 'metric' })), ['hire: A figure']);
  assert.deepEqual(said(evidenceFits({ type: 'talk' })), ['talk: A talk given', 'read: A talk']);
  assert.deepEqual(said(evidenceFits({ type: 'publication' })), ['read: A publication']);
  assert.deepEqual(evidenceFits({ type: 'repository' }), []);
  const part = (part: 'thesis' | 'skills' | 'tools' | 'services') =>
    bandFits({ id: 'practice', kind: 'practice', part });
  assert.deepEqual(
    [part('services'), part('skills'), part('tools'), part('thesis')],
    [['talk'], ['hire'], ['hire'], []],
  );
});

test('only the two latest roles fit a hire, and studies only where there is no role', () => {
  const study = { kind: 'study' as const, period: { start: '2024' } };
  const fits = (chronology: Partial<ChronologyEntry>[]) => {
    const input = inputWith({ chronology });
    return input.portfolio.chronology.map((entry) => said(chronologyFits(entry, input)));
  };
  assert.deepEqual(
    fits([
      { kind: 'role', period: { start: '2015', end: '2018' } },
      { kind: 'role', period: { start: '2018-02', end: '2021' } },
      { kind: 'role', period: { start: '2021' } },
      study,
    ]),
    [[], ['hire: A recent role'], ['hire: A current role'], []],
  );
  // A role that still runs comes before any that ended, however long ago it began.
  assert.deepEqual(
    fits([
      { kind: 'role', period: { start: '2019', end: '2022' } },
      { kind: 'role', period: { start: '2022', end: '2024' } },
      { kind: 'role', period: { start: '2012' } },
    ]),
    [[], ['hire: A recent role'], ['hire: A current role']],
  );
  // Dates count as dates, whichever way they're written, and an end may say it hasn't come.
  assert.deepEqual(
    fits([
      { kind: 'role', period: { start: 'September 2011', end: '2014' } },
      { kind: 'role', period: { start: '2020-03', end: '2023' } },
      { kind: 'role', period: { start: 'April 2016', end: 'Present' } },
    ]),
    [[], ['hire: A recent role'], ['hire: A current role']],
  );
  assert.deepEqual(fits([study, { kind: 'event' }, { kind: 'project' }]), [
    ['hire: A recent study'],
    ['talk: An event'],
    ['read: A project'],
  ]);
});

test('every reason a card gives stands on its rim: 18 letters at most', () => {
  for (const name of ['sample', 'complete', 'academic', 'writing', 'design']) {
    const input = inputOf(pairOf(name));
    const { works, evidence, chronology } = input.portfolio;
    for (const { why } of [
      ...works.flatMap((work) => workFits(work, input)),
      ...evidence.flatMap(evidenceFits),
      ...chronology.flatMap((entry) => chronologyFits(entry, input)),
    ])
      assert.ok(why.length <= 18, `${name}: ${why}`);
  }
});

test('a reason is offered from three cards up, and one reason alone asks nothing', () => {
  const talk = { type: 'talk' as const };
  const metric = { type: 'metric' as const };
  assert.deepEqual(offered(inputWith({ evidence: [talk, talk, metric, metric] })), []);
  // Three talks are a path to book one and a path to read.
  const talks = inputWith({ evidence: three(talk) });
  assert.deepEqual(offered(talks), ['talk', 'read']);
  assert.equal(asked(talks).asks, true);
  // Three figures light one path, which is no choice.
  const figures = inputWith({ evidence: three(metric) });
  assert.deepEqual(offered(figures), ['hire']);
  assert.equal(asked(figures).asks, false);
  assert.deepEqual(offered(inputWith({ evidence: [...three(metric), ...three(talk)] })), [
    'hire',
    'talk',
    'read',
  ]);
});

test('the counts are of the cards shown: a record two sections list counts twice', () => {
  const input = inputWith({
    evidence: [{ type: 'talk' }, { type: 'talk' }],
    also: (portfolio) => {
      portfolio.sections!.push({
        id: 'again',
        kind: 'evidence',
        title: 'Again',
        items: ['proof-1'],
      });
    },
  });
  const { records, reasons } = asked(input);
  assert.equal(records.length, 3);
  assert.equal(litBy(records, 'talk'), 3);
  assert.deepEqual(
    reasons.map(({ id }) => id),
    ['talk', 'read'],
  );
});

test('a path starts at the first thing on it to read, else at a band it lights, else nowhere', () => {
  const services = {
    title: 'Services',
    href: '#services',
    at: ['sections', 'services'] as const,
    fits: ['talk'] as const,
  };
  const { records } = asked(
    inputWith({
      evidence: [
        { type: 'metric' },
        { type: 'testimonial', statement: 'Good.', source: { name: 'A' } },
        { type: 'award' },
      ],
    }),
  );
  // Nobody can start with a figure or another person's words.
  assert.deepEqual(startOf('hire', records, [services]), {
    title: 'Proof 2',
    href: '#proof-2',
    lang: undefined,
    at: ['evidence', 'proof-2'],
  });
  assert.equal(startOf('talk', records, [services])?.title, 'Services');
  assert.equal(startOf('talk', records, []), undefined);
});

test('the opening leads with the signature work, else the first featured one, that has a page', () => {
  const page = (slug: string) => ({ slug, caseStudy: { challenge: 'Hard.' } });
  const lead = (signature: string | undefined, featured: string[]) =>
    leadOf(
      inputWith({
        works: [{}, page('second'), page('third')],
        also: (portfolio) => {
          if (signature) portfolio.signature = signature;
          portfolio.featured = featured;
        },
      }),
    );
  assert.deepEqual(
    [
      lead('work-1', ['work-2']),
      lead('work-0', ['work-0', 'work-2']),
      lead(undefined, ['work-0']),
    ].map((each) => each && `${each.work.id}: ${each.why}`),
    ['work-1: The signature work', 'work-2: Featured work', undefined],
  );
});
