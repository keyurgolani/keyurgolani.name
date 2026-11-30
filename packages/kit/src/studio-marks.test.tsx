import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addressFor, fieldMark, itemMark, Mark, markProps } from './studio-marks';

// tsx compiles JSX to React.createElement calls, so the test supplies React.
Object.assign(globalThis, { React });

// A composition's marks for Studio's click to edit (contract 2.2, Studio v1.1, §5.4.2): an
// attribute in a preview render, nothing at all in a public one.

const pub = {};
const pre = { marks: true } as const;

test('in a public render the helpers add nothing: the HTML is what it was', () => {
  assert.equal(
    renderToStaticMarkup(
      <p {...fieldMark(pub, 'identity', 'name')}>
        <Mark input={pub} at={['identity', 'pronouns']}>
          she/her
        </Mark>
      </p>,
    ),
    '<p>she/her</p>',
  );
  assert.deepEqual(itemMark(pub, 'links', 0), {});
  assert.equal(addressFor(pub, 'links', 0), null);
  assert.deepEqual(markProps(null), {});
  assert.deepEqual(markProps(null, null), {});
});

test('in a preview render they mark the element with its address, and Mark wraps mixed text in a span', () => {
  assert.equal(
    renderToStaticMarkup(
      <p {...fieldMark(pre, 'identity', 'name')}>
        <Mark input={pre} at={['identity', 'pronouns']}>
          she/her
        </Mark>
      </p>,
    ),
    '<p data-studio-field="identity.name"><span data-studio-field="identity.pronouns">she/her</span></p>',
  );
  assert.deepEqual(itemMark(pre, 'links', 0), { 'data-studio-item': 'links[0]' });
  assert.deepEqual(fieldMark(pre, 'works', 'atlas', 'highlights', 1), {
    'data-studio-field': 'works[atlas].highlights[1]',
  });
  // A client island takes the address from its server parent, as text.
  assert.equal(addressFor(pre, 'links', 0), 'links[0]');
  assert.deepEqual(markProps('links[0].label', 'links[0]'), {
    'data-studio-field': 'links[0].label',
    'data-studio-item': 'links[0]',
  });
});
