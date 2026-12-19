import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { contentShape } from '~/server/content-shape';
import type { SourceDocument } from './documents';
import { drawerEntries } from './drawer';
import { fieldGroups } from './fields';
import { UNSAFE_LIST } from './list-edits';
import {
  addressPointer,
  commitInPlace,
  donePointer,
  focusWords,
  pickAction,
  type PickAction,
} from './in-place';

// Click to edit's resolution and commit (Studio v1.1, §5.4.2; decisions 1, 4 and 5): a pick's
// address read into the working text, checked against what the frame showed, and opened in
// place, in the drawer, or refused as stale; Done committed through the list editors' byte-safe
// edits, on a portfolio written as the owner writes one, with comments and flow lists.

const SOURCE = `schemaVersion: 3
locale: en
direction: ltr
identity:
  name: Rowan Ito
  tagline: Maps and tides
links:
  - label: Mail
    url: mailto:rowan@example.test
  - label: GitHub
    url: https://github.com/rowan
works:
  - id: atlas
    # The flagship.
    title: Atlas
    medium: software
    summary: A long summary of the atlas project, kept for the card.
    highlights: [Shipped it, Kept it up]
  - id: beacon
    title: Beacon
    medium: software
    url: https://beacon.example.test
    highlights:
      - Lit the coast
      # A note the owner keeps.
      - Saved a ship
sections:
  - id: top
    kind: hero
    tagline: Calm maps
  - id: selected
    kind: works
    title: Selected work
    items: [atlas, beacon]
  - id: about
    kind: lede
    title: About
    body: Some **bold** words and a [link](https://x.test).
  - id: now
    kind: now
    asOf: 2026-11
    body: Writing Studio.
`;

const yaml = (sourceText: string): SourceDocument => ({ format: 'yaml', sourceText });
const shape = contentShape();
const DATA = parse(SOURCE) as unknown;

function setting(working: unknown = DATA) {
  const groups = fieldGroups(working);
  return { groups, entries: drawerEntries(groups, [], working) };
}

function pick(
  target: Parameters<typeof pickAction>[0]['target'],
  text: string,
  { working = DATA, saved = DATA as unknown | null } = {},
): PickAction {
  return pickAction({ target, text, working, saved, shape, entries: setting(working).entries });
}

test('addressPointer reads an address into the working text: a record by its id, a list by its index', () => {
  assert.equal(addressPointer('works[beacon].highlights[1]', DATA), '/works/1/highlights/1');
  assert.equal(addressPointer('sections[top].tagline', DATA), '/sections/0/tagline');
  assert.equal(addressPointer('links[0].label', DATA), '/links/0/label');
  assert.equal(addressPointer('identity.name', DATA), '/identity/name');
  assert.equal(addressPointer('works[nope].title', DATA), null);
  assert.equal(addressPointer('links[2].label', DATA), null);
  assert.equal(addressPointer('works[beacon].highlights[2]', DATA), null);
  assert.equal(addressPointer('identity[0', DATA), null);
});

test("pickAction opens a text field in place on the working text's value, under the drawer's label", () => {
  // A tagline typed and not saved yet: the frame shows the saved one, and the editor the typed.
  const working = parse(
    SOURCE.replace('tagline: Maps and tides', 'tagline: Maps and tides at dawn'),
  );
  assert.deepEqual(pick({ field: 'identity.tagline' }, 'Maps and tides', { working }), {
    kind: 'edit',
    pointer: '/identity/tagline',
    label: 'Tagline',
    long: false,
    value: 'Maps and tides at dawn',
  });
  // Markdown, by its words.
  assert.deepEqual(
    pick({ field: 'sections[about].body', section: 'about' }, 'Some bold words and a link.'),
    {
      kind: 'edit',
      pointer: '/sections/2/body',
      label: 'Body',
      long: true,
      value: 'Some **bold** words and a [link](https://x.test).',
    },
  );
  // A line, and a field inside an item.
  assert.deepEqual(
    pick({ field: 'works[beacon].highlights[1]', item: 'works[beacon]' }, 'Saved a ship'),
    {
      kind: 'edit',
      pointer: '/works/1/highlights/1',
      label: 'Highlights, line 2',
      long: false,
      value: 'Saved a ship',
    },
  );
  assert.deepEqual(pick({ field: 'works[atlas].title', item: 'works[atlas]' }, 'Atlas'), {
    kind: 'edit',
    pointer: '/works/0/title',
    label: 'Title · Atlas',
    long: false,
    value: 'Atlas',
  });
  // A card that cuts its text still agrees: the first 24 characters, or a prefix.
  assert.equal(
    pick({ field: 'works[atlas].summary' }, 'A long summary of the atlas…').kind,
    'edit',
  );
  assert.equal(pick({ field: 'identity.name' }, 'Rowan').kind, 'edit');
});

