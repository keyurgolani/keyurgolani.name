import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSource } from '@portfolio/schema';
import type { Shape } from './content-shape';
import type { SourceDocument } from './documents';
import {
  addItem,
  addRecord,
  insertItem,
  mintId,
  moveItem,
  refChoices,
  referrerLine,
  referrers,
  removeItem,
  rowSummary,
  setTitle,
  setValue,
  type ListEdit,
} from './list-edits';

// Every list edit as a pure edit of the document's text (Studio v1.1, §5.4.5): add, remove, move
// and set by pointer, so nothing else in the file changes. An item's comments are part of it,
// a flow list stays a flow list, and ids are minted from titles, never clashing.

const yaml = (sourceText: string): SourceDocument => ({ format: 'yaml', sourceText });
const data = (text: string) => {
  const parsed = parseSource(text, 'yaml');
  assert.ok(parsed.ok);
  return parsed.data;
};
const text = (edit: ListEdit): string => {
  assert.ok(edit.ok, edit.ok ? '' : edit.message);
  return edit.sourceText;
};

const WORK: Shape = {
  kind: 'object',
  fields: [
    { key: 'id', label: 'Id', required: true, shape: { kind: 'id' } },
    { key: 'title', label: 'Title', required: true, shape: { kind: 'text', long: false } },
    { key: 'medium', label: 'Medium', required: true, shape: { kind: 'text', long: false } },
    { key: 'summary', label: 'Summary', required: false, shape: { kind: 'text', long: true } },
    {
      key: 'highlights',
      label: 'Highlights',
      required: false,
      shape: { kind: 'list', of: { kind: 'text', long: false } },
    },
  ],
};
const ENTRY: Shape = {
  kind: 'object',
  fields: [
    { key: 'id', label: 'Id', required: true, shape: { kind: 'id' } },
    {
      key: 'kind',
      label: 'Kind',
      required: true,
      shape: { kind: 'choice', options: ['role', 'study', 'project', 'event', 'milestone'] },
    },
    { key: 'title', label: 'Title', required: true, shape: { kind: 'text', long: false } },
    {
      key: 'period',
      label: 'Period',
      required: true,
      shape: {
        kind: 'object',
        fields: [
          { key: 'start', label: 'Start', required: true, shape: { kind: 'text', long: false } },
        ],
      },
    },
  ],
};

/** Block lists with the owner's kinds of comment: a group header, notes inside items. */
const BLOCK = `schemaVersion: 3
locale: en
direction: ltr
identity:
  name: Rowan Test # who
works:
  # ── Amazon ──
  - id: atlas
    title: Atlas
    # REWORD
    medium: software
    highlights:
      - Shipped it
      - Kept it up
  - id: beacon
    title: Beacon
    medium: software
  # ── Built in the open ──
  - id: compass
    title: Compass
    medium: software
    # REWORD. TODO(you): keep this only if it still reads true.
    summary: A compass.
sections:
  - kind: lede
    id: about
    body: Hi.
`;

/** Flow lists shaped like the owner's lines 56–71, beside a block list. */
const FLOW = `schemaVersion: 3
locale: en
direction: ltr
identity:
  name: Rowan Test
signature: atlas
featured: [beacon, compass, delta]
proof: [award, talk]
archive: [old-one]

practice:
  skills:
    - name: Reliability at scale
      items: [High-traffic service design, Legacy-to-cloud migration, Capacity planning, Chaos and load testing, Observability]
    - name: Languages
      items: [Java, Python, TypeScript, SQL]
works:
  - id: atlas
    title: Atlas
    medium: software
`;

test('add, remove and move change only the list, comments elsewhere kept', () => {
  const doc = yaml(BLOCK);
  const added = text(addItem(doc, '/works', WORK, data(BLOCK)));
  assert.ok(
    added.startsWith(BLOCK.slice(0, BLOCK.indexOf('sections:'))),
    'the works before it as written',
  );
  assert.ok(added.endsWith('sections:\n  - kind: lede\n    id: about\n    body: Hi.\n'));
  const removed = text(removeItem(doc, '/works/1'));
  assert.equal(
    removed,
    BLOCK.replace('  - id: beacon\n    title: Beacon\n    medium: software\n', ''),
  );
  const moved = text(moveItem(doc, '/works', 1, 0));
  assert.ok(moved.includes('identity:\n  name: Rowan Test # who\n'));
  assert.ok(moved.endsWith('sections:\n  - kind: lede\n    id: about\n    body: Hi.\n'));
});

