import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyEdits, jsonIndent, type Edit } from './edit';
import { parseSource, type DocumentFormat, type ParsedSource } from './source';
import { applyEdits as oracleApplyEdits } from './testing/yaml-oracle/edit';
import { parseSource as oracleParseSource } from './testing/yaml-oracle/source';
import { yamlReadsAsJson } from './yaml-needs';

// The yaml-free JSON path against the one it replaces (#9). Until #9 every
// JSON document was located and edited in yaml's tree of its text; now JSON
// that yaml reads as JSON has a tree of its own (json-tree.ts). The oracle is
// v1.1.0-rc.1's source.ts and edit.ts, frozen in testing/yaml-oracle/, with
// yaml itself: each case is read, located and edited both ways, and the two
// must agree byte for byte, and error for error, message and position alike.
// The cases: the demo's sample, every JSON and YAML file in the repo, the
// edge cases below, and thousands of documents and edit lists made from fixed
// seeds.

// yaml warns, through process.emitWarning, when it reads a collection as a
// mapping key, as it does in JSON with lone carriage returns. Those cases are
// meant, so the warning is noise here.
const emitWarning = process.emitWarning.bind(process);
process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
  if (String(warning).startsWith('Keys with collection values will be stringified')) return;
  (emitWarning as (...args: unknown[]) => void)(warning, ...rest);
}) as typeof process.emitWarning;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SKIP = new Set([
  'node_modules',
  '.git',
  '.next',
  'dist',
  'coverage',
  'test-results',
  'playwright-report',
  'blob-report',
]);

/** The repo's files with these extensions, skipping builds and dependencies, by path. */
function repoFiles(extensions: readonly string[]): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP.has(entry.name)) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (extensions.some((extension) => entry.name.endsWith(extension))) found.push(file);
    }
  };
  walk(ROOT);
  return found.sort();
}

/** What running `run` came to: its answer, or the error's kind and message. */
function outcome<T>(run: () => T): { readonly value: T } | { readonly error: string } {
  try {
    return { value: run() };
  } catch (error) {
    return { error: `${(error as Error).name}: ${(error as Error).message}` };
  }
}

/** Mapping keys and list indexes down to every value, then a few the document lacks. */
function pathsOf(data: unknown, budget = 1500): PropertyKey[][] {
  const paths: PropertyKey[][] = [[]];
  const pending: Array<readonly [unknown, PropertyKey[]]> = [[data, []]];
  while (pending.length > 0 && paths.length < budget) {
    const [value, at] = pending.shift()!;
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        paths.push([...at, index]);
        pending.push([item, [...at, index]]);
      });
      // Missing, and strings Number() reads as an index, or doesn't.
      for (const odd of [value.length, String(value.length), -1, '-1', '01', '1.0', ' 1', '', '-'])
        paths.push([...at, odd]);
    } else if (value !== null && typeof value === 'object') {
      for (const key of Object.keys(value)) {
        paths.push([...at, key]);
        pending.push([(value as Record<string, unknown>)[key], [...at, key]]);
      }
      for (const odd of ['kgn-missing', 0, '', '__proto__', 'toString']) paths.push([...at, odd]);
    } else {
      // Past a scalar.
      paths.push([...at, 'deeper'], [...at, 0]);
    }
  }
  return paths;
}

/** Both readers' answers for one document, and every located path, must match. */
function sameRead(text: string, format: DocumentFormat, label: string): ParsedSource {
  const ours = parseSource(text, format);
  const theirs = oracleParseSource(text, format);
  assert.equal(ours.ok, theirs.ok, `${label}: ok`);
  if (!ours.ok || !theirs.ok) {
    assert.deepEqual(ours, theirs, `${label}: problems`);
    return ours;
  }
  assert.deepStrictEqual(ours.data, theirs.data, `${label}: data`);
  const [locate, oracleLocate] = [ours.locate, theirs.locate];
  for (const at of ['value', 'key'] as const) {
    for (const where of pathsOf(ours.data)) {
      assert.deepEqual(
        outcome(() => locate(where, at)),
        outcome(() => oracleLocate(where, at)),
        `${label}: locate ${at} ${JSON.stringify(where.map(String))}`,
      );
    }
  }
  // A symbol segment: String() names it in a mapping, Number() throws on it in a list.
  const symbol = [Symbol('kgn')];
  assert.deepEqual(
    outcome(() => locate(symbol)),
    outcome(() => oracleLocate(symbol)),
    `${label}: symbol`,
  );
  return ours;
}

