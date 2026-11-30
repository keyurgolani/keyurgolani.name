import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { FIRST_PARTY_PINS } from '@portfolio/variant-contract';
import { PAIRS, pagesOf } from './sweep-pages';

// The public pages as the server streams them, against the baseline (Studio v1.1, §5.4.2; the
// Phase 3 review's I4): every first-party composition's public pages, on every pair and visitor
// route, rendered with renderToString, which keeps the comments between adjacent text nodes, are
// byte for byte what public-bytes.baseline.json holds. It was taken before any composition was
// marked for click to edit, so marking changed no public markup; a split text node shows here
// and nowhere else. A change to public output that's meant takes a new baseline in its own
// commit, from the repo's root, then Prettier:
//
//   pnpm --filter @portfolio/web -s public-bytes > apps/web/src/server/public-bytes.baseline.json
//   npx prettier --write apps/web/src/server/public-bytes.baseline.json
//
// The hydration data a streamed page carries in its scripts is held to carry no mark and no
// address by tests/e2e/studio-marks-public*.spec.ts.

// tsx compiles the variants' JSX to React.createElement calls, so the test supplies React.
Object.assign(globalThis, { React });

const BASELINE = JSON.parse(
  readFileSync(new URL('./public-bytes.baseline.json', import.meta.url), 'utf8'),
) as Record<string, string>;

test("every first-party composition's public pages, as the server streams them, are byte for byte the baseline", async () => {
  const hashes: Record<string, string> = {};
  for (const id of Object.keys(FIRST_PARTY_PINS).sort()) {
    for (const pair of PAIRS) {
      for (const page of await pagesOf(id, pair, { marks: false, stream: true })) {
        hashes[`${pair.name} ${id} ${page.composition} ${page.route}`] = createHash('sha256')
          .update(page.html)
          .digest('hex');
      }
    }
  }
  const keys = [...new Set([...Object.keys(BASELINE), ...Object.keys(hashes)])].sort();
  const changed = keys.flatMap((key) =>
    BASELINE[key] === hashes[key]
      ? []
      : [
          `${key}${BASELINE[key] === undefined ? ' (new)' : hashes[key] === undefined ? ' (gone)' : ''}`,
        ],
  );
  assert.deepEqual(changed, [], `${changed.length} of ${keys.length} public pages differ`);
});
