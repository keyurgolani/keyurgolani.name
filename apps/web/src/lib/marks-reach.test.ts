import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Marks for Studio's click to edit (contract 2.2, Studio v1.1, §5.4.2) are a preview render's
// alone: only the preview routes pass `marks`, so no public page, /sample, feed or JSON-LD can
// carry a Studio marker. Every other module that names `marks` as a key, a prop or a shorthand
// (`marks: isPreview`, `marks={…}`, `{ marks }`) fails here, whatever value it gives.

const SRC = fileURLToPath(new URL('../', import.meta.url));

/**
 * The modules that may pass marks: the preview routes, ExperienceDocument, which hands them on,
 * and the sweeps' pages, which tests alone import (the mark sweep reads preview renders).
 */
const ALLOWED = [
  /^app\/\(preview\)\//,
  /^server\/preview-page\.ts$/,
  /^lib\/experience-document\.tsx$/,
  /^server\/sweep-pages\.tsx$/,
];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const at = join(dir, name);
    if (statSync(at).isDirectory()) return name === 'generated' ? [] : sources(at);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [at] : [];
  });
}

/** Whether `code`, its comments taken out, names `marks` as a key, a prop or a shorthand. */
const namesMarks = (code: string) =>
  /\bmarks\b\s*[:=,}]/.test(code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''));

test("the check reads marks as a key, a prop or a shorthand, whatever its value, and never in a comment or an input's read (the review's M5)", () => {
  for (const code of [
    'buildRenderInput({ view, marks: true })',
    'buildRenderInput({ view, marks: isPreview })',
    'buildRenderInput({ view, marks })',
    'buildRenderInput({ marks, view })',
    '<ExperienceDocument marks={preview} />',
    'const options = { marks : true };',
  ]) {
    assert.equal(namesMarks(code), true, code);
  }
  for (const code of [
    'if (input.marks) return children;',
    "// marks: true is the preview routes'",
    'const marksPending = 1;',
    'readonly marks?: boolean;',
  ]) {
    assert.equal(namesMarks(code), false, code);
  }
});

test('only the preview routes pass marks', () => {
  const passing = sources(SRC)
    .map((file) => file.slice(SRC.length))
    .filter((file) => namesMarks(readFileSync(join(SRC, file), 'utf8')));
  assert.ok(passing.length > 0, 'the preview routes pass marks');
  assert.deepEqual(
    passing.filter((file) => !ALLOWED.some((allowed) => allowed.test(file))),
    [],
  );
});
