import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { browserBackend } from '~/lib/demo/browser-backend';
import { demoStore } from '~/lib/demo/storage';
import { CATALOG, DEFAULTS, FakeStorage, SCHEME_MODES, UNIT } from '~/lib/demo/test-support';
import { frameSource } from '~/lib/demo/url-state';
import { VIEWPORTS } from '~/lib/preview-frame';
import { DEMO_FRAME_SANDBOX, DemoFrame, isDemoFrameSource } from './demo-frame';
import { AxisPicker } from '../split/pickers';
import { DemoStudio, demoUnoffered } from './demo-studio';

// tsx compiles JSX to React.createElement calls, so the test supplies React.
Object.assign(globalThis, { React });

// Demo Studio's frame and body (#9, design note sections 1 and 2): a frame of
// /sample sandboxed to scripts alone, with no grant or /preview path, and a
// channel nonce of its own for the appearance it takes in place (DEM-2,
// demo-frame.test.tsx); a body with no publish, draft, or sign-in; and none of it able to
// reach Owner Studio's adapter.

const SRC = path.dirname(fileURLToPath(import.meta.url));
const WEB_SRC = path.resolve(SRC, '..', '..', '..', '..');

const POLICY = { profile: 'demo', allowed: ['sandbox.view'] } as const;

function backend() {
  return browserBackend({
    unit: UNIT,
    catalog: CATALOG,
    schemeModes: SCHEME_MODES,
    defaults: DEFAULTS,
    store: demoStore(new FakeStorage(), new FakeStorage()),
    initial: { ...DEFAULTS, variant: 'acme-orbit', displayMode: 'dark' },
  });
}

/** Every attribute of the one iframe in `html`. */
function frameAttributes(html: string): Record<string, string> {
  const tag = /<iframe\b([^>]*)>/.exec(html)?.[1];
  assert.ok(tag, 'an iframe');
  return Object.fromEntries(
    [...tag.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)].map(([, name, value]) => [
      name!.toLowerCase(),
      value!,
    ]),
  );
}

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