test('pickAction opens the drawer for a field that is no text, for an item, and for a section', () => {
  assert.deepEqual(
    pick({ field: 'works[beacon].url', item: 'works[beacon]' }, 'https://beacon.example.test'),
    {
      kind: 'drawer',
      route: { kind: 'entry', key: 'works' },
      focus: '/works/1/url',
      rows: ['/works/1'],
      why: 'not-text',
    },
  );
  assert.deepEqual(pick({ field: 'direction' }, 'ltr'), {
    kind: 'drawer',
    route: { kind: 'entry', key: 'you' },
    focus: '/direction',
    rows: [],
    why: 'not-text',
  });
  assert.equal(
    (pick({ field: 'sections[now].asOf', section: 'now' }, '2026-11') as { why?: string }).why,
    'not-text',
  );
  // A record the clicked section lists by reference opens in that section's row.
  assert.deepEqual(pick({ item: 'works[beacon]', section: 'selected' }, 'Beacon'), {
    kind: 'drawer',
    route: { kind: 'entry', key: 'section:selected' },
    focus: null,
    rows: ['/sections/1/items/1'],
    why: 'item',
  });
  // Anywhere else, the row rowFor finds.
  assert.deepEqual(pick({ item: 'links[1]' }, 'GitHub'), {
    kind: 'drawer',
    route: { kind: 'entry', key: 'you' },
    focus: null,
    rows: ['/links/1'],
    why: 'item',
  });
  assert.deepEqual(pick({ section: 'about' }, 'About'), {
    kind: 'drawer',
    route: { kind: 'entry', key: 'section:about' },
    focus: null,
    rows: [],
    why: 'section',
  });
  assert.deepEqual(pick({ item: 'works[nope]' }, 'x'), { kind: 'none' });
  assert.deepEqual(pick({ section: 'nowhere' }, 'x'), { kind: 'none' });
});

test('pickAction refuses a stale pick: text that agrees with neither the saved nor the working value, or a line another item holds now', () => {
  // The links swapped in the working text, not saved: links[0] is GitHub now, and the frame shows Mail there.
  const swapped = parse(
    SOURCE.replace(
      '  - label: Mail\n    url: mailto:rowan@example.test\n  - label: GitHub\n    url: https://github.com/rowan\n',
      '  - label: GitHub\n    url: https://github.com/rowan\n  - label: Mail\n    url: mailto:rowan@example.test\n',
    ),
  );
  assert.deepEqual(
    pick({ field: 'links[0].label', item: 'links[0]' }, 'Mail', { working: swapped }),
    {
      kind: 'stale',
      route: { kind: 'entry', key: 'you' },
    },
  );
  assert.deepEqual(pick({ field: 'identity.tagline' }, 'Something else'), {
    kind: 'stale',
    route: { kind: 'entry', key: 'you' },
  });
  // With no saved text (the frame shows another version), only the working text counts.
  const typed = parse(SOURCE.replace('tagline: Maps and tides', 'tagline: Charts'));
  assert.equal(
    pick({ field: 'identity.tagline' }, 'Maps and tides', { working: typed, saved: null }).kind,
    'stale',
  );
  assert.equal(
    pick({ field: 'identity.tagline' }, 'Charts', { working: typed, saved: null }).kind,
    'edit',
  );
});