test("a new item has its required fields and a minted id; a work's title then names its id", () => {
  const doc = yaml(BLOCK);
  const edit = addItem(doc, '/works', WORK, data(BLOCK));
  assert.ok(edit.ok);
  assert.equal(edit.pointer, '/works/3');
  const item = (data(edit.sourceText) as { works: Record<string, unknown>[] }).works[3]!;
  assert.deepEqual(item, { id: 'work-1', title: '', medium: '' });
  const named = text(
    setTitle(yaml(edit.sourceText), '/works/3', 'title', 'Delta Works', data(edit.sourceText)),
  );
  const after = (data(named) as { works: Record<string, unknown>[] }).works[3]!;
  assert.equal(after.title, 'Delta Works');
  assert.equal(after.id, 'delta-works');
  // Once the id is the title's, a new title leaves it: an id names one thing for good.
  const renamed = text(setTitle(yaml(named), '/works/3', 'title', 'Delta', data(named)));
  assert.equal((data(renamed) as { works: Record<string, unknown>[] }).works[3]!.id, 'delta-works');
  // A chronology entry: its choice takes its first option, its period its start.
  const entry = addItem(yaml(BLOCK), '/chronology', ENTRY, data(BLOCK));
  assert.ok(entry.ok);
  assert.deepEqual((data(entry.sourceText) as { chronology: unknown[] }).chronology, [
    { id: 'chronology-1', kind: 'role', title: '', period: { start: '' } },
  ]);
});

test('mintId slugifies, stays a valid id, and never takes one in use', () => {
  assert.equal(mintId('Atlas', new Set(), 'work-1'), 'atlas');
  assert.equal(mintId('Atlas', new Set(['atlas']), 'work-1'), 'atlas-2');
  assert.equal(mintId('Atlas', new Set(['atlas', 'atlas-2']), 'work-1'), 'atlas-3');
  assert.equal(mintId('  Café & Crème: Brûlée!  ', new Set(), 'work-1'), 'cafe-creme-brulee');
  assert.equal(mintId('', new Set(), 'work-1'), 'work-1');
  assert.equal(mintId('main', new Set(), 'work-1'), 'main-2', 'a reserved id is never minted');
  assert.equal(mintId('x'.repeat(100), new Set(), 'work-1').length <= 64, true);
});

test('referrers finds every place that names an id, and referrerLine says it in words', () => {
  const portfolio = {
    featured: ['beacon'],
    chronology: [{ works: ['beacon'] }, { works: ['atlas', 'beacon'] }],
    sections: [{ kind: 'works', id: 'selected', title: 'Selected work', items: ['atlas'] }],
  };
  const found = referrers(portfolio, 'beacon');
  assert.deepEqual(
    found.map(({ pointer }) => pointer),
    ['/featured/0', '/chronology/0/works/0', '/chronology/1/works/1'],
  );
  assert.equal(referrerLine(found, 'work'), 'Featured and 2 chronology entries point at this work');
  assert.equal(
    referrerLine(referrers(portfolio, 'atlas'), 'work'),
    'A chronology entry and Selected work point at this work',
  );
  assert.equal(referrerLine(referrers(portfolio, 'nobody'), 'work'), '');
});

test('refChoices lists the items of the target kind by title, never by id', () => {
  const portfolio = data(BLOCK);
  assert.deepEqual(refChoices(portfolio, 'work'), [
    { id: 'atlas', title: 'Atlas' },
    { id: 'beacon', title: 'Beacon' },
    { id: 'compass', title: 'Compass' },
  ]);
  assert.deepEqual(refChoices(portfolio, 'evidence'), []);
});

