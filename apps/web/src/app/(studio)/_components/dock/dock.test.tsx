import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CatalogAxis } from '~/lib/studio/appearance';
import type { Selection } from '~/lib/studio/recipes';
import { appearanceCatalog } from '~/server/studio-appearance';
import { Dock, type DockProps } from './dock';
import { Tray } from './tray';

// The Look's dock and a setting's tray (Studio v1.1, §5.3.1–5.3.2).

// The packages' composition thumbnails compile with the classic JSX runtime, as pickers.test.tsx says.
Object.assign(globalThis, { React });

const catalog = appearanceCatalog();
const selection: Selection = {
  variant: 'editorial-evidence',
  colorScheme: 'warm-parchment',
  typography: 'humanist-ui',
  designLanguage: 'platform-neutral',
  displayMode: 'system',
};

const dockFixture: DockProps = {
  catalog,
  selection,
  locks: new Set<CatalogAxis>(),
  onLock: () => {},
  open: null,
  onOpen: () => {},
  roll: { onRoll: () => {}, disabledReason: null },
};

/** Each button's accessible name, in order: its aria-label, else its text. */
const buttonNames = (html: string) =>
  [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attrs, body]) => {
    const label = /aria-label="([^"]*)"/.exec(attrs!)?.[1];
    return (label ?? body!.replace(/<[^>]+>/g, ''))
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
  });

test('the dock is Roll, Looks, then the five settings in owner words, each with its value and a lock', () => {
  const html = renderToStaticMarkup(<Dock {...dockFixture} />);
  assert.deepEqual(buttonNames(html), [
    'Roll',
    'Looks',
    'Layout: Editorial Evidence',
    'Lock Layout',
    'Colors: Warm Parchment',
    'Lock Colors',
    'Fonts: Humanist UI',
    'Lock Fonts',
    'Style: Platform Neutral',
    'Lock Style',
    'Light & dark: System',
    'Lock Light & dark',
  ]);
  assert.match(html, /role="group" aria-label="Settings"/);
  assert.equal((html.match(/aria-pressed="false"/g) ?? []).length, 5);
});

test('a lock shows pressed, an open setting expanded, and a held Roll its reason', () => {
  const html = renderToStaticMarkup(
    <Dock
      {...dockFixture}
      locks={new Set<CatalogAxis>(['colorScheme'])}
      open="typography"
      roll={{ onRoll: () => {}, disabledReason: 'Everything is locked.' }}
    />,
  );
  assert.match(html, /aria-label="Lock Colors" aria-pressed="true"/);
  assert.match(
    html,
    /aria-expanded="true" aria-controls="studio-tray-typography"><span class="studio-dock__label">Fonts/,
  );
  assert.match(html, /aria-disabled="true" aria-describedby="studio-dock-roll-why"/);
  assert.match(html, /Everything is locked\./);
});

test("a lock is drawn as a padlock, open or shut, never a pin; a held Roll's reason is a visible tip, not a title", () => {
  const html = renderToStaticMarkup(
    <Dock
      {...dockFixture}
      locks={new Set<CatalogAxis>(['colorScheme'])}
      roll={{ onRoll: () => {}, disabledReason: 'Everything is locked.' }}
    />,
  );
  const locks = [
    ...html.matchAll(/<button[^>]*class="[^"]*studio-dock__lock[^"]*"[^>]*>(.*?)<\/button>/g),
  ];
  assert.equal(locks.length, 5);
  for (const [, icon] of locks) {
    assert.match(icon!, /<rect x="5" y="11"/, 'a padlock body');
    assert.doesNotMatch(icon!, /M9 3\.5h6/, 'not the pin');
  }
  // Shut for the locked one, open for the rest: their shackles differ.
  const shackles = new Set(locks.map(([, icon]) => /<path d="([^"]+)"/.exec(icon!)?.[1]));
  assert.equal(shackles.size, 2);
  // Roll's reason shows on focus or hover (§5.3.3): a tip beside it, which it's described by.
  assert.match(
    html,
    /<span id="studio-dock-roll-why" class="studio-dock__why" role="tooltip">Everything is locked\.<\/span>/,
  );
  assert.doesNotMatch(html, /class="[^"]*studio-dock__roll[^"]*"[^>]*title=/);
});

