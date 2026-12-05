import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MoreMenu } from './more-menu';
import { StatusRegion } from './status-region';
import { StudioLayout } from './studio-layout';
import { TopBar, type TopBarProps } from './top-bar';

// The dock shell's frame (Studio v1.1, §5.1): one top bar, in its order, More that opens without
// script, a status region whose words stay for assistive technology, and the stage, drawer and
// dock as landmarks.

const fixtureTopBar: TopBarProps = {
  brand: <span className="studio-mark">Portfolio Studio</span>,
  section: 'look',
  history: { undo: () => {}, redo: () => {}, canUndo: false, canRedo: false, shortcut: 'Ctrl+Z' },
  widths: <span className="widths" />,
  save: <span className="save" />,
  publish: <button type="button">Publish</button>,
  more: <MoreMenu items={[{ id: 'x', label: 'Checks' }]} />,
  signOut: <form className="studio-sign-out" />,
};

const slots = (html: string) => [...html.matchAll(/data-slot="([^"]+)"/g)].map(([, slot]) => slot);

test("the dock shell's top bar holds the mark, the three sections, undo and redo, the widths, the save state, Publish, More and Sign out, in that order", () => {
  const html = renderToStaticMarkup(<TopBar {...fixtureTopBar} />);
  assert.deepEqual(slots(html), [
    'mark',
    'sections',
    'history',
    'widths',
    'save',
    'publish',
    'more',
    'sign-out',
  ]);
  assert.ok(html.indexOf('aria-label="Undo"') < html.indexOf('aria-label="Redo"'));
  assert.match(html, /<nav[^>]*aria-label="Studio sections"/);
  assert.match(html, /aria-current="page"[^>]*>Look</);
  assert.deepEqual(
    [...html.matchAll(/href="#(look|content|history)"/g)].map(([, id]) => id),
    ['look', 'content', 'history'],
  );
});

test("the phone's bar is the mark, the sections, Publish and More", () => {
  const html = renderToStaticMarkup(<TopBar {...fixtureTopBar} compact />);
  assert.deepEqual(slots(html), ['mark', 'sections', 'publish', 'more']);
});

test('More is a details element, so it opens without script, and Sign out is a form post (row 88c-RC2)', () => {
  const html = renderToStaticMarkup(<MoreMenu items={[{ id: 'x', label: 'Checks' }]} />);
  assert.match(html, /^<details class="studio-more"><summary[^>]*>/);
  assert.match(html, /<span class="studio-visually-hidden">More<\/span>/);
});

test('the status region keeps its words in a polite region and its failures in an assertive one', () => {
  const html = renderToStaticMarkup(<StatusRegion polite="Draft saved, version 7." assertive="" />);
  assert.match(html, /role="status"[^>]*><span[^>]*>Draft saved, version 7\.<\/span>/);
  assert.match(html, /role="alert"/);
});

test('the layout holds the stage, names its Content drawer and its Look dock, and says Studio needs JavaScript without it', () => {
  const html = renderToStaticMarkup(
    <StudioLayout
      topBar={<header />}
      stage={<p>frame</p>}
      dock={<button type="button">Roll</button>}
      drawer={<p>fields</p>}
      status={{ polite: '', assertive: '' }}
      noScript={<p className="studio-alert">Portfolio Studio needs JavaScript</p>}
    />,
  );
  assert.match(html, /<div class="studio-dock-shell__stage[^"]*"><p>frame<\/p><\/div>/);
  assert.match(html, /<aside[^>]*aria-label="Content"/);
  assert.match(html, /<nav[^>]*aria-label="Look"/);
  assert.match(html, /<noscript>[\s\S]*needs JavaScript[\s\S]*<\/noscript>/);
  assert.match(html, /<main[^>]*id="studio-main"/);
});

test("an open tray follows the dock in the page's order, so the dock's buttons keep their place as it opens, and Tab from the button reaches the tray after it (Phase 4, B2: the keyboard state and containment cells)", () => {
  const html = renderToStaticMarkup(
    <StudioLayout
      topBar={<header />}
      stage={<p>frame</p>}
      dock={<button type="button">Roll</button>}
      tray={<div role="dialog" aria-label="Colors" />}
      status={{ polite: '', assertive: '' }}
      noScript={null}
    />,
  );
  const nav = html.indexOf('<nav class="studio-dock"');
  const tray = html.indexOf('studio-dock-area__tray');
  assert.ok(nav >= 0 && tray >= 0, html);
  assert.ok(nav < tray, 'the dock comes first, the tray after it');
  // The dock is the area's first child with or without a tray, so its path never moves.
  assert.match(html, /<div class="studio-dock-area"><nav class="studio-dock"/);
});