test("a derived pick of a later part of a value opens the field's editor on the whole value: its words anywhere in the value, at least three or one of its sentences; a plain pick, a shorter part, or a part the value no longer holds stays stale (the fix-pass check's N1)", () => {
  const prose = parse(
    SOURCE.replace(
      'body: Some **bold** words and a [link](https://x.test).',
      'body: I draw charts by hand. Each one takes a **week** of soundings. Then shipped.',
    ),
  );
  const body = { field: 'sections[about].body', section: 'about' };
  const derived = (text: string, options: { working?: unknown; saved?: unknown | null } = {}) =>
    pickAction({
      target: body,
      text,
      derived: true,
      working: options.working ?? prose,
      saved: options.saved === undefined ? prose : options.saved,
      shape,
      entries: setting(options.working ?? prose).entries,
    });
  const opened = derived('Each one takes a week of soundings.');
  assert.equal(opened.kind, 'edit');
  assert.equal(
    opened.kind === 'edit' ? opened.value : '',
    'I draw charts by hand. Each one takes a **week** of soundings. Then shipped.',
  );
  // One of the value's sentences, though under three words.
  assert.equal(derived('Then shipped.').kind, 'edit');
  // A part under three words that isn't a sentence of the value.
  assert.equal(derived('a week').kind, 'stale');
  // Words the value doesn't hold, or holds no longer.
  assert.equal(derived('Each one takes a month of soundings.').kind, 'stale');
  const rewritten = parse(SOURCE.replace('body: Some **bold**', 'body: Some **other**'));
  assert.equal(
    derived('Each one takes a week of soundings.', { working: rewritten, saved: null }).kind,
    'stale',
  );
  // The saved text still holds it while the working text was typed over: the frame shows the saved.
  assert.equal(derived('Each one takes a week of soundings.', { working: rewritten }).kind, 'edit');
  // A plain pick keeps the strict check: a later part of its value is stale.
  assert.equal(
    pickAction({
      target: body,
      text: 'Each one takes a week of soundings.',
      working: prose,
      saved: prose,
      shape,
      entries: setting(prose).entries,
    }).kind,
    'stale',
  );
});

function commit(pointer: string, value: string, sourceText = SOURCE) {
  const data = parse(sourceText) as unknown;
  return commitInPlace(yaml(sourceText), {
    pointer,
    value,
    data,
    groups: fieldGroups(data),
    shape,
  });
}
const textOf = (result: ReturnType<typeof commit>) => {
  assert.ok(result.ok, JSON.stringify(result));
  return result.sourceText;
};

test('commitInPlace sets a field through the edits the drawer makes, every other byte kept', () => {
  assert.equal(
    textOf(commit('/identity/tagline', 'Charts')),
    SOURCE.replace('tagline: Maps and tides', 'tagline: Charts'),
  );
  // Emptied, an optional field is left out and a required one is kept blank.
  assert.equal(
    textOf(commit('/identity/tagline', '')),
    SOURCE.replace('  tagline: Maps and tides\n', ''),
  );
  assert.equal(textOf(commit('/identity/name', '')), SOURCE.replace('name: Rowan Ito', 'name: ""'));
  // A line in a flow list stays inline.
  assert.equal(
    textOf(commit('/works/0/highlights/1', 'Kept it going')),
    SOURCE.replace('[Shipped it, Kept it up]', '[Shipped it, Kept it going]'),
  );
  // A title with a comment above it keeps the comment.
  assert.equal(
    textOf(commit('/works/0/title', 'Atlas Two')),
    SOURCE.replace(
      '    # The flagship.\n    title: Atlas\n',
      '    # The flagship.\n    title: Atlas Two\n',
    ),
  );
  // A row's own field, which no group holds.
  assert.equal(
    textOf(commit('/links/1/label', 'Code')),
    SOURCE.replace('label: GitHub', 'label: Code'),
  );
  // An emptied line goes, its neighbour's comment staying with it.
  assert.equal(
    textOf(commit('/works/1/highlights/0', '')),
    SOURCE.replace('      - Lit the coast\n', ''),
  );
});