/**
 * Both editors' answers for one edit list must match: under each indent, or,
 * given `turn`, under the one it picks, so a long run of lists covers every
 * indent in a fifth of the time.
 */
function sameEdit(
  text: string,
  format: DocumentFormat,
  edits: readonly Edit[],
  label: string,
  turn?: number,
) {
  const every =
    format === 'json' ? [undefined, '\t', '    ', jsonIndent(text), ' \t'] : [undefined];
  const indents = turn === undefined ? every : [every[turn % every.length]];
  for (const indent of indents) {
    const options = indent === undefined ? {} : { indent };
    assert.deepEqual(
      outcome(() => applyEdits(text, format, edits, options)),
      outcome(() => oracleApplyEdits(text, format, edits, options)),
      `${label}: ${JSON.stringify(edits)} indent ${JSON.stringify(indent)}`,
    );
  }
}

// --- Seeded documents and edits -------------------------------------------

/** mulberry32: the same numbers in [0, 1) for the same seed, everywhere. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SPACES = [' ', '\t', '\n', '\r\n', '', '', '', '  ', '\n\t', '\t\n', ' \n  ', '\r\n\t', '\r'];
const PIECES = [
  ..."aZ #:-?&*!|>'%@`,[]{}.~0é",
  '\\"',
  '\\\\',
  '\\/',
  '\\b',
  '\\f',
  '\\n',
  '\\r',
  '\\t',
  '\\u0041',
  '\\u00e9',
  '\\ud83d\\ude00',
  '\\ud800',
  '\\udfff',
  '\u2028',
  '\u2029',
  '\u0085',
  '\u007f',
  '\u0080',
  '\ufeff',
  '\u00a0',
  '😀',
  '𝄞',
  '<<',
  'true',
  'null',
  '---',
  '...',
  ' #x',
  '__proto__',
  '~1',
  '~0',
  '/',
];
const NUMBERS = [
  '0',
  '-0',
  '1',
  '-1',
  '12',
  '1.5',
  '-1.50',
  '1e5',
  '1E5',
  '1e+5',
  '1E-5',
  '1.0e10',
  '0.0',
  '-0.0',
  '0e0',
  '123456789012345678901234567890',
  '12345678901234567890',
  '9007199254740993',
  '1e400',
  '-1e400',
  '5e-324',
  '1e-400',
  '3.14159265358979323846',
  '1.7976931348623157e308',
];

function documents(seed: number, count: number): string[] {
  const next = random(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  const space = (lone: boolean) => {
    let text = '';
    for (let n = Math.floor(next() * 3); n > 0; n--) {
      const piece = pick(SPACES);
      text += piece === '\r' && !lone ? '\r\n' : piece;
    }
    return text;
  };
  const string = () => {
    let text = '';
    for (let n = Math.floor(next() * 5); n > 0; n--) text += pick(PIECES);
    return `"${text}"`;
  };
  const made: string[] = [];
  for (let k = 0; k < count; k++) {
    // One document in eight has lone carriage returns, one at least, which
    // go through yaml.
    const lone = next() < 0.125;
    const value = (depth: number): string => {
      const roll = next();
      if (depth < 4 && roll < 0.25) {
        const entries: string[] = [];
        for (let n = Math.floor(next() * 4); n > 0; n--) {
          // Now and then a key repeats, which parseSource refuses.
          const key = next() < 0.03 && entries.length > 0 ? '"a"' : string();
          entries.push(
            `${space(lone)}${key}${space(lone)}:${space(lone)}${value(depth + 1)}${space(lone)}`,
          );
        }
        return `{${entries.join(',') || space(lone)}}`;
      }
      if (depth < 4 && roll < 0.45) {
        const items: string[] = [];
        for (let n = Math.floor(next() * 5); n > 0; n--) {
          items.push(`${space(lone)}${value(depth + 1)}${space(lone)}`);
        }
        return `[${items.join(',') || space(lone)}]`;
      }
      if (roll < 0.65) return string();
      if (roll < 0.85) return pick(NUMBERS);
      return pick(['true', 'false', 'null']);
    };
    let text = `${lone ? '\r' : ''}${space(lone)}${value(0)}${space(lone)}`;
    if (next() < 0.1) text = `\ufeff${text}`;
    if (next() < 0.05) {
      // Not JSON: cut short, or a character that can't continue it.
      const at = Math.floor(next() * text.length);
      text =
        next() < 0.5
          ? text.slice(0, at)
          : `${text.slice(0, at)}${pick(['}', ',', 'x', "'", '\u0001'])}${text.slice(at)}`;
    }
    made.push(text);
  }
  return made;
}

/** Pointers to every value, as applyEdits() takes them. */
function pointersOf(data: unknown): string[] {
  const escape = (segment: string) => segment.replace(/~/g, '~0').replace(/\//g, '~1');
  const found: string[] = [''];
  const walk = (value: unknown, at: string) => {
    if (Array.isArray(value))
      value.forEach((item, index) => walk(item, (found.push(`${at}/${index}`), `${at}/${index}`)));
    else if (value !== null && typeof value === 'object') {
      for (const key of Object.keys(value)) {
        const pointer = `${at}/${escape(key)}`;
        found.push(pointer);
        walk((value as Record<string, unknown>)[key], pointer);
      }
    }
  };
  walk(data, '');
  return found;
}

const VALUES: readonly unknown[] = [
  'set',
  '',
  'two words',
  'a "quoted" \\ value\n',
  '😀𝄞\u2028',
  0,
  -0,
  1.5,
  1e21,
  12345678901234567000,
  5e-324,
  true,
  false,
  null,
  [],
  {},
  [1, [2, [3]]],
  { b: 1, a: { '2': 'two', '1': 'one', __proto__x: 0 } },
  JSON.parse('{"__proto__": {"x": 1}, "0": "zero"}'),
];

/** An edit list from the document's own pointers: sets, adds, deletes, reorders, and ones that can't apply. */
function editsFor(data: unknown, next: () => number): Edit[] {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  const pointers = pointersOf(data);
  const edits: Edit[] = [];
  for (let n = 1 + Math.floor(next() * 3); n > 0; n--) {
    const pointer = pick(pointers);
    const roll = next();
    if (roll < 0.3) edits.push({ pointer, op: 'set', value: pick(VALUES) });
    else if (roll < 0.45) edits.push({ pointer, op: 'delete' });
    else if (roll < 0.55) edits.push({ pointer: `${pointer}/-`, op: 'set', value: pick(VALUES) });
    else if (roll < 0.65)
      edits.push({ pointer: `${pointer}/kgn-new`, op: 'set', value: pick(VALUES) });
    else if (roll < 0.7) edits.push({ pointer: `${pointer}/0`, op: 'set', value: pick(VALUES) });
    else if (roll < 0.75)
      edits.push({ pointer: `${pointer}/kgn/deep/-`, op: 'set', value: pick(VALUES) });
    else if (roll < 0.8) edits.push({ pointer: `${pointer}/kgn-missing`, op: 'delete' });
    else if (roll < 0.85) edits.push({ pointer: `${pointer}/99`, op: 'set', value: 1 });
    else if (roll < 0.9)
      edits.push({ pointer, op: 'set', value: pick([Number.NaN, undefined, () => 1]) });
    else if (roll < 0.95) edits.push({ pointer: pointer.slice(1) || 'a', op: 'set', value: 1 });
    else edits.push({ pointer: '', op: pick(['set', 'delete'] as const), value: pick(VALUES) });
  }
  return edits;
}

/** A list's reorder as a list edit makes it: each item moved by a delete and an append. */
function reorders(data: unknown): Edit[][] {
  const lists: Edit[][] = [];
  const walk = (value: unknown, at: string) => {
    if (Array.isArray(value)) {
      if (value.length > 1) {
        lists.push([
          { pointer: `${at}/0`, op: 'delete' },
          { pointer: `${at}/-`, op: 'set', value: value[0] },
        ]);
        lists.push([{ pointer: at, op: 'set', value: [...value].reverse() }]);
      }
      value.forEach((item, index) => walk(item, `${at}/${index}`));
    } else if (value !== null && typeof value === 'object') {
      for (const key of Object.keys(value)) {
        walk(
          (value as Record<string, unknown>)[key],
          `${at}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`,
        );
      }
    }
  };
  walk(data, '');
  return lists.slice(0, 6);
}

/** A list's first and last items set and removed, and an item inserted, as the list editor does. */
function listEdits(data: unknown): Edit[][] {
  const lists: Edit[][] = [];
  const walk = (value: unknown, at: string) => {
    if (Array.isArray(value)) {
      if (value.length > 0) {
        const last = value.length - 1;
        lists.push(
          [{ pointer: `${at}/0`, op: 'set', value: 'first' }],
          [{ pointer: `${at}/${last}`, op: 'set', value: { last: true } }],
          [{ pointer: `${at}/0`, op: 'delete' }],
          [{ pointer: `${at}/${last}`, op: 'delete' }],
        );
      }
      lists.push([{ pointer: `${at}/-`, op: 'set', value: { inserted: [1, 2] } }]);
      value.forEach((item, index) => walk(item, `${at}/${index}`));
    } else if (value !== null && typeof value === 'object') {
      for (const key of Object.keys(value)) {
        walk(
          (value as Record<string, unknown>)[key],
          `${at}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`,
        );
      }
    }
  };
  walk(data, '');
  return lists.slice(0, 12);
}

// --- The cases -------------------------------------------------------------

const EXAMPLE = {
  portfolio: readFileSync(path.join(ROOT, 'portfolio.example.yml'), 'utf8'),
  site: readFileSync(path.join(ROOT, 'site.example.yml'), 'utf8'),
};

test("Demo Studio's sample, as the demo writes it, reads, locates and edits as through yaml", () => {
  for (const name of ['portfolio', 'site'] as const) {
    const parsed = parseSource(EXAMPLE[name], 'yaml');
    assert.ok(parsed.ok);
    // demo-studio.ts's text for each document: the model as two-space JSON.
    const sample = `${JSON.stringify(parsed.data, null, 2)}\n`;
    assert.ok(yamlReadsAsJson(sample), `${name}: the sample never needs yaml`);
    const read = sameRead(sample, 'json', name);
    assert.ok(read.ok);
    sameEdit(sample, 'json', [], `${name} rewrite`);
    for (const edits of [...listEdits(read.data), ...reorders(read.data)]) {
      sameEdit(sample, 'json', edits, name);
    }
    const next = random(9);
    for (let k = 0; k < 60; k++) sameEdit(sample, 'json', editsFor(read.data, next), name, k);
  }
});

test('every JSON file in the repo reads, locates and edits as through yaml', () => {
  const files = repoFiles(['.json']);
  assert.ok(files.length > 100, `only ${files.length} JSON files`);
  const next = random(11);
  let turn = 0;
  for (const file of files) {
    const label = path.relative(ROOT, file);
    const text = readFileSync(file, 'utf8');
    const read = sameRead(text, 'json', label);
    sameEdit(text, 'json', [], label);
    if (!read.ok) continue;
    for (const edits of [...listEdits(read.data).slice(0, 4), ...reorders(read.data).slice(0, 2)]) {
      sameEdit(text, 'json', edits, label, turn++);
    }
    for (let k = 0; k < 3; k++) sameEdit(text, 'json', editsFor(read.data, next), label, turn++);
  }
});

test('every YAML file in the repo reads, locates and edits as it did, yaml now through #yaml', () => {
  const files = repoFiles(['.yml', '.yaml']).filter((file) => statSync(file).size < 256 * 1024);
  assert.ok(files.length > 50, `only ${files.length} YAML files`);
  const next = random(13);
  for (const file of files) {
    const label = path.relative(ROOT, file);
    const text = readFileSync(file, 'utf8');
    const read = sameRead(text, 'yaml', label);
    if (!read.ok) continue;
    for (let k = 0; k < 2; k++) sameEdit(text, 'yaml', editsFor(read.data, next), label);
  }
});

test('the edge cases read, locate and edit as through yaml', () => {
  const pretty = (value: unknown, indent: string | number = 2) =>
    JSON.stringify(value, null, indent);
  const data = {
    schemaVersion: 2,
    identity: { name: 'Rowan', tagline: 'a "quoted" \\ line', emoji: '😀𝄞', é: 'accent' },
    links: [{ url: 'https://rowan.name' }, { url: '#about' }, { url: 'mailto:r@rowan.name' }],
    empty: {},
    none: [],
    nested: { deeper: { list: [[], {}, [{}]] } },
    numbers: [0, -0, 1e21, 1.5e-7, 12345678901234567000, 5e-324],
  };
  const text = pretty(data);
  const cases: Record<string, string> = {
    'LF with a final newline': `${text}\n`,
    'no final newline': text,
    CRLF: `${text.replace(/\n/g, '\r\n')}\r\n`,
    'CRLF, no final newline': text.replace(/\n/g, '\r\n'),
    'byte order mark': `\ufeff${text}\n`,
    'byte order mark and CRLF': `\ufeff${text.replace(/\n/g, '\r\n')}\r\n`,
    'tab indent': `${pretty(data, '\t')}\n`,
    'four-space indent': `${pretty(data, 4)}\n`,
    'odd indents': `{\n   "a": [\n  1,\n        {"b" :\t2 }\n ],\n\t "c":{}\n}\n`,
    'one line': `${JSON.stringify(data)}\n`,
    'escapes and astral characters': `{"\\u00e9\\ud83d\\ude00": "\\/\\b\\f\\n\\r\\t\\"\\\\", "😀": "𝄞", "\\ud800": "\\udfff"}\n`,
    'raw line and paragraph separators': '{"a\u2028b": "c\u2029d\u0085e\u007f"}\n',
    'empty object': '{}\n',
    'empty array': '[]\n',
    'empty containers': '{"a": {}, "b": [], "c": [{}, []], "d": {"e": [], "f": {}}}\n',
    'very large and exponent numbers':
      '[123456789012345678901234567890, 12345678901234567890, 9007199254740993, 1e400, -1e400, 1E-7, 0.1e1, 5e-324, 1e-400, -0, -0.0, 0e0]\n',
    'a key and its colon on separate lines': '{"a"\n:\n1, "b"\r\n:2}\n',
    'top-level scalar': ' \n "just a string" \n',
    'top-level number after a tab': '\t-0.5e+3\n',
    'lone carriage returns': '{\r  "a": 1,\r  "b": [1,\r 2]\r}',
    'lone carriage return inside the space after a value': '[1\r, 2]\n',
    'duplicate keys': '{"a": 1, "b": {"c": 2, "c": 3}, "a": 4}\n',
    'duplicate keys after unescaping': '{"é": 1, "\\u00e9": 2}\n',
    'a key named __proto__': '{"__proto__": {"x": 1}, "constructor": 2, "0": "zero", "b": "bee"}\n',
    'integer-like keys out of order': '{"b": 1, "2": 2, "1": 1, "a": 0}\n',
    'deep nesting': `${'['.repeat(64)}${']'.repeat(64)}\n`,
    'too deep': `${'['.repeat(65)}${']'.repeat(65)}\n`,
    'too many entries': `[${'1,'.repeat(10_000)}1]\n`,
    'invalid: trailing comma': '{"a": 1,}\n',
    'invalid: single quotes': "{'a': 1}\n",
    'invalid: cut short': '{"a": [1, 2',
    'invalid: a comment': '{"a": 1 // no\n}\n',
    'invalid: a control character in a string': '{"a": "x\u0001y"}\n',
    'invalid: a second value': '{"a": 1}\n{"b": 2}\n',
    'invalid: empty': '',
    'invalid: only space': ' \n\t\r\n',
    'invalid: NaN': '[NaN]\n',
    'invalid: a leading zero': '[01]\n',
    'invalid: a bad escape': '["\\x41"]\n',
    'invalid: a short unicode escape': '["\\u12"]\n',
    'invalid: on a later line': '{\n  "a": 1,\n  "b": tru\n}\n',
    'invalid: on a later CRLF line': '{\r\n  "a": 1,\r\n  "b": [1 2]\r\n}\r\n',
  };
  for (const [label, source] of Object.entries(cases)) {
    const read = sameRead(source, 'json', label);
    sameEdit(source, 'json', [], label);
    if (!read.ok) {
      sameEdit(source, 'json', [{ pointer: '/a', op: 'set', value: 1 }], label);
      continue;
    }
    for (const edits of [...listEdits(read.data), ...reorders(read.data)]) {
      sameEdit(source, 'json', edits, label);
    }
    const next = random(17);
    for (let k = 0; k < 25; k++) sameEdit(source, 'json', editsFor(read.data, next), label);
  }
});

test('thousands of seeded documents and edit lists read, locate and edit as through yaml', () => {
  let read = 0;
  let refused = 0;
  let throughYaml = 0;
  for (const seed of [1, 2, 3]) {
    const next = random(seed * 101);
    for (const text of documents(seed, 1200)) {
      const label = `seed ${seed}: ${JSON.stringify(text).slice(0, 120)}`;
      const parsed = sameRead(text, 'json', label);
      if (!yamlReadsAsJson(text.replace(/^\ufeff/, ''))) throughYaml += 1;
      if (!parsed.ok) {
        refused += 1;
        sameEdit(text, 'json', [{ pointer: '/a', op: 'set', value: 1 }], label);
        continue;
      }
      read += 1;
      sameEdit(text, 'json', [], label);
      for (let k = 0; k < 3; k++) sameEdit(text, 'json', editsFor(parsed.data, next), label, k);
    }
  }
  // The seeds make all three kinds, in numbers worth the name.
  assert.ok(read > 2500, `read ${read}`);
  assert.ok(refused > 100, `refused ${refused}`);
  assert.ok(throughYaml > 300, `through yaml ${throughYaml}`);
});

test('yamlReadsAsJson takes LF and CRLF, and sends a lone carriage return through yaml', () => {
  assert.equal(yamlReadsAsJson('{\n  "a": 1\n}\n'), true);
  assert.equal(yamlReadsAsJson('{\r\n  "a": 1\r\n}\r\n'), true);
  assert.equal(yamlReadsAsJson('{\r  "a": 1\r}'), false);
  assert.equal(yamlReadsAsJson('{"a": 1}\r'), false);
  // Why: yaml doesn't read a lone return as a line break, so it reads such
  // text as something else. As before #9, such JSON parses, but locate finds
  // none of its keys, falling back to the document's start, and no edit
  // applies: the kept behaviour, through yaml.
  const text = '{\r  "a": 1\r}';
  for (const parsed of [oracleParseSource(text, 'json'), parseSource(text, 'json')]) {
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.data, { a: 1 });
    assert.deepEqual(parsed.locate(['a']), { line: 1, column: 1 });
  }
  for (const edit of [oracleApplyEdits, applyEdits]) {
    assert.throws(() => edit(text, 'json', [{ pointer: '/a', op: 'set', value: 2 }]), {
      message: "applyEdits() couldn't apply the edit at /a.",
    });
  }
});
