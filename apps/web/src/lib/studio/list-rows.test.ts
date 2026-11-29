import test from 'node:test';
import assert from 'node:assert/strict';
import { contentShape } from '~/server/content-shape';
import { shapeAt, type Shape } from './content-shape';
import { drawerEntries, findFields } from './drawer';
import { fieldGroups } from './fields';
import { itemFields, splitShape } from './list-rows';

// An item list's open row (Studio v1.1, §5.4.5): its fields from its shape, the most-used and
// the required first, the rest, its id among them, under More fields; and every field inside
// a list item, for Find a field, placed by its row's summary.

const content = contentShape();

const PORTFOLIO = {
  schemaVersion: 3,
  locale: 'en',
  direction: 'ltr',
  identity: { name: 'Rowan Test' },
  links: [{ platform: 'github', url: 'https://github.com/rowan', label: 'Code' }],
  works: [
    { id: 'atlas', title: 'Atlas', medium: 'software', summary: 'Maps the calm.' },
    { id: 'beacon', title: 'Beacon', medium: 'software', highlights: ['Shipped it'] },
  ],
  evidence: [{ id: 'prize', type: 'award', title: 'A prize', statement: 'Won it.' }],
  sections: [{ kind: 'evidence', id: 'proof', title: 'Proof', items: ['prize'] }],
};

const keys = (fields: readonly { key: string }[]) => fields.map(({ key }) => key);
const object = (pointer: string) => {
  const shape = shapeAt(content, PORTFOLIO, pointer) as Shape;
  assert.equal(shape.kind, 'object');
  return shape as Extract<Shape, { kind: 'object' }>;
};

test("an open row's fields: the most-used and the required first, the rest and the id under More fields, no images", () => {
  const link = splitShape(object('/links/0'));
  assert.deepEqual(keys(link.first), ['url', 'label']);
  assert.deepEqual(keys(link.more), ['platform']);
  const work = splitShape(object('/works/0'));
  assert.deepEqual(keys(work.first), ['title', 'medium', 'summary']);
  assert.ok(keys(work.more).includes('id'));
  assert.ok(keys(work.more).includes('highlights'));
  assert.ok(!keys(work.more).includes('cover'), 'images are Edit as file');
  const entry = splitShape(
    shapeAt(content, { chronology: [{}] }, '/chronology/0') as Extract<Shape, { kind: 'object' }>,
  );
  assert.deepEqual(keys(entry.first), ['kind', 'title', 'period']);
});

test('every field inside a list item, placed by its row, with the rows that open on it', () => {
  const entries = drawerEntries(fieldGroups(PORTFOLIO), [], PORTFOLIO);
  const found = itemFields(entries, content, PORTFOLIO);
  const at = (pointer: string) => found.find((each) => each.pointer === pointer);
  assert.deepEqual(at('/works/0/summary'), {
    entry: 'works',
    pointer: '/works/0/summary',
    label: 'Summary',
    value: 'Maps the calm.',
    place: 'Atlas',
    rows: ['/works/0'],
  });
  assert.deepEqual(at('/works/1/highlights/0')?.rows, ['/works/1']);
  assert.equal(at('/links/0/url')?.place, 'Code');
  // The evidence a section names is edited in its row there.
  assert.deepEqual(at('/evidence/0/statement')?.rows, ['/sections/0/items/0']);
  assert.equal(at('/evidence/0/statement')?.entry, 'section:proof');
  // Find a field reaches them, each read as its row's summary and its label.
  const results = findFields(entries, 'maps calm', found);
  assert.deepEqual(
    results.map(({ place, label, rows }) => ({ place, label, rows })),
    [{ place: 'Atlas', label: 'Summary', rows: ['/works/0'] }],
  );
});