test("commitInPlace names a minted item's id by its first title, as the drawer does", () => {
  const minted = SOURCE.replace(
    'sections:\n',
    '  - id: work-3\n    title: ""\n    medium: software\nsections:\n',
  ).replace('items: [atlas, beacon]', 'items: [atlas, beacon, work-3]');
  const named = textOf(commit('/works/2/title', 'Delta Works', minted));
  assert.ok(named.includes('  - id: delta-works\n    title: Delta Works\n'), named);
  assert.ok(named.includes('items: [atlas, beacon, delta-works]'), named);
});

test('commitInPlace says what the text refuses, with nothing applied: a line another place aliases', () => {
  const anchored = SOURCE.replace(
    '      - Lit the coast\n',
    '      - &lit Lit the coast\n',
  ).replace('      - Saved a ship\n', '      - Saved a ship\n    tools: [*lit]\n');
  assert.ok(anchored.includes('tools: [*lit]'));
  assert.deepEqual(commit('/works/1/highlights/0', '', anchored), {
    ok: false,
    message: UNSAFE_LIST,
  });
});

test("donePointer reads Done's address again: a record's field follows its record, a line that moved, changed or went refuses", () => {
  const opened = (field: string, value: string) => ({ field, value, opened: DATA });
  const moved = parse(
    SOURCE.replace(
      '  - label: Mail\n    url: mailto:rowan@example.test\n  - label: GitHub\n    url: https://github.com/rowan\n',
      '  - label: GitHub\n    url: https://github.com/rowan\n  - label: Mail\n    url: mailto:rowan@example.test\n',
    ),
  ) as unknown;
  // Nothing moved: the pointer the pick read.
  assert.equal(
    donePointer({ ...opened('links[0].label', 'Mail'), working: DATA }),
    '/links/0/label',
  );
  // A move under an open editor: the index names another link now.
  assert.equal(donePointer({ ...opened('links[0].label', 'Mail'), working: moved }), null);
  // Two links with one label, swapped: the value agrees, the list doesn't.
  const twins = parse(SOURCE.replace('label: GitHub', 'label: Mail')) as unknown;
  const swapped = parse(
    SOURCE.replace('label: GitHub', 'label: Mail').replace(
      '  - label: Mail\n    url: mailto:rowan@example.test\n  - label: Mail\n    url: https://github.com/rowan\n',
      '  - label: Mail\n    url: https://github.com/rowan\n  - label: Mail\n    url: mailto:rowan@example.test\n',
    ),
  ) as unknown;
  assert.equal(
    donePointer({ field: 'links[0].label', value: 'Mail', opened: twins, working: swapped }),
    null,
  );
  // A record's field follows its record through a reorder.
  const reordered = parse(
    SOURCE.replace(/  - id: atlas\n[\s\S]*?(?=  - id: beacon)/, '').replace(
      'sections:',
      `  - id: atlas\n    title: Atlas\n    medium: software\n    summary: A long summary of the atlas project, kept for the card.\n    highlights: [Shipped it, Kept it up]\nsections:`,
    ),
  ) as unknown;
  assert.equal(
    donePointer({ ...opened('works[atlas].title', 'Atlas'), working: reordered }),
    '/works/1/title',
  );
  // Undo or a drawer edit changed the value under the editor: refused.
  const retitled = parse(SOURCE.replace('title: Atlas', 'title: Atlas Two')) as unknown;
  assert.equal(donePointer({ ...opened('works[atlas].title', 'Atlas'), working: retitled }), null);
  // The record went, or the line ran past its list's end.
  const gone = parse(
    SOURCE.replace('  - label: GitHub\n    url: https://github.com/rowan\n', ''),
  ) as unknown;
  assert.equal(donePointer({ ...opened('links[1].label', 'GitHub'), working: gone }), null);
  // A line of a record's list: its own list holds still, or it refuses.
  const lines = parse(
    SOURCE.replace('[Shipped it, Kept it up]', '[Kept it up, Shipped it]'),
  ) as unknown;
  assert.equal(
    donePointer({ ...opened('works[atlas].highlights[1]', 'Kept it up'), working: DATA }),
    '/works/0/highlights/1',
  );
  assert.equal(
    donePointer({ ...opened('works[atlas].highlights[1]', 'Kept it up'), working: lines }),
    null,
  );
  // Another line of the same list edited meanwhile, or one after it removed: the named item is
  // still the one it was (the fix-pass check's N2).
  const sibling = parse(SOURCE.replace('label: GitHub', 'label: Code')) as unknown;
  assert.equal(
    donePointer({ ...opened('links[0].label', 'Mail'), working: sibling }),
    '/links/0/label',
  );
  const shorter = parse(
    SOURCE.replace('  - label: GitHub\n    url: https://github.com/rowan\n', ''),
  ) as unknown;
  assert.equal(
    donePointer({ ...opened('links[0].label', 'Mail'), working: shorter }),
    '/links/0/label',
  );
  // The named item's other fields changed: another item stands there, or this one changed.
  const readdressed = parse(
    SOURCE.replace('mailto:rowan@example.test', 'mailto:other@example.test'),
  ) as unknown;
  assert.equal(donePointer({ ...opened('links[0].label', 'Mail'), working: readdressed }), null);
  // A line of a record: another line of its list edited, it still writes.
  const otherLine = parse(
    SOURCE.replace('[Shipped it, Kept it up]', '[Shipped it twice, Kept it up]'),
  ) as unknown;
  assert.equal(
    donePointer({ ...opened('works[atlas].highlights[1]', 'Kept it up'), working: otherLine }),
    '/works/0/highlights/1',
  );
  // An empty optional field the editor opened on as '' still agrees while it's absent.
  assert.equal(
    donePointer({ ...opened('works[beacon].summary', ''), working: DATA }),
    '/works/1/summary',
  );
});

