import test from 'node:test';
import assert from 'node:assert/strict';
import { SECTION_KEY, SECTIONS, sectionFor } from './sections';

// Studio v1.1's three sections (§5.1), and the task names a link or a tab kept from before.

test('a fresh tab lands on Look; a named or kept section wins; legacy task names still land (OWN-3)', () => {
  assert.deepEqual(sectionFor('', null), { section: 'look', open: null });
  assert.deepEqual(sectionFor('history', 'content'), { section: 'history', open: null });
  assert.deepEqual(sectionFor('', 'content'), { section: 'content', open: null });
  for (const legacy of ['appearance']) assert.equal(sectionFor(legacy, null).section, 'look');
  for (const legacy of ['case-studies', 'media', 'site'])
    assert.equal(sectionFor(legacy, null).section, 'content');
  assert.deepEqual(sectionFor('validation', null), { section: 'look', open: 'checks' });
  assert.deepEqual(sectionFor('nowhere', 'nonsense'), { section: 'look', open: null });
  // A task name a tab kept from before v1.1 lands the same way.
  assert.deepEqual(sectionFor('', 'appearance'), { section: 'look', open: null });
  assert.deepEqual(sectionFor('', 'media'), { section: 'content', open: null });
});

test('the sections are Look, Content and History, kept under a studio key', () => {
  assert.deepEqual(
    SECTIONS.map(({ id, label }) => `${id}:${label}`),
    ['look:Look', 'content:Content', 'history:History'],
  );
  assert.equal(SECTION_KEY, 'studio.section');
});
