import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DocumentName, DraftFinding } from '~/lib/studio/documents';
import { sourceOf } from '~/lib/studio/documents';
import { draft } from '~/lib/studio/test-support';
import type { ContentDrawer as Drawer } from './content-drawer';

// The Content drawer (Studio v1.1, §5.4.1): its list, and an entry open.

Object.assign(globalThis, { React });

// The drawer's fields import their stylesheet, which Next bundles: outside Next it resolves to
// an empty module, so the drawer loads after the hook, as shell-markup.test.tsx does it.
const EMPTY = pathToFileURL(
  join(dirname(createRequire(import.meta.url).resolve('server-only')), 'empty.js'),
).href;
registerHooks({
  resolve: (specifier, context, nextResolve) =>
    specifier.endsWith('.css')
      ? { url: EMPTY, shortCircuit: true }
      : nextResolve(specifier, context),
});
const loaded = import('./content-drawer');

const fileName = (name: DocumentName, format: 'yaml' | 'json') =>
  `${name}.${format === 'yaml' ? 'yml' : 'json'}`;

const PORTFOLIO = `schemaVersion: 3
locale: en
direction: ltr
identity:
  name: Rowan Test
  tagline: Draws calm maps.
  pronouns: they/them
sections:
  - id: about
    kind: lede
    title: About
    body: ""
  - id: now
    kind: now
    body: Writing.
`;

const BLANK_BODY: DraftFinding = {
  code: 'schema.invalid',
  severity: 'blocks-preview',
  document: 'portfolio',
  pointer: '/sections/0/body',
  line: 13,
  message: '/sections/0/body is blank.',
  remediation: 'Write the section.',
};

const saved = draft(5, PORTFOLIO, { diagnostics: [BLANK_BODY] });

/** No content schema: the entry draws no list, which list-editor.test.tsx covers. */
const NO_CONTENT = { portfolio: { kind: 'object', fields: [] }, sections: {} } as const;

async function render(route: React.ComponentProps<typeof Drawer>['route']) {
  const { ContentDrawer } = await loaded;
  return renderToStaticMarkup(
    <ContentDrawer
      content={NO_CONTENT}
      documents={sourceOf(saved)}
      draft={saved}
      fileName={fileName}
      readOnly={false}
      onEdit={() => {}}
      route={route}
      onRoute={() => {}}
      onFieldSection={() => {}}
    />,
  );
}

test("the list shows each entry's name, summary and a findings mark, and nothing of its fields", async () => {
  const html = await render({ kind: 'list' });
  assert.match(html, /<input[^>]*type="search"[^>]*placeholder="Find a field"/);
  const entries = [...html.matchAll(/class="studio-drawer__entry-name">([^<]+)</g)].map(
    ([, name]) => name,
  );
  assert.deepEqual(entries, ['You', 'Works', 'Evidence', 'Chronology', 'About', 'Now']);
  assert.match(html, /class="studio-drawer__entry-summary">Rowan Test</);
  // About holds the blank body's finding: its mark, with its count in words for a reader.
  assert.match(html, /About<\/span>.*?class="studio-drawer__mark"[^>]*>1<.*?1 finding/s);
  assert.doesNotMatch(html, /<textarea|data-pointer="\/identity\/name"/, 'no field in the list');
});

test('an entry shows its findings first, then its most-used fields, then More fields closed', async () => {
  const html = await render({ kind: 'entry', key: 'section:about' });
  assert.match(html, /All sections/);
  const findings = html.indexOf('studio-drawer__findings');
  const body = html.indexOf('data-pointer="/sections/0/body"');
  const more = html.indexOf('<details class="studio-drawer__more"');
  assert.ok(findings > 0 && findings < body, 'findings first');
  assert.ok(body > 0 && body < more, 'the most-used field before More fields');
  assert.match(html, /<details class="studio-drawer__more"><summary>More fields<\/summary>/);
  assert.doesNotMatch(html, /data-pointer="\/identity\//, "only this entry's fields");
  // You's Name and Tagline first, Pronouns under More fields.
  const you = await render({ kind: 'entry', key: 'you' });
  const name = you.indexOf('data-pointer="/identity/name"');
  const pronouns = you.indexOf('data-pointer="/identity/pronouns"');
  const youMore = you.indexOf('<details class="studio-drawer__more"');
  assert.ok(name > 0 && name < youMore && youMore < pronouns, 'Pronouns under More fields');
});

test('no finding is focusable as rendered: Show the problems makes the first one so for its move alone', async () => {
  const html = await render({ kind: 'entry', key: 'section:about' });
  const items = [
    ...html.matchAll(/<ul class="studio-drawer__findings"[^>]*>(.*?)<\/ul>/gs),
  ].flatMap(([, list]) => [...list!.matchAll(/<li [^>]*>/g)].map(([tag]) => tag));
  assert.equal(items.length, 1);
  for (const item of items) assert.doesNotMatch(item, /tabindex/);
});

test("a finding whose item is gone from the working text shows on You, where the document's own notes are", async () => {
  const { ContentDrawer } = await loaded;
  // The saved draft's finding is on a section the working text no longer has.
  const working = sourceOf(draft(6, PORTFOLIO.replace(/  - id: about[\s\S]*?(?=  - id: now)/, '')));
  const html = renderToStaticMarkup(
    <ContentDrawer
      content={NO_CONTENT}
      documents={working}
      draft={saved}
      fileName={fileName}
      readOnly={false}
      onEdit={() => {}}
      route={{ kind: 'list' }}
      onRoute={() => {}}
      onFieldSection={() => {}}
    />,
  );
  assert.match(html, /You<\/span>.*?class="studio-drawer__mark"[^>]*>1</s);
});

test("in Demo, which publishes nothing, a finding never says what it blocks; the owner's does", async () => {
  const { ContentDrawer } = await loaded;
  const drawn = (publishes: boolean) =>
    renderToStaticMarkup(
      <ContentDrawer
        content={NO_CONTENT}
        documents={sourceOf(saved)}
        draft={saved}
        fileName={fileName}
        readOnly={false}
        onEdit={() => {}}
        route={{ kind: 'entry', key: 'section:about' }}
        onRoute={() => {}}
        onFieldSection={() => {}}
        publishes={publishes}
      />,
    );
  assert.match(drawn(true), /Blocks preview and publishing/);
  const demo = drawn(false);
  assert.match(demo, /The body is blank/);
  assert.doesNotMatch(demo, /Blocks|publishing/);
});
