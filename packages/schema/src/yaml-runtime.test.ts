import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as library from 'yaml';
import { needsYaml } from './yaml-needs';
import { yamlRuntime, type Yaml } from './yaml-runtime.browser';
import * as server from './yaml-runtime';

// '#yaml' (#9): the browser runtime loads yaml when asked, and the server's
// has it at once. The browser one is tried here through its factory, with a
// load the test controls.

/** A load the test settles, counting how often it's asked. */
function controlled() {
  const calls: Array<{ resolve: (module: Yaml) => void; reject: (error: Error) => void }> = [];
  const load = () =>
    new Promise<Yaml>((resolve, reject) => {
      calls.push({ resolve, reject });
    });
  return { load, calls };
}

test("the browser runtime's yaml() throws until yaml loads, then answers", async () => {
  const { load, calls } = controlled();
  const runtime = yamlRuntime(load);
  assert.equal(runtime.yamlLoaded(), false);
  assert.throws(() => runtime.yaml(), /yaml isn't loaded in this page yet: await loadYaml\(\)/);
  assert.equal(calls.length, 0, 'nothing loads until asked');
  const loading = runtime.loadYaml();
  calls[0]!.resolve(library);
  assert.equal(await loading, library);
  assert.equal(runtime.yamlLoaded(), true);
  assert.equal(runtime.yaml(), library);
  assert.equal(await runtime.loadYaml(), library);
  assert.equal(calls.length, 1, 'a loaded yaml is kept');
});

test('a load under way is shared', async () => {
  const { load, calls } = controlled();
  const runtime = yamlRuntime(load);
  const first = runtime.loadYaml();
  const second = runtime.loadYaml();
  assert.equal(first, second);
  assert.equal(calls.length, 1);
  calls[0]!.resolve(library);
  assert.equal(await second, library);
});

test('a failed load is let go: yaml() still throws, and the next loadYaml() starts afresh', async () => {
  const { load, calls } = controlled();
  const runtime = yamlRuntime(load);
  const first = runtime.loadYaml();
  calls[0]!.reject(new Error('chunk failed'));
  await assert.rejects(first, /chunk failed/);
  assert.equal(runtime.yamlLoaded(), false);
  assert.throws(() => runtime.yaml(), /isn't loaded/);
  const second = runtime.loadYaml();
  assert.equal(calls.length, 2, 'a fresh load');
  calls[1]!.resolve(library);
  assert.equal(await second, library);
  assert.equal(runtime.yaml(), library);
});

test('a bundle that holds yaml hands it over, and nothing loads', async () => {
  const { load, calls } = controlled();
  const runtime = yamlRuntime(load);
  runtime.provideYaml(library);
  assert.equal(runtime.yamlLoaded(), true);
  assert.equal(runtime.yaml(), library);
  assert.equal(await runtime.loadYaml(), library);
  assert.equal(calls.length, 0);
});

test("the server's runtime has yaml at once", async () => {
  assert.equal(server.yamlLoaded(), true);
  assert.equal(server.yaml(), library);
  assert.equal(await server.loadYaml(), library);
});

test("'#yaml' is the browser runtime in a browser bundle and the eager one everywhere else", () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  ) as {
    imports: Record<string, Record<string, string>>;
    sideEffects: string[];
  };
  assert.deepEqual(manifest.imports['#yaml'], {
    browser: './src/yaml-runtime.browser.ts',
    default: './src/yaml-runtime.ts',
  });
  // yaml-provided.ts runs for its effect, so no bundler may drop it.
  assert.ok(manifest.sideEffects.includes('./src/yaml-provided.ts'));
});

test('needsYaml: YAML does, JSON with a lone carriage return does, other JSON never', () => {
  assert.equal(needsYaml('yaml', 'a: 1\n'), true);
  assert.equal(needsYaml('yaml', ''), true);
  assert.equal(needsYaml('json', '{"a": 1}\n'), false);
  assert.equal(needsYaml('json', '{\r\n"a": 1}\r\n'), false);
  assert.equal(needsYaml('json', '\ufeff{"a": 1}'), false);
  assert.equal(needsYaml('json', '{"a":\r1}'), true);
  assert.equal(needsYaml('json', '\ufeff\r{}'), true);
  // Not JSON at all: parseSource reports it without yaml.
  assert.equal(needsYaml('json', '{oops'), false);
});