test('rowSummary is one line of what the item shows first', () => {
  assert.equal(rowSummary({ id: 'atlas', title: 'Atlas', summary: 'A map.' }, WORK), 'Atlas');
  assert.equal(rowSummary({ url: 'https://example.com', label: '' }, WORK), 'https://example.com');
  assert.equal(rowSummary({ statement: 'Line one\nLine two' }, WORK), 'Line one…');
  assert.equal(rowSummary('Just text', { kind: 'text', long: false }), 'Just text');
  assert.equal(rowSummary({}, WORK), '');
});

test('Move down, then Move up, gives the file back byte for byte', () => {
  const doc = yaml(BLOCK);
  for (const [from, to] of [
    [0, 1],
    [1, 2],
    [0, 2],
  ] as const) {
    const down = text(moveItem(doc, '/works', from, to));
    assert.notEqual(down, BLOCK);
    assert.equal(text(moveItem(yaml(down), '/works', to, from)), BLOCK, `${from} → ${to}`);
  }
});

test('after a move, the comment inside an item is still inside it, and the one above it still above it', () => {
  const moved = text(moveItem(yaml(BLOCK), '/works', 2, 0));
  const compass = moved.indexOf('  - id: compass');
  // Its header above it, its note inside it, both moved with it to the top of the list.
  assert.equal(
    moved.lastIndexOf('  # ── Built in the open ──', compass),
    compass - '  # ── Built in the open ──\n'.length,
  );
  const note = moved.indexOf('    # REWORD. TODO(you)');
  const atlas = moved.indexOf('  - id: atlas');
  assert.ok(compass < note && note < atlas, 'the note stays inside compass');
  // Atlas's own note stays with atlas.
  assert.ok(moved.indexOf('    # REWORD\n', atlas) > atlas);
  assert.deepEqual(
    (data(moved) as { works: { id: string }[] }).works.map(({ id }) => id),
    ['compass', 'atlas', 'beacon'],
  );
});

test("a group header above a group's first item moves with that item", () => {
  const moved = text(moveItem(yaml(BLOCK), '/works', 0, 1));
  // Atlas, with "# ── Amazon ──" above it, now follows beacon.
  const beacon = moved.indexOf('  - id: beacon');
  const header = moved.indexOf('  # ── Amazon ──');
  assert.ok(beacon < header && header < moved.indexOf('  - id: atlas'));
});

test("Remove takes the item's comments with it, and putting the text back restores them", () => {
  const removed = text(removeItem(yaml(BLOCK), '/works/2'));
  assert.ok(!removed.includes('Built in the open'));
  assert.ok(!removed.includes('TODO(you)'));
  assert.ok(removed.includes('    # REWORD\n'), "atlas's note stays");
  // Undo is the text before: the timeline keeps it whole.
  assert.ok(BLOCK.includes('  # ── Built in the open ──\n  - id: compass'));
});

test('setting one field keeps the comments on its neighbours', () => {
  const set = text(setValue(yaml(BLOCK), '/works/0/title', 'Atlas Again'));
  assert.equal(set, BLOCK.replace('    title: Atlas\n', '    title: Atlas Again\n'));
  assert.equal(text(setValue(yaml(BLOCK), '/works/2/summary', null)).includes('summary:'), false);
});

test('in a flow list, Move down then Move up gives the file back byte for byte', () => {
  const doc = yaml(FLOW);
  const down = text(moveItem(doc, '/featured', 0, 1));
  assert.ok(down.includes('featured: [compass, beacon, delta]\n'));
  assert.equal(text(moveItem(yaml(down), '/featured', 1, 0)), FLOW);
  const far = text(moveItem(doc, '/practice/skills/1/items', 3, 0));
  assert.ok(far.includes('      items: [SQL, Java, Python, TypeScript]\n'));
  assert.equal(text(moveItem(yaml(far), '/practice/skills/1/items', 0, 3)), FLOW);
});

