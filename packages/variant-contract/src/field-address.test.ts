import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTROL_ATTRIBUTE,
  COPY_ATTRIBUTE,
  DERIVED_ATTRIBUTE,
  FIELD_ATTRIBUTE,
  fieldAddress,
  ITEM_ATTRIBUTE,
  MAX_ADDRESS,
  parseFieldAddress,
  referenceIndexed,
} from './field-address';

// A field's address in a preview render (Studio v1.1, §5.4.2): the content sweep's path form, its
// record collections and sections by id, every other list by index.

test('an address names a field by record id and index, in the content sweep path form', () => {
  assert.equal(fieldAddress('identity', 'name'), 'identity.name');
  assert.equal(fieldAddress('links', 0, 'label'), 'links[0].label');
  assert.equal(fieldAddress('works', 'atlas', 'highlights', 1), 'works[atlas].highlights[1]');
  assert.equal(fieldAddress('sections', 'top', 'ctas', 0, 'label'), 'sections[top].ctas[0].label');
  assert.equal(FIELD_ATTRIBUTE, 'data-studio-field');
  assert.equal(ITEM_ATTRIBUTE, 'data-studio-item');
});

test('parseFieldAddress reads each back, a record root bracket an id even when it is digits', () => {
  for (const at of [
    ['identity', 'name'],
    ['links', 0, 'label'],
    ['works', 'atlas', 'highlights', 1],
    ['sections', 'top', 'ctas', 0, 'label'],
  ] as const)
    assert.deepEqual(parseFieldAddress(fieldAddress(...at)), at);
  assert.deepEqual(parseFieldAddress('works[2024].title'), ['works', '2024', 'title']);
});

test('parseFieldAddress refuses what no field is', () => {
  for (const bad of [
    'works.title',
    'identity[0',
    'identity.__proto__',
    'links[-1]',
    '',
    'a'.repeat(MAX_ADDRESS + 1),
    'identity..name',
    'Works[atlas]',
  ])
    assert.equal(parseFieldAddress(bad), null, bad);
});

test("the marks' other attributes: a copy made at runtime, a marker whose text the composition derives, and a control of the page's own", () => {
  assert.equal(COPY_ATTRIBUTE, 'data-studio-copy');
  assert.equal(DERIVED_ATTRIBUTE, 'data-studio-derived');
  assert.equal(CONTROL_ATTRIBUTE, 'data-studio-control');
});

test("referenceIndexed names the reference list an address indexes, which the public view filters, so an index there names no fixed place (the review's M10)", () => {
  const kinds: Record<string, string> = {
    selected: 'works',
    proof: 'evidence',
    when: 'chronology',
    facts: 'fun-facts',
  };
  const kindOf = (id: string) => kinds[id];
  const at = (address: string) => referenceIndexed(parseFieldAddress(address)!, kindOf);
  assert.equal(at('featured[0]'), 'featured');
  assert.equal(at('proof[2]'), 'proof');
  assert.equal(at('archive[1]'), 'archive');
  assert.equal(at('sections[selected].items[0]'), 'sections[selected].items');
  assert.equal(at('sections[proof].items[1]'), 'sections[proof].items');
  assert.equal(at('sections[when].items[0]'), 'sections[when].items');
  assert.equal(at('works[atlas].evidence[0]'), 'works[atlas].evidence');
  assert.equal(at('chronology[leipzig].works[0]'), 'chronology[leipzig].works');
  // A custom section's item lists evidence by id, filtered too (the fix-pass check's N4).
  assert.equal(at('sections[custom].items[0].evidence[1]'), 'sections[custom].items[0].evidence');
  assert.equal(at('sections[custom].items[0].title'), null);
  // A fun-facts section's items are its own lines of text; a record by its id is no index.
  assert.equal(at('sections[facts].items[0]'), null);
  assert.equal(at('works[atlas].highlights[1]'), null);
  assert.equal(at('works[atlas]'), null);
  assert.equal(at('links[0].label'), null);
  assert.equal(at('featured'), null);
});
