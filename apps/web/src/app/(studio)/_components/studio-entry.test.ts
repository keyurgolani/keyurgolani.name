import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

// What a build of /studio ships to each profile (#9): the page's entry, which
// StudioEntry is, holds neither shell, and each shell is an async chunk group
// of its own. Owner Studio's group, with everything it loads, holds none of
// Demo Studio's code, and Demo Studio's none of the owner's: its shell,
// studioFetch, its journal, or its adapter. This reads the build in
// apps/web/.next, when there is one; the browser checks,
// tests/e2e/demo-studio-chunks.spec.ts and owner-studio-chunks.spec.ts,
// read what each profile's page loads. With no build here, it has nothing
// to read, and says so. Nor do the chunks of the client components the page
// renders itself, which Turbopack merges into the page's entry and both
// profiles' pages load (row 88c): none of studioFetch, the journal, or the
// sign-out. And Demo Studio's first load, what a visitor's browser fetches
// before the demo shows, stays under a ceiling and holds no yaml.

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const NEXT = path.join(WEB, '.next');
const MANIFEST = path.join(
  NEXT,
  'server',
  'app',
  '(studio)',
  'studio',
  'page_client-reference-manifest.js',
);

/** Strings only Owner Studio's client code holds. */
const OWNER = [
  'The data directory is full. Your changes are kept in this browser.',
  'studio:auth-required',
  'portfolio-studio:',
  'Portfolio Studio needs JavaScript',
];
/**
 * Strings only Demo Studio's client code holds: its backend's, its storage's,
 * its shell's, and one each from the Content task (its picker's refusal and
 * Export setup), the local frame host, and the export, whose omission keys
 * the Content task's disclosure shares.
 */
const DEMO = [
  'The demo changes the appearance only.',
  'portfolio-demo:',
  'Demo sandbox',
  'Pick exactly two files',
  'Export setup',
  'Import another pair in Content',
  'local-images',
];

/** Strings only Owner Studio's client modules that a page's own client code must not reach hold. */
const OWNER_ONLY = {
  // lib/studio-fetch.ts: the event it sends when a session ends.
  studioFetch: 'studio:auth-required',
  // lib/studio/journal.ts: its key prefix.
  journal: 'portfolio-studio:',
  // lib/studio/sign-out.ts: the property its answer check reads, which no other client module
  // reads, and a minifier never renames. Not the operation's name: the Sign out form's action,
  // '/api/studio/auth.logout', names it by design (a2e33af17), and the page's own client
  // components render that form, so 'auth.logout' sits in their chunks without sign-out.ts.
  'sign-out': '.signedOut',
};

const CHUNK = /static\/chunks\/[\w.-]+\.js/g;

const chunkText = (chunk: string) => readFileSync(path.join(NEXT, chunk), 'utf8');

/** `chunks`, and every chunk they name, however deep. */
function closure(chunks: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...chunks];
  while (queue.length > 0) {
    const chunk = queue.pop()!;
    if (seen.has(chunk)) continue;
    seen.add(chunk);
    queue.push(...(chunkText(chunk).match(CHUNK) ?? []));
  }
  return seen;
}

const holding = (chunks: Iterable<string>, markers: readonly string[]) =>
  markers.filter((marker) => [...chunks].some((chunk) => chunkText(chunk).includes(marker)));

