import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIELD_ATTRIBUTE,
  fieldAddress,
  ITEM_ATTRIBUTE,
  MAX_ADDRESS,
  parseFieldAddress,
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
