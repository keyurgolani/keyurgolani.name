import test from 'node:test';
import assert from 'node:assert/strict';
import { readClientManifest } from './client-manifest.mjs';

const MANIFEST = {
  moduleLoading: { prefix: '' },
  clientModules: {
    '[project]/m.tsx': { id: 1, name: '*', chunks: ['/_next/static/chunks/a.js'], async: false },
  },
  entryCSSFiles: {},
  entryJSFiles: { '[project]/apps/web/src/app/(site)/page': ['static/chunks/b.js'] },
};

test("a client reference manifest reads the same from Next 16.4's JSON assignment and 16.5's script", () => {
  // 16.4.
  const json = `globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};\nglobalThis.__RSC_MANIFEST["/(site)/page"] = ${JSON.stringify(MANIFEST)};\n`;
  assert.deepEqual(readClientManifest(json), MANIFEST);
  // 16.5: a table of chunk paths, helpers, and the object built from them.
  const script = [
    '(() => {',
    'const p0 = "/_next/static/chunks/", p2 = "static/chunks/";',
    'const s = [p0+"a.js",p2+"b.js"];',
    'const e = (id, chunks, async = false) => ({ id, name: "*", chunks, async });',
    'const m = {"moduleLoading":{"prefix":""},"clientModules":{"[project]/m.tsx":e(1,[s[0]])},' +
      '"entryCSSFiles":{},"entryJSFiles":{"[project]/apps/web/src/app/(site)/page":[s[1]]}};',
    '(globalThis.__RSC_MANIFEST ??= {})["/(site)/page"] = m;',
    '})();',
  ].join('\n');
  assert.deepEqual(readClientManifest(script), MANIFEST);
});

test("a manifest that doesn't run, or doesn't assign exactly one object, reads as null", () => {
  for (const text of [
    'self.__RSC_MANIFEST=x',
    '(() => { throw new Error("no") })();',
    '(() => {})();',
    'globalThis.__RSC_MANIFEST = 1;',
    'globalThis.__RSC_MANIFEST = { "/a": {}, "/b": {} };',
    'globalThis.__RSC_MANIFEST = { "/a": 1 };',
    'while (true) {}',
    'not javascript {',
  ]) {
    assert.equal(readClientManifest(text), null, text);
  }
});

test('a manifest runs in a context of its own: what it reaches for of this process is not there', () => {
  // Node's own globals aren't in its context, and what it sets stays there.
  const probe = `globalThis.__RSC_MANIFEST = { "/p": { process: typeof process, require: typeof require, set: (globalThis.leak = 1) } };`;
  assert.deepEqual(readClientManifest(probe), {
    process: 'undefined',
    require: 'undefined',
    set: 1,
  });
  assert.equal(globalThis.leak, undefined);
});