test('the /studio page renders its shell through StudioEntry, with no lazy component of its own, so each response is whole and the same', () => {
  // A server-side next/dynamic resolves on the first render after start, which
  // ordered that response's payload rows differently from every later one (#9, A7).
  const page = readFileSync(
    path.join(WEB, 'src', 'app', '(studio)', 'studio', 'page.tsx'),
    'utf8',
  ).replace(/^\s*\/\/.*$/gm, '');
  assert.match(page, /from '\.\.\/_components\/studio-entry'/);
  assert.doesNotMatch(page, /next\/dynamic|\bimport\(|React\.lazy|\blazy\(/);
  assert.doesNotMatch(page, /_components\/(?:shell\/studio-shell|demo\/demo-shell)/);
});

/** The sources the build's /studio chunks come from, whose newest change a build must postdate. */
const SOURCES = [
  'src/app/(studio)/studio/page.tsx',
  'src/app/(studio)/_components',
  'src/lib/demo',
  'src/lib/studio',
  'src/lib/studio-fetch.ts',
  'src/preview',
  '../../packages/schema/src',
].map((each) => path.join(WEB, each));

/** The newest modification time among `paths`, directories walked, tests left out. */
function newest(paths: readonly string[]): { readonly file: string; readonly at: number } {
  let found = { file: '', at: 0 };
  for (const each of paths) {
    const stat = statSync(each);
    const candidates = stat.isDirectory()
      ? readdirSync(each, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile() && !/\.test\.tsx?$/.test(entry.name))
          .map((entry) => path.join(entry.parentPath, entry.name))
      : [each];
    for (const file of candidates) {
      const at = statSync(file).mtimeMs;
      if (at > found.at) found = { file, at };
    }
  }
  return found;
}

/** /studio's client reference manifest in the build, or why there's none to read. */
type Manifest = {
  entryJSFiles: Record<string, string[]>;
  clientModules: Record<string, { readonly chunks: readonly unknown[] }>;
};

/**
 * The build's /studio manifest, or null, the test skipped, when there's no
 * build or it's older than its sources. CI's build job sets EXPECT_BUILD=1
 * (pnpm check:studio-chunks), right after its build: there a missing or stale
 * build fails rather than skips.
 */
function studioBuild(t: { skip(message?: string): void }): Manifest | null {
  const expected = process.env.EXPECT_BUILD === '1';
  if (!existsSync(MANIFEST)) {
    assert.ok(!expected, `EXPECT_BUILD=1, and there is no build at ${MANIFEST}`);
    t.skip('no build of apps/web in .next to read');
    return null;
  }
  const built = statSync(MANIFEST).mtimeMs;
  const source = newest(SOURCES);
  if (source.at > built) {
    const stale = `the build in .next is older than ${path.relative(WEB, source.file)}: run pnpm build first`;
    assert.ok(!expected, `EXPECT_BUILD=1, and ${stale}`);
    console.warn(`STALE BUILD: ${stale}. Its /studio chunks aren't checked.`);
    t.skip(stale);
    return null;
  }
  const scope = globalThis as { __RSC_MANIFEST?: Record<string, unknown> };
  scope.__RSC_MANIFEST = {};
  new Function(readFileSync(MANIFEST, 'utf8'))();
  const manifest = Object.values(scope.__RSC_MANIFEST)[0] as Manifest;
  delete scope.__RSC_MANIFEST;
  return manifest;
}

/** /studio's entry chunks, as the manifest names them. */
function studioPage(manifest: Manifest): string[] {
  const page = Object.entries(manifest.entryJSFiles).find(([name]) =>
    name.endsWith('/app/(studio)/studio/page'),
  )?.[1];
  assert.ok(page && page.length > 0, "the manifest names /studio's entry chunks");
  return page;
}

/** Each async group `page` loads, as Turbopack writes it: a list of chunks it loads together. */
function asyncGroups(page: readonly string[]): string[][] {
  return page.flatMap((chunk) =>
    [...chunkText(chunk).matchAll(/Promise\.all\(\[((?:"static\/chunks\/[^"]+",?)+)\]/g)].map(
      ([, list]) =>
        (list!.match(/static\/chunks\/[\w.-]+\.(?:js|css)/g) ?? []).filter((each) =>
          each.endsWith('.js'),
        ),
    ),
  );
}

test("a build's /studio entry holds neither shell, and each shell's chunks hold none of the other profile's code", (t) => {
  const manifest = studioBuild(t);
  if (!manifest) return;
  const page = studioPage(manifest);
  // The entry itself holds neither profile's code.
  assert.deepEqual(holding(page, [...OWNER, ...DEMO]), []);
  // Nor do the chunks of the client components /studio renders itself, its load boundary among
  // them, which both profiles' pages load with the entry (row 88c).
  const own = new Set(
    Object.values(manifest.clientModules).flatMap(({ chunks }) =>
      chunks.flatMap((chunk) => String(chunk).match(CHUNK) ?? []),
    ),
  );
  assert.ok(own.size > 0, "the manifest names the chunks of /studio's client components");
  assert.deepEqual(
    Object.entries(OWNER_ONLY)
      .filter(([, marker]) => holding([...own, ...page], [marker]).length > 0)
      .map(([name]) => name),
    [],
    "the chunks /studio's own client components load hold Owner Studio's modules",
  );
  const shells = asyncGroups(page).map((group) => closure(group));
  const owner = shells.filter(
    (chunks) => holding(chunks, ['Portfolio Studio needs JavaScript']).length > 0,
  );
  const demo = shells.filter((chunks) => holding(chunks, ['Demo sandbox']).length > 0);
  assert.equal(owner.length, 1, "one async group holds Owner Studio's shell");
  assert.equal(demo.length, 1, "one async group holds Demo Studio's shell");
  assert.deepEqual(holding(owner[0]!, DEMO), [], "Owner Studio's chunks hold Demo Studio's code");
  assert.deepEqual(holding(demo[0]!, OWNER), [], "Demo Studio's chunks hold Owner Studio's code");
  // Each holds its own, its backend included.
  assert.deepEqual(holding(owner[0]!, OWNER), OWNER);
  // And every OWNER_ONLY marker is in Owner Studio's chunks, so none of the checks above it can
  // pass by matching nothing in the build.
  assert.deepEqual(
    holding(owner[0]!, Object.values(OWNER_ONLY)),
    Object.values(OWNER_ONLY),
    "Owner Studio's chunks hold every OWNER_ONLY marker",
  );
  assert.deepEqual(holding(demo[0]!, DEMO), DEMO);
});

/**
 * The most Demo Studio's first load may weigh, in bytes of its chunks
 * gzipped at level 9 (#9): /studio's entry and every async group the entry
 * loads but Owner Studio's, so Demo Studio's shell, and the browser backend
 * when the shell's loader asks for it beside the shell, not what they load on
 * demand. 1.0.2's was 90,086
 * bytes. v1.1.0-rc.1's, 159,123, holding yaml, which only a YAML document
 * needs, failed Demo Studio's load-time gate on a phone (release run
 * 50636759257); the fix brought it to 128 KB. A change that passes this has
 * to answer to the gate too: raise it only with a perf cell that shows the
 * load still fits.
 */
const DEMO_FIRST_LOAD_MAX_GZIP = 140_000;

/** A string the yaml library's chunk holds and no other: its core schema's tag prefix. */
const YAML_MARKER = 'tag:yaml.org,2002:';

test("Demo Studio's first load holds no yaml and stays under its byte ceiling", (t) => {
  const manifest = studioBuild(t);
  if (!manifest) return;
  const page = studioPage(manifest);
  const groups = asyncGroups(page);
  const owner = groups.filter(
    (group) => holding(group, ['Portfolio Studio needs JavaScript']).length > 0,
  );
  assert.equal(owner.length, 1, "one async group holds Owner Studio's shell");
  const first = [...new Set([...page, ...groups.filter((group) => !owner.includes(group)).flat()])];
  // What it measures is Demo Studio's: its shell is on it.
  assert.deepEqual(holding(first, ['Demo sandbox']), ['Demo sandbox']);
  assert.deepEqual(
    first.filter((chunk) => chunkText(chunk).includes(YAML_MARKER)),
    [],
    "Demo Studio's first load holds yaml: a JSON document needs none (packages/schema/src/yaml.ts)",
  );
  const sizes = first.map(
    (chunk) =>
      [chunk, gzipSync(readFileSync(path.join(NEXT, chunk)), { level: 9 }).length] as const,
  );
  const total = sizes.reduce((sum, [, size]) => sum + size, 0);
  assert.ok(
    total <= DEMO_FIRST_LOAD_MAX_GZIP,
    `Demo Studio's first load is ${total} bytes gzipped, over its ${DEMO_FIRST_LOAD_MAX_GZIP}: ${sizes
      .toSorted((a, b) => b[1] - a[1])
      .map(([chunk, size]) => `${path.basename(chunk)} ${size}`)
      .join(', ')}`,
  );
  // And the yaml check can find yaml: the import worker's own chunks hold it.
  assert.ok(
    [...closure(first)].some((chunk) => chunkText(chunk).includes(YAML_MARKER)),
    "no chunk Demo Studio can load holds the yaml marker, so the check above can't fail",
  );
});
