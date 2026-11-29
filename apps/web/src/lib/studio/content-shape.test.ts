import test from 'node:test';
import assert from 'node:assert/strict';
import { composeSchemas, references } from '@portfolio/schema';
import { contentShape } from '~/server/content-shape';
import { REFERENCE_PLACES, referenceAt, shapeAt, type ContentShape } from './content-shape';

// Where a reference sits and what it names (Studio v1.1, §5.4.5): the validator's own list,
// so a list editor's chooser offers the right items and a removal finds who points at one.

/** A portfolio with one of each reference the validator resolves. */
const EVERY_REFERENCE = {
  schemaVersion: 3,
  locale: 'en',
  direction: 'ltr',
  identity: { name: 'Rowan' },
  signature: 'atlas',
  featured: ['beacon'],
  proof: ['award'],
  archive: ['compass'],
  works: [
    { id: 'atlas', title: 'Atlas', medium: 'software', evidence: ['award'] },
    { id: 'beacon', title: 'Beacon', medium: 'software' },
    { id: 'compass', title: 'Compass', medium: 'software' },
  ],
  evidence: [{ id: 'award', type: 'award', title: 'An award' }],
  chronology: [
    { id: 'first', kind: 'role', title: 'First', period: { start: '2020' } },
    {
      id: 'second',
      kind: 'role',
      title: 'Second',
      period: { start: '2022' },
      branchesFrom: 'first',
      mergesInto: 'first',
      works: ['atlas'],
    },
  ],
  sections: [
    { id: 'shown-works', kind: 'works', items: ['atlas'] },
    { id: 'shown-evidence', kind: 'evidence', items: ['award'] },
    { id: 'shown-chronology', kind: 'chronology', items: ['first'] },
    {
      id: 'shown-custom',
      kind: 'custom',
      title: 'More',
      items: [{ title: 'One', evidence: ['award'] }],
    },
  ],
};

test('REFERENCE_PLACES names every reference the validator resolves', () => {
  const parsed = composeSchemas().PortfolioSchema.parse(EVERY_REFERENCE);
  const found = references(
    parsed,
    (parsed.sections ?? []).map(() => true),
  ).filter(({ target }) => target !== 'media');
  assert.ok(found.length >= 12, `${found.length} references`);
  for (const reference of found) {
    assert.equal(
      referenceAt(EVERY_REFERENCE, reference.path),
      reference.target,
      reference.path.join('/'),
    );
  }
  // And no place is a guess: each names at least one reference here.
  for (const place of REFERENCE_PLACES) {
    assert.ok(
      found.some((reference) => {
        const matched = referenceAt(EVERY_REFERENCE, reference.path);
        return matched === place.to && reference.path.length === place.path.length;
      }),
      place.path.join('/'),
    );
  }
  assert.equal(referenceAt(EVERY_REFERENCE, ['works', 0, 'title']), null);
});

test('shapeAt reads a section by its kind, and a list item by its list', () => {
  const shape: ContentShape = {
    portfolio: {
      kind: 'object',
      fields: [
        {
          key: 'sections',
          label: 'Sections',
          required: false,
          shape: { kind: 'file' },
        },
        {
          key: 'featured',
          label: 'Featured',
          required: false,
          shape: { kind: 'list', of: { kind: 'ref', to: 'work' } },
        },
      ],
    },
    sections: {
      works: {
        kind: 'object',
        fields: [
          {
            key: 'items',
            label: 'Items',
            required: true,
            shape: { kind: 'list', of: { kind: 'ref', to: 'work' } },
          },
        ],
      },
    },
  };
  assert.deepEqual(shapeAt(shape, EVERY_REFERENCE, '/featured'), {
    kind: 'list',
    of: { kind: 'ref', to: 'work' },
  });
  assert.deepEqual(shapeAt(shape, EVERY_REFERENCE, '/featured/0'), { kind: 'ref', to: 'work' });
  assert.deepEqual(shapeAt(shape, EVERY_REFERENCE, '/sections/0/items'), {
    kind: 'list',
    of: { kind: 'ref', to: 'work' },
  });
  assert.equal(
    shapeAt(shape, EVERY_REFERENCE, '/sections/1/items'),
    null,
    'no evidence shape here',
  );
  assert.equal(shapeAt(shape, EVERY_REFERENCE, '/nothing'), null);
});

test("a work's medium is text that suggests the platform's media, an extension's own accepted too", () => {
  const medium = shapeAt(contentShape(), {}, '/works/0/medium');
  assert.equal(medium?.kind, 'text');
  assert.ok((medium as { suggest?: readonly string[] }).suggest?.includes('software'));
});
