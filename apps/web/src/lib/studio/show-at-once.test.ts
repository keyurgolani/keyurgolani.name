import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { contentShape } from '~/server/content-shape';
import { shownChange } from './show-at-once';

// Committed text shows at once (the owner's decision; Studio v1.1, §5.4.2): which committed text
// steps the frame can show before its reload, and at which address.

const shape = contentShape();
const BEFORE = `identity:
  name: Rowan Ito
  tagline: Draws calm maps.
works:
  - id: atlas
    title: Atlas
    medium: software
    summary: Charts the coast.
    highlights: [Shipped it, Kept it up]
  - id: beacon
    title: Beacon
    medium: software
sections:
  - id: about
    kind: lede
    body: Some **bold** words.
`;
const before = parse(BEFORE) as unknown;
const after = (from: string, to: string) => parse(BEFORE.replace(from, to)) as unknown;
/** The frame shows what the saved text holds, unless a test says otherwise. */
const rendered = (value: Record<string, string>) => (address: string) => value[address] ?? null;
const SHOWN = rendered({
  'identity.tagline': 'Draws calm maps.',
  'works[atlas].title': 'Atlas',
  'works[atlas].highlights[1]': 'Kept it up',
});
const change = (next: unknown, showing = SHOWN) =>
  shownChange({ before, after: next, shape, showing });

test('one plain-text field changed shows at once at its address, its was what the frame shows', () => {
  assert.deepEqual(change(after('tagline: Draws calm maps.', 'tagline: Draws calm charts.')), {
    field: 'identity.tagline',
    was: 'Draws calm maps.',
    text: 'Draws calm charts.',
  });
  // An item's field, by the record's id; a line of a text list, by its index.
  assert.deepEqual(change(after('title: Atlas', 'title: Atlas Two')), {
    field: 'works[atlas].title',
    was: 'Atlas',
    text: 'Atlas Two',
  });
  assert.deepEqual(change(after('[Shipped it, Kept it up]', '[Shipped it, Kept it going]')), {
    field: 'works[atlas].highlights[1]',
    was: 'Kept it up',
    text: 'Kept it going',
  });
});

test('was is what the frame shows after a first show, not the saved value', () => {
  const showing = rendered({ 'identity.tagline': 'Draws calm charts.' });
  assert.deepEqual(
    change(after('tagline: Draws calm maps.', 'tagline: Draws calm seas.'), showing),
    { field: 'identity.tagline', was: 'Draws calm charts.', text: 'Draws calm seas.' },
  );
  // What the frame shows nothing at waits for the reload.
  assert.equal(
    change(after('summary: Charts the coast.', 'summary: Charts it.'), rendered({})),
    null,
  );
});

test('Markdown, two fields, a key added or taken out, and a list changed wait for the reload', () => {
  assert.equal(change(after('Some **bold** words.', 'Some *other* words.')), null);
  const two = BEFORE.replace('tagline: Draws calm maps.', 'tagline: X').replace(
    'title: Atlas',
    'title: Y',
  );
  assert.equal(change(parse(two)), null);
  assert.equal(change(parse(BEFORE.replace('  tagline: Draws calm maps.\n', ''))), null);
  assert.equal(change(after('[Shipped it, Kept it up]', '[Kept it up, Shipped it]')), null);
  assert.equal(change(after('[Shipped it, Kept it up]', '[Shipped it, Kept it up, Grew]')), null);
  assert.equal(change(after('[Shipped it, Kept it up]', '[Shipped it]')), null);
  // Works moved: their order is a list's move.
  assert.equal(
    change(
      parse(
        BEFORE.replace(/  - id: atlas[\s\S]*?(?=  - id: beacon)/, '').replace(
          '    medium: software\nsections',
          '    medium: software\n  - id: atlas\n    title: Atlas\n    medium: software\n    summary: Charts the coast.\n    highlights: [Shipped it, Kept it up]\nsections',
        ),
      ),
    ),
    null,
  );
  assert.equal(change(before), null, 'nothing changed');
});
