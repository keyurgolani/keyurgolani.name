import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { FIRST_PARTY_PINS } from '@portfolio/variant-contract';
import { stripMarks } from './mark-sweep';
import { PAIRS, pagesOf } from './sweep-pages';

// A preview render is its public render plus marks, and nothing else (Studio v1.1, §5.4.2; the
// Phase 3 review's I5): every first-party composition, on every pair and every visitor route,
// rendered with `input.marks` and its marks taken out (stripMarks: each data-studio- attribute,
// each Mark span unwrapped), is the public render byte for byte. Markup a composition adds for
// Studio alone goes in a Mark or an attribute, never a node of its own. A composition still being
// marked holds too. PORTFOLIO_MARK_SWEEP_ONLY=<id> runs one composition, as the mark sweep does.

// tsx compiles the variants' JSX to React.createElement calls, so the test supplies React.
Object.assign(globalThis, { React });

/** Where two strings part, with a little of each around it. */
function parting(a: string, b: string): string {
  let at = 0;
  while (at < a.length && a[at] === b[at]) at += 1;
  const around = (text: string) => JSON.stringify(text.slice(Math.max(0, at - 80), at + 80));
  return `at ${at}:\n    preview, marks out: ${around(a)}\n    public:             ${around(b)}`;
}

test('every preview render, its marks taken out, is its public render byte for byte, on every pair and visitor route', async (t) => {
  const only = process.env.PORTFOLIO_MARK_SWEEP_ONLY;
  const ids = Object.keys(FIRST_PARTY_PINS)
    .filter((id) => !only || id === only)
    .sort();
  assert.ok(ids.length > 0, `${only} is a first-party composition`);
  const failures: string[] = [];
  let pages = 0;
  for (const id of ids) {
    for (const pair of PAIRS) {
      const marked = await pagesOf(id, pair, { marks: true });
      const shown = await pagesOf(id, pair, { marks: false });
      for (const page of marked) {
        const twin = shown.find(
          (each) => each.route === page.route && each.composition === page.composition,
        );
        if (!twin) {
          failures.push(`${id} on ${pair.name} ${page.route}: no public page at that route`);
          continue;
        }
        pages += 1;
        const stripped = stripMarks(page.html);
        if (stripped !== twin.html) {
          failures.push(`${id} on ${pair.name} ${page.route} ${parting(stripped, twin.html)}`);
        }
      }
    }
  }
  t.diagnostic(`${pages} pages of ${ids.length} compositions`);
  assert.ok(pages > 0);
  assert.deepEqual(failures, []);
});
