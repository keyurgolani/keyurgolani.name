import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contentFragment,
  contentRoute,
  drawerEntries,
  entryOf,
  findFields,
  rowFor,
  type DrawerEntry,
} from './drawer';
import { contentShape } from '~/server/content-shape';
import { fieldGroups } from './fields';
import { itemFields } from './list-rows';
import type { FindingView, PlacedFinding } from './findings';

// The Content drawer's model (Studio v1.1, §5.4.1): You, Works, then each section in page order,
// each with one line of what a visitor reads first, its most-used fields first, its findings,
// and a fragment of the URL.

/** A portfolio shaped like the owner's: 13 works and 14 sections of their kinds. */
function ownerShaped() {
  const works = Array.from({ length: 13 }, (_, at) => ({
    id: `work-${at + 1}`,
    title: `Work number ${at + 1}`,
    medium: 'software',
    summary: `What work ${at + 1} did.`,
  }));
  const sections = [
    { id: 'top', kind: 'hero', greeting: 'Hi', tagline: 'I build calm software.' },
    { id: 'at-a-glance', kind: 'evidence', title: 'At a glance', items: ['e1'] },
    { id: 'selected-work', kind: 'works', title: 'Selected work', items: ['work-1'] },
    {
      id: 'about',
      kind: 'lede',
      title: 'About',
      body: 'A first line that a visitor reads, and goes on for a good while past eighty characters.\nA second line.',
    },
    {
      id: 'built',
      kind: 'works',
      title: 'Built in the open',
      subtitle: 'Side projects',
      items: ['work-2'],
    },
    { id: 'now', kind: 'now', title: 'Now', asOf: '2026-11', body: 'Writing Studio v1.1.' },
    { id: 'experience', kind: 'chronology', title: 'Experience' },
    { id: 'education', kind: 'chronology', title: 'Education' },
    { id: 'recognition', kind: 'evidence', title: 'Recognition', items: ['e1'] },
    { id: 'skills', kind: 'practice', title: 'Skills', part: 'skills' },
    { id: 'elsewhere', kind: 'evidence', title: 'Elsewhere', items: ['e1'] },
    { id: 'on-github', kind: 'github', title: 'On GitHub', username: 'rowan' },
    { id: 'off-the-page', kind: 'fun-facts', title: 'Off the page', items: ['Bakes bread'] },
    { id: 'contact', kind: 'contact' },
  ];
  return {
    schemaVersion: 3,
    locale: 'en',
    direction: 'ltr',
    identity: { name: 'Rowan Test', tagline: 'Draws calm maps.', pronouns: 'they/them' },
    meta: { title: 'Rowan Test', description: 'A portfolio.' },
    works,
    sections,
  };
}

const names = (entries: readonly DrawerEntry[]) => entries.map(({ name }) => name);

/** A placed finding on `group`, as placeFindings() makes one. */
const placed = (group: string, field: string | null = null): PlacedFinding => ({
  view: { finding: { severity: 'blocks-publish' } } as unknown as FindingView,
  group,
  field,
  stale: false,
});

test('the drawer lists You, Works, Evidence, Chronology, then every section in page order', () => {
  const data = ownerShaped();
  const entries = drawerEntries(fieldGroups(data), [], data);
  assert.deepEqual(names(entries), [
    'You',
    'Works',
    'Evidence',
    'Chronology',
    'Hero',
    'At a glance',
    'Selected work',
    'About',
    'Built in the open',
    'Now',
    'Experience',
    'Education',
    'Recognition',
    'Skills',
    'Elsewhere',
    'On GitHub',
    'Off the page',
    'Contact',
  ]);
  const you = entries[0]!;
  assert.deepEqual(
    you.groups.map(({ key }) => key),
    ['document', 'identity', 'meta'],
  );
  assert.equal(you.anchor, null);
  const works = entries[1]!;
  assert.deepEqual(works.groups, [], 'its works are a list (Task 6)');
  assert.equal(works.anchor, 'work');
  assert.equal(entries[4]!.anchor, 'top');
  assert.deepEqual(
    entries[4]!.groups.map(({ key }) => key),
    ['section:top'],
  );
});

