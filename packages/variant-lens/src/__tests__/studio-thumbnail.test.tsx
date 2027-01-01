import assert from 'node:assert/strict';
import test from 'node:test';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mix, type StudioPalette } from '@portfolio/kit/studio-thumbnail';
import thumbnail from '../studio-thumbnail';

// Studio's thumbnail draws the lens: a chosen reason in the question's bar,
// and one grid under it with some of its records lit where they stand.

// tsx compiles JSX to React.createElement calls, so the test supplies React.
Object.assign(globalThis, { React });

const anchors = { canvas: '#f5ecdb', text: '#2b2520', accent: '#b85c32', secondary: '#4a5a40' };
const PALETTE: StudioPalette = {
  ...anchors,
  surface: mix(anchors.canvas, anchors.text, 0.06),
  rule: mix(anchors.canvas, anchors.text, 0.16),
  muted: mix(anchors.canvas, anchors.text, 0.42),
  strong: mix(anchors.canvas, anchors.text, 0.62),
};

const draw = () => renderToStaticMarkup(<svg>{thumbnail(PALETTE)}</svg>);
const boxes = () =>
  [
    ...draw().matchAll(
      /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"(?: rx="[\d.]+")? fill="([^"]+)"/g,
    ),
  ].map(([, x, y, w, h, fill]) => ({ x: +x!, y: +y!, w: +w!, h: +h!, fill: fill! }));

test('it is pure: the same palette draws the same picture, with no ids or text, inside its frame', () => {
  assert.equal(draw(), draw());
  assert.doesNotMatch(draw(), / id="|<text|<image|url\(/);
  for (const { x, y, w, h } of boxes())
    assert.ok(x >= 0 && y >= 0 && x + w <= 136 && y + h <= 85.1);
});

test('one reason is chosen in the bar, and lit cards stand among quiet ones in one even grid', () => {
  const all = boxes();
  const cards = all.filter(({ w, h }) => w === 28 && h === 10);
  assert.equal(cards.length, 12);
  assert.deepEqual([...new Set(cards.map(({ y }) => y))].length, 3);
  const fills = new Map<string, number>();
  for (const { fill } of cards) fills.set(fill, (fills.get(fill) ?? 0) + 1);
  assert.deepEqual([...fills.values()].sort(), [5, 7], 'some lit, the rest quiet');
  const top = Math.min(...cards.map(({ y }) => y));
  const chosen = all.filter(({ y, h, fill }) => fill === PALETTE.accent && y + h < top - 1);
  assert.equal(chosen.length, 1, 'one reason in the accent, over the grid');
});