test('a demo frame loads /sample, sandboxed to scripts alone, with no referrer and no permissions', () => {
  const src = '/sample?variant=acme-orbit&mode=dark';
  // Once its gate has let it load (frame-gate.test.tsx has the gate itself).
  const html = renderToStaticMarkup(
    <DemoFrame src={src} title="Demo sample" viewport={VIEWPORTS[2]!} requested />,
  );
  const attributes = frameAttributes(html);
  assert.equal(DEMO_FRAME_SANDBOX, 'allow-scripts');
  assert.equal(attributes.sandbox, 'allow-scripts');
  // With a channel nonce of its own in its fragment, for its agent's hello (DEM-2).
  assert.equal(
    attributes.src?.replace(/#nonce=[A-Za-z0-9_-]{22}$/, ''),
    src.replace(/&/g, '&amp;'),
  );
  assert.match(attributes.src ?? '', /#nonce=[A-Za-z0-9_-]{22}$/);
  assert.equal(attributes.referrerpolicy, 'no-referrer');
  assert.equal(attributes.allow, '');
  assert.equal(attributes.title, 'Demo sample');
  // Laid out at the viewport's width, hidden until it loads.
  assert.match(attributes.style ?? '', /inline-size:390px/);
  assert.match(attributes.style ?? '', /visibility:hidden/);
  assert.doesNotMatch(html, /allow-same-origin|preview\/|grant/);
});

test('a demo frame loads nothing but a path under /sample on its own origin', () => {
  for (const src of ['/sample', '/sample?mode=dark', '/sample/chapters/about?variant=x']) {
    assert.equal(isDemoFrameSource(src), true, src);
  }
  for (const src of [
    '/preview/AAAAAAAAAAAAAAAAAAAAAA',
    '/preview/local',
    '/samples',
    '/studio',
    '//evil.example/sample',
    '/\\evil.example/sample',
    'https://evil.example/sample',
    'javascript:alert(1)',
    'sample',
    '/sample/../studio',
    '',
  ]) {
    assert.equal(isDemoFrameSource(src), false, src);
    const html = renderToStaticMarkup(<DemoFrame src={src} title="x" viewport={VIEWPORTS[0]!} />);
    assert.doesNotMatch(html, /<iframe/, src);
  }
});

test("every Demo Studio view shows the approved sandbox line, as the mark's tag", () => {
  for (const task of ['appearance', 'content'] as const) {
    const html = renderToStaticMarkup(
      <DemoStudio catalog={CATALOG} policy={POLICY} backend={backend()} task={task} />,
    );
    assert.match(
      html,
      /<span class="studio-mark__tag">Demo sandbox. Only you can see these changes.<\/span>/,
      task,
    );
  }
});

test('the Look has each setting in the dock with its lock, Reset demo in More, and the frame of the selection', () => {
  const demo = backend();
  const html = renderToStaticMarkup(
    <DemoStudio
      catalog={CATALOG}
      schemeModes={SCHEME_MODES}
      policy={POLICY}
      backend={demo}
      task="appearance"
      initialFrameRequested
    />,
  );
  // Roll and Looks, then each setting with its value and its lock (Studio v1.1, §5.3.1).
  assert.match(html, />Roll</);
  assert.match(html, />Looks</);
  assert.match(html, /role="group" aria-label="Settings"/);
  for (const label of ['Layout', 'Colors', 'Fonts', 'Style', 'Light &amp; dark'])
    assert.ok(html.includes(`aria-label="Lock ${label}"`), label);
  assert.ok(html.includes('>Reset demo<'));
  assert.equal(
    // Less the channel nonce each frame document gets in its fragment (DEM-2).
    frameAttributes(html).src?.replace(/#nonce=[A-Za-z0-9_-]{22}$/, ''),
    frameSource(demo.selection(), { catalog: CATALOG, schemeModes: SCHEME_MODES }).replace(
      /&/g,
      '&amp;',
    ),
  );
  assert.match(html, /Acme Orbit/);
});

test('the device widths are in the top bar, Reduced motion in More, and one frame under them', () => {
  const html = renderToStaticMarkup(
    <DemoStudio catalog={CATALOG} policy={POLICY} backend={backend()} task="appearance" />,
  );
  for (const viewport of VIEWPORTS) {
    assert.ok(
      radiosIn(html).some(({ id, label }) => id === viewport.id && label),
      viewport.id,
    );
  }
  assert.match(html, />Reduced motion</);
  assert.equal((html.match(/<iframe\b/g) ?? []).length, 1);
  // Tab order: the top bar (Undo, the widths), the frame, then the dock.
  const undo = html.indexOf('aria-label="Undo"');
  const widths = html.indexOf('aria-label="Device width"');
  assert.ok(undo > 0 && undo < widths, 'Undo before the widths, in the top bar');
  assert.ok(widths < html.indexOf('<iframe'), 'the top bar before the frame');
  assert.ok(
    html.indexOf('<iframe') < html.indexOf('aria-label="Settings"'),
    'the frame, then the dock',
  );
});

test("a value the build doesn't offer says what shows in its place in the demo, and never mentions publishing", () => {
  for (const { axis, label } of CATALOG.axes) {
    const html = renderToStaticMarkup(
      <AxisPicker
        axis={axis}
        label={label}
        value="canary-unoffered"
        catalog={CATALOG}
        unoffered={demoUnoffered}
        onChange={() => {}}
      />,
    );
    assert.match(html, /canary-unoffered, not available in this build/, axis);
    assert.match(
      html,
      /<p class="studio-picker__fallback">This build doesn&#x27;t offer it, so .+ shows in its place\.<\/p>/,
      axis,
    );
    assert.doesNotMatch(html, /publish/i, axis);
  }
});

test('no Demo Studio view offers publishing, a draft, signing in or out, or history', () => {
  for (const task of ['appearance', 'content'] as const) {
    const html = renderToStaticMarkup(
      <DemoStudio catalog={CATALOG} policy={POLICY} backend={backend()} task={task} />,
    );
    // The dock's Settings are the look's five, never an account's: the word alone isn't checked.
    // What it says, its text and its controls' names, not its markup's own names (a slot's).
    const said = [
      html.replace(/<[^>]*>/g, ' '),
      ...[...html.matchAll(/(?:aria-label|title)="([^"]*)"/g)].map(([, name]) => name),
    ].join(' ');
    assert.doesNotMatch(said, /publish|rollback|roll back|draft|sign (?:in|out)|history/i, task);
  }
});

test('Demo Studio has Look and Content in its top bar, by the task names its URLs have, and the mark leads home to Look', () => {
  for (const [task, current] of [
    ['appearance', 'appearance'],
    ['content', 'content'],
  ] as const) {
    const html = renderToStaticMarkup(
      <DemoStudio catalog={CATALOG} policy={POLICY} backend={backend()} task={task} />,
    );
    assert.deepEqual(
      [
        ...html.matchAll(/<a href="#([a-z]+)" class="studio-topbar__section"[^>]*>([^<]+)<\/a>/g),
      ].map(([, id, label]) => `${id} ${label}`),
      ['appearance Look', 'content Content'],
      task,
    );
    assert.match(
      html,
      new RegExp(`<a href="#${current}" class="studio-topbar__section" aria-current="page">`),
      task,
    );
    assert.match(html, /<a class="studio-mark__home" href="#appearance"/, task);
  }
  // Without JavaScript it says it needs it, and where the sample works without.
  assert.match(
    renderToStaticMarkup(
      <DemoStudio catalog={CATALOG} policy={POLICY} backend={backend()} task="content" />,
    ),
    /<noscript>.*Demo Studio needs JavaScript.*<a href="\/sample">see the sample without it<\/a>.*<\/noscript>/,
  );
});

test('before the page hands it a backend, the demo only says it is loading, and says when it could not', () => {
  const html = renderToStaticMarkup(
    <DemoStudio catalog={CATALOG} policy={POLICY} backend={null} task="appearance" />,
  );
  assert.match(html, /<p class="studio-state__waiting" aria-busy="true">Loading the demo…<\/p>/);
  assert.doesNotMatch(html, /studio-dock-shell__(?:rail|preview)|<iframe/);
  const failed = renderToStaticMarkup(
    <DemoStudio catalog={CATALOG} policy={POLICY} backend={null} failed />,
  );
  assert.match(failed, /role="alert"><p>Demo Studio couldn&#x27;t load/);
  assert.doesNotMatch(failed, /class="studio-state__waiting"/);
});

test('loading, the demo is already the dock shell, the line where the frame goes, so nothing moves as it mounts', () => {
  for (const task of ['appearance', 'content'] as const) {
    for (const failed of [false, true]) {
      const html = renderToStaticMarkup(
        <DemoStudio catalog={CATALOG} policy={POLICY} backend={null} task={task} failed={failed} />,
      );
      assert.match(html, /class="studio-dock-shell/, `${task} ${failed}`);
      assert.match(html, /<header class="studio-topbar"/, `${task} ${failed}`);
      // Said once, where the frame goes.
      assert.equal(html.match(/Loading the demo…|Demo Studio couldn&#x27;t load/g)?.length, 1);
    }
  }
});

/** Every import specifier `file` names, type-only ones included, and the file each resolves to under src/. */
function importsOf(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const specifiers = [
    ...text.matchAll(/^\s*(?:import|export)\s+(?:[^'";]*?\sfrom\s*)?['"]([^'"]+)['"]/gm),
    ...text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g),
  ].map(([, specifier]) => specifier!);
  return specifiers.flatMap((specifier) => {
    const base = specifier.startsWith('~/')
      ? path.join(WEB_SRC, specifier.slice(2))
      : specifier.startsWith('.')
        ? path.resolve(path.dirname(file), specifier)
        : null;
    if (base === null) return [];
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
      if (existsSync(candidate) && statSync(candidate).isFile()) return [candidate];
    }
    throw new Error(`${path.relative(WEB_SRC, file)} imports ${specifier}, which doesn't resolve`);
  });
}

test("nothing Demo Studio loads reaches Owner Studio's adapter, its transport, or the server, type imports included", () => {
  const roots = [
    ...readdirSync(SRC)
      .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
      .map((name) => path.join(SRC, name)),
    ...readdirSync(path.join(WEB_SRC, 'lib', 'demo'))
      .filter(
        (name) => /\.ts$/.test(name) && !/\.test\.ts$/.test(name) && name !== 'test-support.ts',
      )
      .map((name) => path.join(WEB_SRC, 'lib', 'demo', name)),
  ];
  assert.ok(roots.some((file) => file.endsWith('demo-studio.tsx')));
  const seen = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    queue.push(...importsOf(file));
  }
  const reached = [...seen].map((file) => path.relative(WEB_SRC, file));
  const forbidden = reached.filter(
    (file) =>
      /^(?:lib\/studio\/owner-backend\.ts|lib\/studio-fetch\.ts|lib\/studio\/load-backend\.ts|server\/|app\/\(studio\)\/_components\/preview\/)/.test(
        file,
      ) ||
      // None of the owner's shell: the dock and the drawer are shared, the shell is the owner's.
      /^app\/\(studio\)\/_components\/shell\//.test(file),
  );
  assert.deepEqual(forbidden, []);
  // The walk did follow imports into Studio's shared libraries, its dock and its drawer.
  assert.ok(reached.includes('lib/studio/appearance.ts'), reached.join(', '));
  assert.ok(reached.includes('app/(studio)/_components/dock/dock.tsx'), reached.join(', '));
  assert.ok(
    reached.includes('app/(studio)/_components/dock/content-drawer.tsx'),
    reached.join(', '),
  );
  // From the demo page's own client root, which loads the browser backend.
  assert.ok(reached.includes('app/(studio)/_components/demo/demo-shell.tsx'), reached.join(', '));
  assert.ok(reached.includes('lib/demo/browser-backend.ts'), reached.join(', '));
});