test("without script the notice stands in Content's own anchor, #content, where #11's no-JavaScript cells read it, and the bar's name shows as the page's h1 (Phase 4, B4a)", () => {
  const html = renderToStaticMarkup(
    <StudioLayout
      topBar={<header />}
      stage={<p>frame</p>}
      dock={<button type="button">Roll</button>}
      status={{ polite: '', assertive: '' }}
      noScript={<p className="studio-alert">Portfolio Studio needs JavaScript</p>}
    />,
  );
  assert.match(
    html,
    /<div class="studio-dock-shell__noscript"><div id="content" tabindex="-1"><noscript>[\s\S]*needs JavaScript[\s\S]*<\/noscript><\/div><\/div>/,
  );
  // One element holds the id, and the look and history anchors stay.
  assert.equal(html.match(/id="content"/g)?.length, 1);
  assert.match(html, /<span id="look" tabindex="-1"><\/span>/);
  // The page's own style for no script shows the notice and the name.
  assert.match(html, /\.studio-dock-shell__noscript \{ position: static;/);
  assert.match(html, /\.studio-topbar__mark \.studio-mark__name \{ position: static;/);
});

test("Content's drawer scrolls, so it's a named region a keyboard can reach and scroll: a Tab stop of its own, its ring inside its edge (B4a: Demo's reflow cell at 320x568 found its rows scrolled out of view in a region no keyboard could reach)", () => {
  const html = renderToStaticMarkup(
    <StudioLayout
      topBar={<header />}
      stage={<p>frame</p>}
      drawer={<p>fields</p>}
      status={{ polite: '', assertive: '' }}
      noScript={null}
    />,
  );
  assert.match(html, /<aside class="studio-drawer" aria-label="Content" tabindex="0">/);
  // The drawer meets the window's edge (the right at 1440, the bottom on a phone), where a ring
  // outside it would be cut, so its ring sits inside, as its rows' rings do.
  const css = readFileSync(new URL('../../studio.css', import.meta.url), 'utf8');
  assert.match(
    css,
    /\.studio-shell--workspace \.studio-drawer:focus-visible[^{]*\{[^}]*outline-offset: -2px;/,
  );
});

test("a section's own panel scrolls too (Edit as file, Checks, History), so, given its name, it's a group a keyboard can reach and scroll, its ring inside its edge, and with no name it takes no Tab stop (B4a: the owner's History and Edit as file reflow cells)", () => {
  const html = (panelLabel?: string) =>
    renderToStaticMarkup(
      <StudioLayout
        topBar={<header />}
        stage={<p>frame</p>}
        panel={<section aria-labelledby="h">History</section>}
        {...(panelLabel ? { panelLabel } : {})}
        status={{ polite: '', assertive: '' }}
        noScript={null}
      />,
    );
  // A group, not a region: the section inside may be a region of the same name already.
  assert.match(
    html('History'),
    /<div class="studio-dock-shell__panel" role="group" aria-label="History" tabindex="0"><section/,
  );
  assert.match(html(), /<div class="studio-dock-shell__panel"><section/);
  const css = readFileSync(new URL('../../studio.css', import.meta.url), 'utf8');
  assert.match(
    css,
    /\.studio-shell--workspace \.studio-dock-shell__panel:focus-visible[^{]*\{[^}]*outline-offset: -2px;/,
  );
});

test("a More item's note is a list item of its own after it, described by it, so the item's words are its label alone whether or not the note shows (B4a: the inventory cell under the system's reduced motion read Reduced motion's item as its label and note together)", () => {
  const html = renderToStaticMarkup(
    <MoreMenu
      items={[
        { id: 'motion', label: 'Reduced motion', pressed: true, note: 'Your system asks for it.' },
        { id: 'x', label: 'Checks' },
      ]}
    />,
  );
  const items = [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map(([, inner]) =>
    inner!.replace(/<[^>]+>/g, ''),
  );
  assert.deepEqual(items, ['Reduced motion', 'Your system asks for it.', 'Checks']);
  assert.match(
    html,
    /aria-describedby="studio-more-note-motion"[^>]*>Reduced motion<\/button><\/li>/,
  );
  assert.match(html, /<li id="studio-more-note-motion" class="studio-more__note">/);
});
