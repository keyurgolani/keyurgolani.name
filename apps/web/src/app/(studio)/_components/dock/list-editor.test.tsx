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

test("an item list's rows are summaries that open; an open row shows its most-used fields first, then what it holds, Add a field for the rest, its id under More fields, a list inside it this editor again", async () => {
  const { contentShape } = await import('~/server/content-shape');
  const { ListRowsContext } = await import('./list-editor');
  const content = contentShape();
  const highlighted = parseSource(
    TEXT.replace('    title: Beacon\n', '    title: Beacon\n    highlights: [Shipped it]\n'),
    'yaml',
  );
  assert.ok(highlighted.ok);
  const html = renderToStaticMarkup(
    <ListRowsContext.Provider
      value={{
        content,
        open: new Set(['/works/1']),
        setOpen: () => {},
        remap: () => {},
        findingCounts: new Map([['/works/2', 2]]),
        refused: () => {},
      }}
    >
      <ListEditor
        document={document}
        data={highlighted.data}
        pointer="/works"
        label="Works"
        shape={content.portfolio.fields.find(({ key }) => key === 'works')!.shape as never}
        readOnly={false}
        onEdit={() => {}}
      />
    </ListRowsContext.Provider>,
  );
  const opens = [
    ...html.matchAll(
      /data-control="open" aria-expanded="(true|false)"[^>]*>.*?class="studio-list__title">([^<]+)</g,
    ),
  ].map(([, open, title]) => `${title}:${open}`);
  assert.deepEqual(opens, ['Atlas:false', 'Beacon:true', 'Compass:false']);
  const title = html.indexOf('data-pointer="/works/1/title"');
  const highlights = html.indexOf(
    '<fieldset class="studio-list" data-pointer="/works/1/highlights"',
  );
  const add = html.indexOf('>Add a field</label>');
  const more = html.indexOf('<details class="studio-drawer__more"');
  const id = html.indexOf('data-pointer="/works/1/id"');
  assert.ok(
    title > 0 && title < highlights && highlights < add && add < more && more < id,
    'Title first, then Highlights, which it holds, then Add a field, then its Id under More fields',
  );
  // An empty field waits in Add a field; a software work's chooser offers no music field.
  assert.doesNotMatch(html, /data-pointer="\/works\/1\/role"/);
  assert.match(html, /<option value="role">Role<\/option>/);
  assert.doesNotMatch(html, /<option value="artist">/);
  assert.doesNotMatch(html, /data-pointer="\/works\/0\/title"/, 'a closed row draws no field');
  // Compass's row carries its findings' count, said in words for a reader.
  assert.match(
    html,
    /Compass<\/span><span class="studio-drawer__mark" aria-hidden="true">2<\/span><span class="studio-visually-hidden">, 2 findings/,
  );
  assert.match(html, /aria-label="Add to Works"/);
});

test("a record named by no list or section, or private, says it's not on the page", async () => {
  const { contentShape } = await import('~/server/content-shape');
  const { shapeAt } = await import('~/lib/studio/content-shape');
  const { ListRowsContext } = await import('./list-editor');
  const records = parseSource(
    `${TEXT}evidence:
  - id: prize
    type: award
    title: A prize
  - id: quiet
    type: testimonial
    visibility: private
    statement: Eager.
  - id: alone
    type: award
    title: Alone
proof: [prize]
`,
    'yaml',
  );
  assert.ok(records.ok);
  const content = contentShape();
  const html = renderToStaticMarkup(
    <ListRowsContext.Provider
      value={{
        content,
        open: new Set<string>(),
        setOpen: () => {},
        remap: () => {},
        findingCounts: new Map(),
        refused: () => {},
      }}
    >
      <ListEditor
        document={{ format: 'yaml', sourceText: '' }}
        data={records.data}
        pointer="/evidence"
        label="All evidence"
        shape={
          shapeAt(content, records.data, '/evidence') as Parameters<typeof ListEditor>[0]['shape']
        }
        readOnly={false}
        onEdit={() => {}}
      />
    </ListRowsContext.Provider>,
  );
  const rows = [...html.matchAll(/data-control="open"[^>]*>([\s\S]*?)<\/button>/g)].map(
    ([, inner]) => (inner ?? '').replace(/<[^>]+>/g, ''),
  );
  assert.equal(rows.length, 3);
  assert.ok(!rows[0]!.includes('Not on the page'), rows[0]);
  assert.ok(rows[1]!.includes('Not on the page'), rows[1]);
  assert.ok(rows[2]!.includes('Not on the page'), rows[2]);
});

test("each row's buttons say in their tooltip what their name says, never less (Phase 4, B4a: the hover title-only cell)", () => {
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
  const pairs = [...html.matchAll(/aria-label="([^"]+)" title="([^"]+)"/g)];
  assert.ok(pairs.length >= 6, `${pairs.length} titled buttons`);
  for (const [, name, title] of pairs) assert.equal(title, name);
});