test('every record has a home: one no section names is reached, found and placed in Evidence or Chronology', () => {
  const data = {
    ...ownerShaped(),
    evidence: [
      { id: 'e1', type: 'award', title: 'A prize' },
      // As the owner's two private testimonials: named by no section.
      {
        id: 'quiet',
        type: 'testimonial',
        visibility: 'private',
        statement: 'Eager to learn, and VP of Threat material.',
      },
    ],
    chronology: [{ id: 'job', kind: 'role', title: 'First job', period: { start: '2020' } }],
  };
  const entries = drawerEntries(fieldGroups(data), [], data);
  const evidence = entries.find(({ key }) => key === 'evidence')!;
  assert.deepEqual(evidence.lists, [{ pointer: '/evidence', label: 'Evidence' }]);
  assert.equal(evidence.summary, 'A prize, Eager to learn, and VP of Threat material.');
  // A record a section names stays that section's row; one none names is its own entry's.
  assert.equal(rowFor(entries, '/evidence/0/title', data)?.entry, 'section:at-a-glance');
  assert.deepEqual(rowFor(entries, '/evidence/1/statement', data), {
    entry: 'evidence',
    row: '/evidence/1',
    rows: ['/evidence/1'],
  });
  // Find a field reaches it, and finds the named one once, in its section.
  const items = itemFields(entries, contentShape(), data);
  const found = findFields(entries, 'VP of Threat', items);
  assert.deepEqual(
    found.map(({ entry, pointer }) => [entry, pointer]),
    [['evidence', '/evidence/1/statement']],
  );
  const prize = findFields(entries, 'prize', items).filter(
    ({ pointer }) => pointer === '/evidence/0/title',
  );
  assert.deepEqual(
    prize.map(({ entry }) => entry),
    ['section:at-a-glance'],
  );
});

test('a summary is one line of what a visitor reads first', () => {
  const entries = drawerEntries(fieldGroups(ownerShaped()), [], ownerShaped());
  const summary = (name: string) => entries.find((each) => each.name === name)!.summary;
  assert.equal(summary('You'), 'Rowan Test');
  assert.equal(summary('Hero'), 'I build calm software.');
  const about = summary('About');
  assert.ok(about.length <= 80, about);
  assert.ok(about.startsWith('A first line that a visitor reads'), about);
  assert.ok(about.endsWith('…'), about);
  assert.ok(!about.includes('\n'));
  assert.equal(summary('Built in the open'), 'Side projects');
  assert.equal(summary('Now'), 'Writing Studio v1.1.');
  // A section that lists says its first items (the Phase 2 review's M9); one with nothing says what it is.
  assert.equal(summary('Selected work'), 'Work number 1');
  assert.equal(summary('Off the page'), 'Bakes bread');
  assert.equal(summary('Contact'), 'Contact');
  assert.match(summary('Works'), /^Work number 1, Work number 2, Work number 3…$/);
});

test('most-used fields come first, the rest are More fields', () => {
  // StructuredFields draws a group's primary fields first, the rest under More fields.
  const split = (key: string) => {
    const group = fieldGroups(ownerShaped()).find((each) => each.key === key)!;
    return {
      first: group.fields.filter(({ spec }) => spec.primary).map(({ spec }) => spec.label),
      more: group.fields.filter(({ spec }) => !spec.primary).map(({ spec }) => spec.label),
    };
  };
  assert.deepEqual(split('identity'), {
    first: ['Name', 'Tagline'],
    more: ['Pronouns', 'Location', 'Email'],
  });
  assert.deepEqual(split('section:top').first, [
    'Title',
    'Subtitle',
    'Greeting',
    'Name',
    'Tagline',
    'Subtagline',
  ]);
  assert.deepEqual(split('document').first, []);
});

