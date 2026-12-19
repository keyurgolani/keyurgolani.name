import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { modeFits } from '~/lib/demo/url-state';
import type { CatalogAxis } from '~/lib/studio/appearance';
import { offeredRecipes, type Selection } from '~/lib/studio/recipes';
import { schemeModesOf } from '~/lib/studio/roll';
import { appearanceCatalog } from '~/server/studio-appearance';
import { LooksTray } from './looks-tray';

// Looks (Studio v1.1, §5.3.5): Your look, the curated looks this build can show, and Roll a new
// look, drawn without a frame or a font.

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

const names = (html: string) =>
  [...html.matchAll(/<span class="studio-look__name">([^<]+)<\/span>/g)].map(([, name]) => name);

test("Looks shows the curated looks the owner's catalog can show, Your look first and Roll a new look last", () => {
  const html = renderToStaticMarkup(
    <LooksTray
      catalog={catalog}
      selection={selection}
      locks={new Set<CatalogAxis>()}
      onApply={() => {}}
      onRoll={() => {}}
      onClose={() => {}}
    />,
  );
  const modes = schemeModesOf(catalog);
  const offered = offeredRecipes(catalog, (each) =>
    modeFits(modes, each.colorScheme, each.displayMode),
  );
  assert.ok(offered.length >= 9, `${offered.length} curated looks`);
  const shown = names(html);
  assert.equal(shown[0], 'Your look');
  assert.equal(shown.at(-1), 'Roll a new look');
  assert.deepEqual(
    shown.slice(1, -1),
    offered.map((each) => each.name),
  );
  assert.match(html, /aria-current="true"[^>]*>.*?Your look/s);
  // Drawn, never framed, and no font loads: tiles, no iframe, link or font face. A type still is
  // an image, or "Aa" in a system pack's own stack, which the device has (nothing to fetch).
  assert.doesNotMatch(html, /<iframe|@font-face|<link/);
  const systemStacks = new Set(
    catalog.axes
      .find(({ axis }) => axis === 'typography')!
      .options.flatMap((option) =>
        option.specimen?.kind === 'type' && option.specimen.source === 'system'
          ? [option.specimen.display]
          : [],
      ),
  );
  const styles = [...html.matchAll(/style="([^"]*)"/g)].map(([, style]) =>
    style!
      .replace(/&quot;/g, '"')
      .replace(/&#x27;/g, "'")
      .replace(/&amp;/g, '&'),
  );
  for (const [, stack] of styles.flatMap((style) => [...style.matchAll(/font-family:([^;]+)/g)])) {
    const named = stack!.trim();
    assert.ok(
      [...systemStacks].some((each) => each.replace(/\s+/g, '') === named.replace(/\s+/g, '')),
      `${named} is a system pack's stack`,
    );
  }
  assert.ok((html.match(/class="studio-thumb"/g) ?? []).length >= offered.length + 1);
});

test('a held Roll says why on its card', () => {
  const html = renderToStaticMarkup(
    <LooksTray
      catalog={catalog}
      selection={selection}
      locks={
        new Set<CatalogAxis>([
          'variant',
          'colorScheme',
          'typography',
          'designLanguage',
          'displayMode',
        ])
      }
      onApply={() => {}}
      onRoll={() => {}}
      rollDisabledReason="Everything is locked."
      onClose={() => {}}
    />,
  );
  assert.match(html, /aria-disabled="true" title="Everything is locked\."/);
});

test("each look's card draws its palette, its layout's tile and its type still, with no frame and no font", () => {
  const html = renderToStaticMarkup(
    <LooksTray
      catalog={catalog}
      selection={selection}
      locks={new Set<CatalogAxis>()}
      onApply={() => {}}
      onRoll={() => {}}
      onClose={() => {}}
    />,
  );
  const cards = [...html.matchAll(/<button[^>]*class="studio-look"[^>]*>(.*?)<\/button>/gs)].map(
    ([, body]) => body!,
  );
  assert.ok(cards.length > 1);
  for (const card of cards) {
    assert.match(card, /class="studio-look__art"/, 'its tile');
    assert.match(card, /class="studio-look__still"[^>]*>.*?studio-type__aa/s, 'its type still');
  }
  assert.doesNotMatch(html, /<iframe|<link|@font-face/, 'no frame and no font');
});
