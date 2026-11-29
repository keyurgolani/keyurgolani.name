import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseSource } from '@portfolio/schema';
import { ListEditor } from './list-editor';

// One editor for every list (Studio v1.1, §5.4.5): a text list, one line per item; a reference
// list, rows by title and a chooser of the items not listed.

Object.assign(globalThis, { React });

const TEXT = `schemaVersion: 3
locale: en
direction: ltr
identity:
  name: Rowan
works:
  - id: atlas
    title: Atlas
    medium: software
  - id: beacon
    title: Beacon
    medium: software
  - id: compass
    title: Compass
    medium: software
featured: [beacon]
sections:
  - kind: fun-facts
    id: off-the-page
    items:
      - Bakes bread
      - Climbs walls
`;
const document = { format: 'yaml' as const, sourceText: TEXT };
const parsed = parseSource(TEXT, 'yaml');
assert.ok(parsed.ok);
const data = parsed.data;

test('a text list is one line per item with Move up, Move down and Remove each', () => {
  const html = renderToStaticMarkup(
    <ListEditor
      document={document}
      data={data}
      pointer="/sections/0/items"
      label="Items"
      shape={{ kind: 'list', of: { kind: 'text', long: false } }}
      readOnly={false}
      onEdit={() => {}}
    />,
  );
  const values = [...html.matchAll(/<input[^>]*value="([^"]*)"/g)].map(([, value]) => value);
  assert.deepEqual(values, ['Bakes bread', 'Climbs walls']);
  for (const name of [
    'Move Bakes bread up',
    'Move Bakes bread down',
    'Remove Bakes bread',
    'Move Climbs walls down',
  ])
    assert.match(html, new RegExp(`aria-label="${name}"`), name);
  assert.match(html, /aria-label="Add a line to Items"/);
  // The handle is for a pointer alone: the buttons are the keyboard's way.
  assert.match(html, /class="studio-list__handle"[^>]*aria-hidden="true"/);
});

test('a reference list shows titles, never ids, and its chooser offers only items not listed', () => {
  const html = renderToStaticMarkup(
    <ListEditor
      document={document}
      data={data}
      pointer="/featured"
      label="Featured"
      shape={{ kind: 'list', of: { kind: 'ref', to: 'work' } }}
      readOnly={false}
      onEdit={() => {}}
    />,
  );
  assert.match(html, /class="studio-list__title">Beacon</);
  assert.doesNotMatch(html, />beacon</);
  const chooser =
    /<select[^>]*aria-label="Add to Featured"[^>]*>(.*?)<\/select>/s.exec(html)?.[1] ?? '';
  const offered = [...chooser.matchAll(/<option value="([^"]+)">([^<]+)</g)].map(
    ([, id, title]) => `${id}:${title}`,
  );
  assert.deepEqual(offered, ['atlas:Atlas', 'compass:Compass']);
});

test("a reference list's chooser says when there's nothing to choose, and when everything is listed", () => {
  const render = (pointer: string, label: string, to: 'work' | 'evidence') =>
    renderToStaticMarkup(
      <ListEditor
        document={document}
        data={data}
        pointer={pointer}
        label={label}
        shape={{ kind: 'list', of: { kind: 'ref', to } }}
        readOnly={false}
        onEdit={() => {}}
      />,
    );
  assert.match(
    render('/proof', 'Proof', 'evidence'),
    /<select[^>]*disabled=""[^>]*>.*?There&#x27;s no evidence yet</s,
  );
  const all = parseSource(
    TEXT.replace('featured: [beacon]', 'featured: [atlas, beacon, compass]'),
    'yaml',
  );
  assert.ok(all.ok);
  const html = renderToStaticMarkup(
    <ListEditor
      document={document}
      data={all.data}
      pointer="/featured"
      label="Featured"
      shape={{ kind: 'list', of: { kind: 'ref', to: 'work' } }}
      readOnly={false}
      onEdit={() => {}}
    />,
  );
  assert.match(html, /Every work is listed/);
});
