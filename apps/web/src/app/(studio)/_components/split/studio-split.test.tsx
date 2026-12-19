import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  HistoryButtons,
  StudioMark,
  cssLength,
  DeviceWidths,
  nextChoice,
  RadioChoices,
} from './studio-split';

// tsx compiles JSX to React.createElement calls, so the test supplies React.
Object.assign(globalThis, { React });

// The Appearance workspace's layout (owner direction, 2026-10-25; the design
// dossier's 3.1, 3.4, and 3.5): the rail's width and its keys, the sheet's
// snap points and when its content drags it, the APG radio group's arrows,
// and the markup both Studios lay out in.

/** Each native radio in `html`, by its option: its group's name, whether it's checked or off, and its name. */
const radiosIn = (html: string) =>
  [...html.matchAll(/data-option="([^"]+)"><input type="radio" ([^>]*)\/>/g)].map(
    ([, id, attrs]) => ({
      id: id!,
      group: /name="([^"]+)"/.exec(attrs!)?.[1],
      checked: /checked=""/.test(attrs!),
      disabled: /disabled=""/.test(attrs!),
      label: /aria-label="([^"]+)"/.exec(attrs!)?.[1],
    }),
  );

test("an APG radio group's arrows move and wrap, skip disabled options, and Home and End go to the ends", () => {
  const options = [{}, { disabled: true }, {}, {}];
  assert.equal(nextChoice(options, 0, 'ArrowRight'), 2, 'skips the disabled one');
  assert.equal(nextChoice(options, 3, 'ArrowDown'), 0, 'wraps forward');
  assert.equal(nextChoice(options, 0, 'ArrowLeft'), 3, 'wraps back');
  assert.equal(nextChoice(options, 2, 'ArrowUp'), 0);
  assert.equal(nextChoice(options, 2, 'Home'), 0);
  assert.equal(nextChoice(options, 0, 'End'), 3);
  assert.equal(nextChoice(options, 0, 'Tab'), null);
  assert.equal(nextChoice([], 0, 'ArrowRight'), null);
});

test('a radio group has one Tab stop, the checked option, and each option says whether it is checked', () => {
  const html = renderToStaticMarkup(
    <RadioChoices
      label="Composition"
      value="b"
      onChange={() => {}}
      options={[
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C', disabled: true },
      ]}
    />,
  );
  assert.match(html, /^<div role="radiogroup" class="studio-choices" aria-label="Composition">/);
  // Native radios in their labels: the browser gives the checked one the group's one Tab stop.
  const radios = radiosIn(html);
  assert.equal(new Set(radios.map(({ group }) => group)).size, 1, 'one name for the group');
  assert.deepEqual(
    radios.map(({ id, checked, disabled }) => [id, checked, disabled]),
    [
      ['a', false, false],
      ['b', true, false],
      ['c', false, true],
    ],
  );
  // Each instance names its own group, so two pickers of one axis never join (round 1's bug).
  const two = renderToStaticMarkup(
    <>
      <RadioChoices label="A" value="a" onChange={() => {}} options={[{ id: 'a', label: 'A' }]} />
      <RadioChoices label="B" value="a" onChange={() => {}} options={[{ id: 'a', label: 'A' }]} />
    </>,
  );
  const names = [...two.matchAll(/name="([^"]+)"/g)].map(([, each]) => each);
  assert.equal(new Set(names).size, 2);
});

test('the device widths are a radio group of the true widths, each with its device', () => {
  const html = renderToStaticMarkup(<DeviceWidths value="tablet" onChange={() => {}} />);
  assert.match(
    html,
    /role="radiogroup" class="studio-choices studio-segmented studio-dock-shell__widths" aria-label="Device width"/,
  );
  const shown = [...html.matchAll(/class="studio-dock-shell__width-label">(\d+)</g)].map(
    ([, width]) => width,
  );
  const widths = radiosIn(html).map(({ id, checked, label }, at) => [
    id,
    String(checked),
    label,
    shown[at],
  ]);
  assert.deepEqual(widths, [
    ['desktop', 'false', 'Desktop 1440 by 900', '1440'],
    ['tablet', 'true', 'Tablet 1024 by 768', '1024'],
    ['mobile', 'false', 'Mobile 390 by 844', '390'],
  ]);
});

test('undo and redo show their real disabled states and their shortcuts, and Studio names itself once', () => {
  const html = renderToStaticMarkup(
    <HistoryButtons canUndo canRedo={false} onUndo={() => {}} onRedo={() => {}} shortcut="⌘Z" />,
  );
  assert.match(html, /aria-label="Undo" aria-keyshortcuts="Meta\+Z" title="Undo">/);
  assert.match(
    html,
    /aria-label="Redo" aria-keyshortcuts="Meta\+Shift\+Z" title="Redo" disabled="">/,
  );
  assert.match(
    renderToStaticMarkup(<StudioMark tag="Demo" />),
    /<h1 class="studio-mark__name"><span class="studio-mark__first">Portfolio <\/span>Studio<\/h1><span class="studio-mark__tag">Demo<\/span>/,
  );
});

test("the fit's reserve reads in pixels whatever unit it's written in, so the frame never runs under the bottom bar", () => {
  assert.equal(cssLength('2.75rem', 16, 14), 44);
  assert.equal(cssLength(' 2.75rem', 32, 14), 88, 'at 200% text');
  assert.equal(cssLength('2em', 16, 14), 28);
  assert.equal(cssLength('40px', 16, 14), 40);
  assert.equal(cssLength('0px', 16, 14), 0);
  assert.equal(cssLength('', 16, 14), 0);
});