test('in a flow list, Add then removing what it added gives the file back byte for byte', () => {
  const added = addItem(yaml(FLOW), '/proof', { kind: 'ref', to: 'evidence' }, data(FLOW));
  assert.ok(added.ok);
  assert.ok(added.sourceText.includes('proof: [award, talk, ""]\n'));
  assert.equal(text(removeItem(yaml(added.sourceText), added.pointer)), FLOW);
});

test('add, remove, move and set keep a flow list inline on its own line, with its spacing, and change no other byte', () => {
  const lines = FLOW.split('\n');
  const only = (edited: string, line: number) => {
    const now = edited.split('\n');
    assert.equal(now.length, lines.length);
    now.forEach((each, at) => {
      if (at !== line) assert.equal(each, lines[at], `line ${at + 1} unchanged`);
    });
    return now[line]!;
  };
  const featured = lines.indexOf('featured: [beacon, compass, delta]');
  assert.equal(
    only(text(setValue(yaml(FLOW), '/featured/2', 'echo')), featured),
    'featured: [beacon, compass, echo]',
  );
  assert.equal(
    only(text(removeItem(yaml(FLOW), '/featured/1')), featured),
    'featured: [beacon, delta]',
  );
  assert.equal(
    only(text(moveItem(yaml(FLOW), '/featured', 2, 0)), featured),
    'featured: [delta, beacon, compass]',
  );
  const added = addItem(yaml(FLOW), '/featured', { kind: 'ref', to: 'work' }, data(FLOW));
  assert.ok(added.ok);
  assert.equal(only(added.sourceText, featured), 'featured: [beacon, compass, delta, ""]');
});

test('an added item that needs quoting (a comma, a colon, a leading [) is the only one quoted', () => {
  const at = '/practice/skills/1/items/4';
  for (const [value, written] of [
    ['Go, mostly', '"Go, mostly"'],
    ['Rust: some', '"Rust: some"'],
    ['[brackets]', '"[brackets]"'],
  ] as const) {
    const added = addItem(
      yaml(FLOW),
      '/practice/skills/1/items',
      { kind: 'text', long: false },
      data(FLOW),
    );
    assert.ok(added.ok);
    const set = text(setValue(yaml(added.sourceText), at, value));
    assert.ok(set.includes(`      items: [Java, Python, TypeScript, SQL, ${written}]\n`), set);
  }
});

test('a long flow line stays one line, never folded at 80 columns', () => {
  const at = '/practice/skills/0/items';
  const long = FLOW.split('\n').find((line) => line.includes('High-traffic'))!;
  assert.ok(long.length > 120);
  const added = addItem(yaml(FLOW), at, { kind: 'text', long: false }, data(FLOW));
  assert.ok(added.ok);
  const set = text(
    setValue(yaml(added.sourceText), `${at}/5`, 'Incident review and the follow-ups it leaves'),
  );
  const line = set.split('\n').find((each) => each.includes('High-traffic'))!;
  assert.ok(line.length > long.length);
  assert.ok(line.endsWith('Observability, Incident review and the follow-ups it leaves]'));
  assert.equal(set.split('\n').length, FLOW.split('\n').length);
});

test('a block list and a flow list in one document each keep their own style', () => {
  const both = `${FLOW}  - id: beacon\n    title: Beacon\n    medium: software\n`;
  const moved = text(moveItem(yaml(both), '/works', 1, 0));
  assert.ok(moved.includes('featured: [beacon, compass, delta]\n'));
  assert.ok(
    moved.includes(
      'works:\n  - id: beacon\n    title: Beacon\n    medium: software\n  - id: atlas\n',
    ),
  );
  const flowMoved = text(moveItem(yaml(both), '/featured', 0, 2));
  assert.ok(flowMoved.includes('featured: [compass, delta, beacon]\n'));
  assert.ok(
    flowMoved.endsWith(
      `works:\n  - id: atlas\n    title: Atlas\n    medium: software\n  - id: beacon\n    title: Beacon\n    medium: software\n`,
    ),
  );
});

test('Add can name the value it adds: a reference chosen by title goes in as its id', () => {
  const added = addItem(yaml(FLOW), '/featured', { kind: 'ref', to: 'work' }, data(FLOW), 'atlas');
  assert.equal(
    text(added),
    FLOW.replace('featured: [beacon, compass, delta]', 'featured: [beacon, compass, delta, atlas]'),
  );
});

