import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Marks for Studio's click to edit (contract 2.2, Studio v1.1, §5.4.2) are a preview render's
// alone: only the preview routes pass `marks`, so no public page, /sample, feed or JSON-LD can
// carry a Studio marker. Every other module that names `marks: true` or `marks={…}` fails here.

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

test('only the preview routes pass marks', () => {
  const passing = sources(SRC)
    .map((file) => file.slice(SRC.length))
    .filter((file) => {
      const code = readFileSync(join(SRC, file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      return /\bmarks(\s*:\s*true|=\{)/.test(code);
    });
  assert.ok(passing.length > 0, 'the preview routes pass marks');
  assert.deepEqual(
    passing.filter((file) => !ALLOWED.some((allowed) => allowed.test(file))),
    [],
  );
});