test("a finding counts on the entry that holds its group, and a work's on Works too", () => {
  const groups = fieldGroups(ownerShaped());
  const entries = drawerEntries(
    groups,
    [
      placed('/identity', '/identity/name'),
      placed(''),
      placed('/works/4'),
      placed('/sections/3', '/sections/3/body'),
    ],
    ownerShaped(),
  );
  const count = (name: string) => entries.find((each) => each.name === name)!.findings.length;
  assert.equal(count('You'), 2);
  assert.equal(count('Works'), 1);
  assert.equal(count('About'), 1);
  assert.equal(count('Hero'), 0);
});

test('entries are keyed by id, else by place, and duplicate titles stay distinct', () => {
  const data = ownerShaped();
  data.sections.push({
    kind: 'lede',
    title: 'About',
    body: 'No id here.',
  } as (typeof data.sections)[number]);
  const entries = drawerEntries(fieldGroups(data), [], data);
  const abouts = entries.filter(({ name }) => name === 'About');
  assert.equal(abouts.length, 2);
  assert.deepEqual(
    abouts.map(({ key }) => key),
    ['section:about', 'section#14'],
  );
  assert.equal(abouts[1]!.anchor, null);
  assert.equal(new Set(entries.map(({ key }) => key)).size, entries.length);
});

test("routes and fragments round-trip, an encoded key included, and a name Content doesn't know is null", () => {
  assert.deepEqual(contentRoute('#content'), { kind: 'list' });
  assert.deepEqual(contentRoute('content'), { kind: 'list' });
  assert.deepEqual(contentRoute('#content/section%3Aabout'), {
    kind: 'entry',
    key: 'section:about',
  });
  assert.deepEqual(contentRoute('#content/section%2314'), { kind: 'entry', key: 'section#14' });
  assert.deepEqual(contentRoute('#content/file'), { kind: 'file' });
  assert.equal(contentRoute('#look'), null);
  assert.equal(contentRoute(''), null);
  for (const route of [
    { kind: 'list' },
    { kind: 'file' },
    { kind: 'entry', key: 'section:about' },
    { kind: 'entry', key: 'section#14' },
    { kind: 'entry', key: 'you' },
  ] as const) {
    assert.deepEqual(contentRoute(`#${contentFragment(route)}`), route);
  }
  assert.equal(contentFragment({ kind: 'entry', key: 'section:about' }), 'content/section%3Aabout');
});

test('Find a field matches labels and values, across entries, words in any order', () => {
  const entries = drawerEntries(fieldGroups(ownerShaped()), [], ownerShaped());
  const taglines = findFields(entries, 'tagline');
  assert.deepEqual(
    taglines.map(({ label, place }) => `${place} · ${label}`),
    ['You · Tagline', 'Hero · Tagline'],
  );
  assert.deepEqual(
    findFields(entries, 'calm build').map(({ pointer }) => pointer),
    ['/sections/0/tagline'],
  );
  assert.deepEqual(findFields(entries, '   '), []);
  assert.deepEqual(findFields(entries, 'no such words anywhere'), []);
});

test('each entry holds the lists it shows and the record fields with them, as §5.4.5 places them', () => {
  const data = ownerShaped();
  const entries = drawerEntries(fieldGroups(data), [], data);
  const lists = (name: string) =>
    entries.find((each) => each.name === name)!.lists.map(({ pointer }) => pointer);
  assert.deepEqual(lists('You'), ['/links']);
  assert.deepEqual(lists('Works'), ['/works', '/signature', '/featured', '/archive']);
  assert.deepEqual(lists('Hero'), ['/sections/0/ctas']);
  // The first evidence section holds the proof strip too.
  assert.deepEqual(lists('At a glance'), ['/sections/1/items', '/proof']);
  assert.deepEqual(lists('Recognition'), ['/sections/8/items']);
  assert.deepEqual(lists('Selected work'), ['/sections/2/items']);
  // A chronology section with no items of its own shows every entry.
  assert.deepEqual(lists('Experience'), ['/chronology']);
  assert.deepEqual(lists('Skills'), ['/practice/skills']);
  assert.deepEqual(lists('On GitHub'), ['/sections/11/featuredRepos', '/sections/11/excludeRepos']);
  assert.deepEqual(lists('Off the page'), ['/sections/12/items']);
  assert.deepEqual(lists('Contact'), ['/contact/message', '/contact/links']);
  // Labels in the owner's words.
  const you = entries.find((each) => each.name === 'You')!;
  assert.equal(you.lists[0]!.label, 'Links');
  // With no evidence section, the proof strip is Works'.
  const none = { ...data, sections: data.sections.filter(({ kind }) => kind !== 'evidence') };
  const without = drawerEntries(fieldGroups(none), [], none);
  assert.deepEqual(
    without.find((each) => each.name === 'Works')!.lists.map(({ pointer }) => pointer),
    ['/works', '/signature', '/featured', '/archive', '/proof'],
  );
});