test("a retired value shows as its survivor, and one this build doesn't offer as what renders instead", () => {
  const retired = Object.entries(
    catalog.axes.find((entry) => entry.axis === 'designLanguage')?.aliases ?? {},
  )[0];
  if (retired) {
    const [old, survivor] = retired;
    const name = catalog.axes
      .find((entry) => entry.axis === 'designLanguage')!
      .options.find((each) => each.id === survivor)!.name;
    const html = renderToStaticMarkup(
      <Dock {...dockFixture} selection={{ ...selection, designLanguage: old }} />,
    );
    assert.ok(buttonNames(html).includes(`Style: ${name}`));
  }
  const gone = renderToStaticMarkup(
    <Dock {...dockFixture} selection={{ ...selection, colorScheme: 'no-such-scheme' }} />,
  );
  const fallback = catalog.axes.find((entry) => entry.axis === 'colorScheme')!;
  const shown = fallback.options.find((each) => each.id === fallback.fallback)!.name;
  assert.ok(buttonNames(gone).includes(`Colors: ${shown}`));
});

test("a value this build doesn't offer names what shows in its place, never a lowercase phrase", () => {
  const html = renderToStaticMarkup(
    <Dock {...dockFixture} selection={{ ...selection, variant: 'missing-variant' }} />,
  );
  const layout = catalog.axes.find((entry) => entry.axis === 'variant')!;
  const shown =
    layout.options.find((each) => each.id === layout.fallback)?.name ?? 'Fallback layout';
  assert.ok(buttonNames(html).includes(`Layout: ${shown}`), buttonNames(html).join(' | '));
  assert.doesNotMatch(html, /the fallback composition/);
});

test('a tray header has the setting, its value, About, Compare where it applies, and Close; the family is a menu that opens on All; no visitor switch', () => {
  const html = renderToStaticMarkup(
    <Tray
      axis="colorScheme"
      catalog={catalog}
      value="warm-parchment"
      selection={selection}
      onPick={() => {}}
      onClose={() => {}}
    />,
  );
  assert.match(html, /role="dialog" aria-modal="false"/);
  assert.match(
    html,
    /<h2[^>]*>Colors<\/h2><span class="studio-tray__value">Warm Parchment<\/span>/,
  );
  assert.match(html, /aria-label="About Colors" aria-expanded="false"/);
  assert.match(html, /class="studio-tray__about" hidden=""/);
  assert.match(html, /aria-label="Close"/);
  assert.doesNotMatch(html, />Compare</);
  assert.match(html, /<select[^>]*>.*?<option value="all" selected="">All families/s);
  assert.match(html, /placeholder="Search all \d+"/);
  assert.doesNotMatch(html, /studio-families"/, 'no chips in a tray');
  assert.doesNotMatch(html, /Let visitors choose/);
  const layout = renderToStaticMarkup(
    <Tray
      axis="variant"
      catalog={catalog}
      value="editorial-evidence"
      selection={selection}
      onPick={() => {}}
      onClose={() => {}}
      onCompare={() => {}}
    />,
  );
  assert.match(layout, />Compare</);
});

test('a tray shows names and drawings only (G6): one total, in its search, every picker searchable; no counts, no explanation lines, no font sizes, no tags', () => {
  const trays = (['variant', 'colorScheme', 'typography', 'designLanguage'] as const).map(
    (axis) =>
      [
        axis,
        renderToStaticMarkup(
          <Tray
            axis={axis}
            catalog={catalog}
            value={selection[axis]}
            selection={selection}
            onPick={() => {}}
            onClose={() => {}}
            onCompare={() => {}}
          />,
        ),
      ] as const,
  );
  for (const [axis, html] of trays) {
    // One total, the search's: "Search all N".
    assert.match(html, /placeholder="Search all \d+"/, `${axis}: a search`);
    const menu = /<select[^>]*>(.*?)<\/select>/s.exec(html)?.[1] ?? '';
    assert.doesNotMatch(menu, /\d/, `${axis}: the family menu counts nothing`);
    assert.doesNotMatch(html, /studio-group__count|studio-family__count/, `${axis}: no counts`);
    assert.doesNotMatch(html, /studio-group__why|studio-axis__hint/, `${axis}: no explanations`);
    assert.doesNotMatch(html, /\d+ KB/, `${axis}: no download sizes`);
    assert.doesNotMatch(html, /studio-scheme__tag/, `${axis}: no tags on the cards`);
    assert.doesNotMatch(
      html,
      /Shown as pictures here|Every composition you can use today|Not selectable yet/,
      `${axis}: no explanation lines`,
    );
  }
});
