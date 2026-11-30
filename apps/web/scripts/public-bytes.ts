// The public pages' bytes as the server streams them (Studio v1.1, §5.4.2; the Phase 3 review's
// I5): every first-party composition's public pages, or one's, on every pair and visitor route,
// rendered with renderToString, which keeps the comments between adjacent text nodes, each hashed.
// Marking a composition for click to edit may change no public byte, and a split text node
// (Prettier's `DOI <a>`) shows only here: the static markup the sweeps read can't see it. The
// marking recipe runs it twice, from the repo's root, on the tree before the task's edits and
// after. It writes nothing itself: the hashes go to stdout, as JSON (a path is apps/web's own,
// so give an absolute one).
//
//   pnpm --filter @portfolio/web -s public-bytes --only <id> > <file>          before
//   pnpm --filter @portfolio/web -s public-bytes --only <id> --against <file>  after: exits 1,
//     naming each page that changed
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { FIRST_PARTY_PINS } from '@portfolio/variant-contract';
import { PAIRS, pagesOf } from '../src/server/sweep-pages';

// tsx compiles the variants' JSX to React.createElement calls, so the script supplies React.
Object.assign(globalThis, { React });

const args = process.argv.slice(2);
const option = (name: string) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const only = option('--only');
const against = option('--against');

const ids = Object.keys(FIRST_PARTY_PINS)
  .filter((id) => only === undefined || id === only)
  .sort();

async function main(): Promise<number> {
  if (ids.length === 0) {
    process.stderr.write(`public-bytes: ${only} is no first-party composition\n`);
    return 2;
  }
  const hashes: Record<string, string> = {};
  for (const id of ids) {
    for (const pair of PAIRS) {
      for (const page of await pagesOf(id, pair, { marks: false, stream: true })) {
        const key = `${pair.name} ${id} ${page.composition} ${page.route}`;
        hashes[key] = createHash('sha256').update(page.html).digest('hex');
      }
    }
  }
  if (against === undefined) {
    process.stdout.write(`${JSON.stringify(hashes, null, 1)}\n`);
    return 0;
  }
  const before = JSON.parse(readFileSync(against, 'utf8')) as Record<string, string>;
  // A file of every composition's pages compares, under --only, that composition's alone.
  const ours = (key: string) => ids.includes(key.split(' ')[1] ?? '');
  const keys = [...new Set([...Object.keys(before).filter(ours), ...Object.keys(hashes)])].sort();
  const changed = keys.filter((key) => before[key] !== hashes[key]);
  if (changed.length > 0) {
    const named = changed.map(
      (key) =>
        `  ${key}${before[key] === undefined ? ' (new)' : hashes[key] === undefined ? ' (gone)' : ''}`,
    );
    process.stdout.write(
      `public-bytes: ${changed.length} of ${keys.length} public pages differ:\n${named.join('\n')}\n`,
    );
    return 1;
  }
  process.stdout.write(`public-bytes: ${keys.length} public pages, every byte the same\n`);
  return 0;
}

void main().then((code) => process.exit(code));