/** A placed finding at `pointer` in the portfolio, on the document's group as placeFindings puts one. */
const placedAt = (pointer: string): PlacedFinding => ({
  view: {
    finding: { severity: 'blocks-publish', document: 'portfolio', pointer },
    at: { group: 'document', field: null },
  } as unknown as FindingView,
  group: '',
  field: null,
  stale: false,
});

test('a finding inside a list item marks that row, and a nested one the row nested deepest', () => {
  const data = {
    ...ownerShaped(),
    links: [{ url: 'https://example.com' }],
    featured: ['work-2'],
    evidence: [{ id: 'e1', type: 'award', title: 'A prize', links: [{ url: 'x' }] }],
  };
  const entries = drawerEntries(fieldGroups(data), [], data);
  assert.deepEqual(rowFor(entries, '/links/0/url', data), {
    entry: 'you',
    row: '/links/0',
    rows: ['/links/0'],
  });
  assert.deepEqual(rowFor(entries, '/featured/0', data), {
    entry: 'works',
    row: '/featured/0',
    rows: ['/featured/0'],
  });
  // A line in a work's highlights: the work's row, then the line's.
  assert.deepEqual(rowFor(entries, '/works/1/highlights/2', data), {
    entry: 'works',
    row: '/works/1/highlights/2',
    rows: ['/works/1', '/works/1/highlights/2'],
  });
  // A work a section names is still Works' row: its home comes first.
  assert.equal(rowFor(entries, '/works/0/title', data)?.entry, 'works');
  // A record a section names: its row there, then the rows inside the record.
  assert.deepEqual(rowFor(entries, '/evidence/0/links/0/url', data), {
    entry: 'section:at-a-glance',
    row: '/evidence/0/links/0',
    rows: ['/sections/1/items/0', '/evidence/0/links/0'],
  });
  // A section's own field is in no row.
  assert.equal(rowFor(entries, '/sections/3/body', data), null);
  // Findings count on the entry whose row holds them: Featured's on Works, not You.
  const placed = drawerEntries(
    fieldGroups(data),
    [placedAt('/featured/0'), placedAt('/evidence/0/title')],
    data,
  );
  const count = (name: string) => placed.find((each) => each.name === name)!.findings.length;
  assert.equal(count('You'), 0);
  assert.equal(count('Works'), 1);
  assert.equal(count('At a glance'), 1);
});

test('entryOf: the entry a pointer is in, by the group or the list that holds it, the deepest (Studio v1.1, §5.4.2)', () => {
  const data = ownerShaped();
  const entries = drawerEntries(fieldGroups(data), [], data);
  assert.equal(entryOf(entries, '/identity/name'), 'you');
  assert.equal(entryOf(entries, '/locale'), 'you');
  assert.equal(entryOf(entries, '/links/0/label'), 'you');
  assert.equal(entryOf(entries, '/works/2/title'), 'works');
  assert.equal(entryOf(entries, '/sections/2/items/0'), 'section:selected-work');
  assert.equal(entryOf(entries, '/sections/3/body'), 'section:about');
  assert.equal(entryOf(entries, '/nowhere/0'), null);
});