test("focusWords says what a focused piece is: a field's label and Enter to edit, an item's or a section's name and Enter to open it (the review's M11)", () => {
  const { entries } = setting();
  const words = (target: Parameters<typeof focusWords>[0]) =>
    focusWords(target, DATA, shape, entries);
  assert.equal(words({ field: 'identity.tagline' }), 'Tagline. Press Enter to edit.');
  assert.equal(
    words({ item: 'works[beacon]', section: 'selected' }),
    'Beacon. Press Enter to open it.',
  );
  assert.equal(words({ item: 'links[1]' }), 'GitHub. Press Enter to open it.');
  assert.equal(words({ section: 'about' }), 'About. Press Enter to open it.');
  assert.equal(words({ section: 'gone' }), null);
  assert.equal(words({ field: 'links[9].label' }), null);
});

test("a field address into a list of record ids the public view filters edits nothing in place: the pick falls back to its item or its section (the review's M10)", () => {
  const listed = parse(SOURCE.replace('works:', 'featured: [beacon, atlas]\nworks:')) as unknown;
  const action = pick({ field: 'featured[0]', section: 'selected' }, 'beacon', {
    working: listed,
    saved: listed,
  });
  assert.equal(action.kind, 'drawer');
  assert.equal(action.kind === 'drawer' ? action.why : null, 'section');
  const inSection = pick({ field: 'sections[selected].items[1]', section: 'selected' }, 'beacon');
  assert.equal(inSection.kind === 'drawer' ? inSection.why : inSection.kind, 'section');
});