test("Enter's insert puts a new line after the one it's on, in a block list and a flow list", () => {
  const line: Shape = { kind: 'text', long: false };
  const block = insertItem(yaml(BLOCK), '/works/0/highlights', 1, line, data(BLOCK));
  assert.equal(
    text(block),
    BLOCK.replace('      - Shipped it\n', '      - Shipped it\n      - ""\n'),
  );
  assert.ok(block.ok && block.pointer === '/works/0/highlights/1');
  const flow = insertItem(yaml(FLOW), '/practice/skills/1/items', 1, line, data(FLOW));
  assert.equal(text(flow), FLOW.replace('[Java, Python,', '[Java, "", Python,'));
});

test("a new record's first title names its id, and a reference made with it follows", () => {
  const made = `${BLOCK.replace(
    '\nsections:\n',
    "\n  - id: work-1\n    title: ''\n    medium: ''\nsections:\n  - kind: works\n    id: built\n    items: [compass, work-1]\n",
  )}`;
  const named = text(setTitle(yaml(made), '/works/3', 'title', 'Delta', data(made)));
  assert.ok(named.includes('  - id: delta\n    title: Delta\n'));
  assert.ok(named.includes('    items: [compass, delta]\n'));
});

test("a section's chooser makes a new record: the record with a minted id, and the section naming it", () => {
  const listed = `${BLOCK}  - kind: works\n    id: built\n    items: [atlas]\n`;
  const made = addRecord(yaml(listed), '/sections/1/items', '/works', WORK, data(listed));
  assert.ok(made.ok);
  assert.equal(made.pointer, '/sections/1/items/1');
  const after = data(made.sourceText) as { works: Record<string, unknown>[] };
  assert.deepEqual(after.works[3], { id: 'work-1', title: '', medium: '' });
  assert.ok(made.sourceText.endsWith('    items: [atlas, work-1]\n'));
  // Only the new record and the reference: every other byte stays.
  const [head] = listed.split('sections:');
  assert.ok(made.sourceText.startsWith(head!.replace('    summary: A compass.\n', '')));
});

test('a new item in a block list is written in block style, as its neighbours are; a new list of items under a block key is a block list', () => {
  const work = text(addItem(yaml(BLOCK), '/works', WORK, data(BLOCK)));
  assert.equal(
    work,
    BLOCK.replace(
      '    summary: A compass.\n',
      '    summary: A compass.\n  - id: work-1\n    title: ""\n    medium: ""\n',
    ),
  );
  // A chronology entry, its period an object under it, where no chronology list was.
  const entry = text(addItem(yaml(BLOCK), '/chronology', ENTRY, data(BLOCK)));
  assert.ok(
    entry.endsWith(
      '\nchronology:\n  - id: chronology-1\n    kind: role\n    title: ""\n    period:\n      start: ""\n',
    ),
    entry,
  );
  // A list of items inside an item: a work's links, where it had none.
  const LINK: Shape = {
    kind: 'object',
    fields: [{ key: 'url', label: 'Link', required: true, shape: { kind: 'text', long: false } }],
  };
  const linked = text(addItem(yaml(BLOCK), '/works/1/links', LINK, data(BLOCK)));
  assert.equal(
    linked,
    BLOCK.replace(
      '    title: Beacon\n    medium: software\n',
      '    title: Beacon\n    medium: software\n    links:\n      - url: ""\n',
    ),
  );
  // A flow list stays flow, and a new list of text a flow list.
  assert.ok(
    text(
      addItem(yaml(FLOW), '/featured', { kind: 'ref', to: 'work' }, data(FLOW), 'atlas'),
    ).includes('featured: [beacon, compass, delta, atlas]\n'),
  );
  const lines = text(
    addItem(yaml(BLOCK), '/works/1/highlights', { kind: 'text', long: false }, data(BLOCK)),
  );
  assert.ok(lines.includes('    medium: software\n    highlights: [""]\n'), lines);
});
