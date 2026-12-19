import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  editorKey,
  InPlaceEditor,
  LONG_ROWS,
  placeEditor,
  type InPlaceEditorProps,
} from './in-place-editor';

// The in-place editor (Studio v1.1, §5.4.2): its title, its field, its keys, its alert, its place
// beside the piece, and its sheet on a phone.

Object.assign(globalThis, { React });

const BOX = { x: 40, y: 100, width: 200, height: 24 };
const props = (over: Partial<InPlaceEditorProps> = {}): InPlaceEditorProps => ({
  label: 'Tagline',
  value: 'Maps and tides',
  long: false,
  box: BOX,
  phone: false,
  error: null,
  onDone: () => {},
  onCancel: () => {},
  ...over,
});
const html = (over?: Partial<InPlaceEditorProps>) =>
  renderToStaticMarkup(<InPlaceEditor {...props(over)} />);
const key = (
  key: string,
  mods: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>> = {},
) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

test("the editor's title is the field's label, and a single-line field is a text input with Done and Cancel", () => {
  const out = html();
  assert.match(
    out,
    /<label id="[^"]+-title" class="studio-inplace__title" for="[^"]+-field">Tagline<\/label>/,
  );
  assert.match(out, /<input [^>]*type="text"[^>]*value="Maps and tides"/);
  assert.equal(out.includes('<textarea'), false);
  assert.match(out, />Cancel<\/button>/);
  assert.match(out, /<button type="submit" class="studio-button">Done<\/button>/);
  assert.match(out, /role="dialog" aria-modal="false"/);
});

test('a long field is a box of at least 8 rows', () => {
  const out = html({ long: true, label: 'Body', value: 'Some **bold** words.' });
  assert.match(out, new RegExp(`<textarea [^>]*rows="${LONG_ROWS}"`));
  assert.ok(LONG_ROWS >= 8);
  assert.match(out, />Some \*\*bold\*\* words\.<\/textarea>/);
});

test('Enter is Done on a line; on a long field Enter is a newline and Ctrl or Cmd+Enter is Done; Escape is Cancel', () => {
  assert.equal(editorKey(key('Enter'), false), 'done');
  assert.equal(editorKey(key('Enter'), true), null);
  assert.equal(editorKey(key('Enter', { ctrlKey: true }), true), 'done');
  assert.equal(editorKey(key('Enter', { metaKey: true }), true), 'done');
  assert.equal(editorKey(key('Enter', { shiftKey: true }), false), null);
  assert.equal(editorKey(key('Escape'), false), 'cancel');
  assert.equal(editorKey(key('Escape'), true), 'cancel');
  assert.equal(editorKey(key('a'), false), null);
});

test("a key that ends an input method's composition is the composition's, never Done or Cancel (the review's M2)", () => {
  assert.equal(editorKey(key('Enter'), false, true), null);
  assert.equal(editorKey(key('Enter', { ctrlKey: true }), true, true), null);
  assert.equal(editorKey(key('Escape'), false, true), null);
  assert.equal(editorKey(key('Enter'), false, false), 'done');
});

test('an edit the text refused shows beside the field as an alert, and the field says it', () => {
  const out = html({ error: 'This list is written in a way the list editor can’t change.' });
  assert.match(out, /<p id="([^"]+)-error" class="studio-inplace__error" role="alert">This list/);
  assert.match(out, /aria-invalid="true" aria-describedby="[^"]+-error"/);
});

test('on a phone it is a modal sheet, a dialog element', () => {
  const out = html({ phone: true });
  assert.match(
    out,
    /^<dialog class="studio-inplace studio-inplace--sheet" aria-labelledby="[^"]+-title">/,
  );
  assert.equal(out.includes('role="dialog"'), false);
});

test('it sits below the piece when it fits in the stage, else above it, clamped inside the stage', () => {
  const size = { width: 320, height: 140 };
  const stage = { width: 800, height: 600 };
  assert.deepEqual(placeEditor(BOX, size, stage), { x: 40, y: 132 });
  assert.deepEqual(placeEditor({ ...BOX, y: 520 }, size, stage), { x: 40, y: 372 });
  // Past the stage's end, it moves in; at its top with no room above, it stays below, clamped.
  assert.deepEqual(placeEditor({ ...BOX, x: 700 }, size, stage), { x: 480, y: 132 });
  assert.deepEqual(placeEditor({ x: 0, y: 10, width: 10, height: 580 }, size, stage), {
    x: 0,
    y: 460,
  });
});
